from pathlib import Path

import pytest

from oee_engine.cli import main as cli_main
from oee_engine.ingest import load_shift_log
from oee_engine.oee_cost import compute_station_oee_and_cost


def test_hand_verified_oee_and_financial_loss(tmp_path: Path) -> None:
    """Verify ISO 22400 OEE and hourly downtime cost against exact manual math.

    Planned = 3600s (60 min)
    RUN     = 2700s (45 min) -> Availability = 0.75
    STOP    =  900s (15 min = 0.25 hr)
    Ideal CT = 30s; Total units = 80 (76 good, 4 scrap)
    Performance = (80 * 30) / 2700 = 2400 / 2700 = 0.8889
    Quality     = 76 / 80 = 0.95
    OEE         = 0.75 * (2400/2700) * 0.95 = 0.6333
    Lost units from downtime = 900 / 30 = 30 units -> Lost margin = 30 * $10 = $300.00
    Idle labor  = 0.25 hr * $20/hr = $5.00
    Scrap loss  = 4 * $10 = $40.00
    Parts cost  = $100.00
    Total loss  = $445.00
    True downtime cost/hr = ($300 + $5 + $100) / 0.25 = $1620.00/hr
    """
    csv_file = tmp_path / "exact.csv"
    csv_file.write_text(
        "timestamp,station_id,state,duration_sec,reason_code,ideal_cycle_time_sec,good_units,scrap_units,hourly_labor_cost,unit_margin,emergency_parts_cost\n"
        "2026-12-20T08:00:00,STN-1,RUN,2700,NORMAL,30.0,76,4,20.0,10.0,0.0\n"
        "2026-12-20T08:45:00,STN-1,STOP,900,BREAKDOWN,30.0,0,0,20.0,10.0,100.0\n",
        encoding="utf-8",
    )

    df, _ = load_shift_log(csv_file)
    results = compute_station_oee_and_cost(df)
    assert len(results) == 1
    r = results[0]

    assert r.availability == pytest.approx(0.75, abs=1e-4)
    assert r.performance == pytest.approx(0.8889, abs=1e-4)
    assert r.quality == pytest.approx(0.95, abs=1e-4)
    assert r.oee == pytest.approx(0.6333, abs=1e-4)
    assert r.lost_margin_cost == pytest.approx(300.0, abs=1e-2)
    assert r.idle_labor_cost == pytest.approx(5.0, abs=1e-2)
    assert r.scrap_loss_cost == pytest.approx(40.0, abs=1e-2)
    assert r.emergency_parts_cost == pytest.approx(100.0, abs=1e-2)
    assert r.total_loss_cost == pytest.approx(445.0, abs=1e-2)
    assert r.true_downtime_cost_per_hr == pytest.approx(1620.0, abs=1e-2)


def test_perfect_station_zero_loss(tmp_path: Path) -> None:
    csv_file = tmp_path / "perfect.csv"
    csv_file.write_text(
        "timestamp,station_id,state,duration_sec,reason_code,ideal_cycle_time_sec,good_units,scrap_units,hourly_labor_cost,unit_margin,emergency_parts_cost\n"
        "2026-12-20T08:00:00,STN-PERFECT,RUN,3600,NORMAL,30.0,120,0,20.0,10.0,0.0\n",
        encoding="utf-8",
    )

    df, _ = load_shift_log(csv_file)
    r = compute_station_oee_and_cost(df)[0]
    assert r.oee == 1.0
    assert r.total_loss_cost == 0.0
    assert r.true_downtime_cost_per_hr == 0.0


def test_sample_dataset_identifies_cnc_finish_bottleneck() -> None:
    sample_path = Path(__file__).resolve().parents[1] / "sample_data" / "sample_shift_event_log.csv"
    df, summary = load_shift_log(sample_path)
    results = compute_station_oee_and_cost(df)

    assert summary.station_count == 4
    assert summary.unlogged_gap_count == 1
    assert summary.unlogged_gap_minutes == 14.0
    assert summary.micro_stop_count == 7

    worst = min(results, key=lambda item: item.oee)
    assert worst.station_id == "STN-02_CNC_FINISH"
    assert worst.unlogged_gap_min == 14.0
    assert worst.total_loss_cost > 1000.0


def test_cli_analyze_smoke(capsys: pytest.CaptureFixture[str]) -> None:
    sample_path = Path(__file__).resolve().parents[1] / "sample_data" / "sample_shift_event_log.csv"
    exit_code = cli_main(["analyze", str(sample_path)])
    captured = capsys.readouterr()
    assert exit_code == 0
    assert "STN-02_CNC_FINISH" in captured.out
    assert "Primary OEE Bottleneck" in captured.out
