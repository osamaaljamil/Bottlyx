from pathlib import Path

import pytest

from oee_engine.cli import main as cli_main
from oee_engine.ingest import load_shift_log
from oee_engine.oee_cost import compute_station_oee_and_cost
from oee_engine.rca_roi import compute_reason_pareto, compute_recovery_scenarios, run_spc_cycle_drift_check
from oee_engine.report import generate_html_report


def test_june_2026_cnc_bar_feeder_case_exact_reproduction() -> None:
    """Verify exact reproduction of the June 2026 CNC bar-feeder lathe micro-stop case."""
    case_path = Path(__file__).resolve().parents[1] / "sample_data" / "cnc_bar_feeder_2026_case.csv"
    df, summary = load_shift_log(case_path, micro_stop_threshold_sec=300.0)

    assert summary.unlogged_gap_count == 0
    assert summary.micro_stop_count == 36
    assert summary.micro_stop_minutes == pytest.approx(30.0, abs=1e-2)

    # TPM convention: 30m long stops in Availability, 30m micro-stops + 12m slow cycles in Performance
    tpm_res = compute_station_oee_and_cost(df, convention="tpm")[0]
    assert tpm_res.planned_time_min == pytest.approx(450.0, abs=1e-2)
    assert tpm_res.availability == pytest.approx(0.9333, abs=1e-4)
    assert tpm_res.performance == pytest.approx(0.9000, abs=1e-4)
    assert tpm_res.quality == pytest.approx(0.9841, abs=1e-4)
    assert tpm_res.oee == pytest.approx(0.8267, abs=1e-4)
    assert tpm_res.micro_stop_min == pytest.approx(30.0, abs=1e-2)
    assert tpm_res.slow_cycle_min == pytest.approx(12.0, abs=1e-2)

    # Strict convention agrees on exact OEE while moving micro-stops to Availability
    strict_res = compute_station_oee_and_cost(df, convention="strict")[0]
    assert strict_res.oee == pytest.approx(tpm_res.oee, abs=1e-4)
    assert strict_res.availability == pytest.approx(390.0 / 450.0, abs=1e-4)
    assert strict_res.slow_cycle_min == pytest.approx(12.0, abs=1e-2)


def test_reason_pareto_sorted_by_dollar_impact_and_cumulative_100() -> None:
    case_path = Path(__file__).resolve().parents[1] / "sample_data" / "cnc_bar_feeder_2026_case.csv"
    df, _ = load_shift_log(case_path, micro_stop_threshold_sec=300.0)
    pareto = compute_reason_pareto(df)

    assert len(pareto) == 5
    impacts = [p.total_dollar_impact for p in pareto]
    assert impacts == sorted(impacts, reverse=True)
    assert pareto[-1].cumulative_pct == pytest.approx(100.0, abs=0.2)
    assert pareto[0].reason_code == "BAR_FEEDER_FAULT"
    assert pareto[1].reason_code == "INSERT_CHANGE"
    assert pareto[2].reason_code == "CHIP_NEST_CLEAR"


def test_recovery_roi_and_html_report_generation(tmp_path: Path) -> None:
    case_path = Path(__file__).resolve().parents[1] / "sample_data" / "cnc_bar_feeder_2026_case.csv"
    df, summary = load_shift_log(case_path, micro_stop_threshold_sec=300.0)
    stations = compute_station_oee_and_cost(df, convention="tpm")
    pareto = compute_reason_pareto(df)
    scenarios = compute_recovery_scenarios(stations, pareto, shifts_per_month=42)
    spc = run_spc_cycle_drift_check(df)

    assert len(scenarios) >= 3
    assert all(s.monthly_cash_recovered > 0 for s in scenarios)
    assert len(spc) == 1

    out_html = tmp_path / "report.html"
    written = generate_html_report(summary, stations, pareto, scenarios, spc, output_path=out_html)
    text = written.read_text(encoding="utf-8")
    assert "CNC-LATHE-BF01" in text
    assert "CHIP_NEST_CLEAR" in text
    assert "82.7%" in text


def test_cli_generates_html_report(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    case_path = Path(__file__).resolve().parents[1] / "sample_data" / "cnc_bar_feeder_2026_case.csv"
    html_out = tmp_path / "cli_report.html"
    rc = cli_main(["analyze", str(case_path), "--micro-stop-sec", "300", "--html-out", str(html_out)])
    captured = capsys.readouterr()
    assert rc == 0
    assert html_out.exists()
    assert "Top Dollar-Ranked Reason Codes" in captured.out
    assert "Actionable Monthly Recovery ROI" in captured.out
