from pathlib import Path

import pytest

from oee_engine.ingest import load_shift_log


def test_detects_unlogged_gap_and_micro_stops(tmp_path: Path) -> None:
    csv_file = tmp_path / "shift.csv"
    csv_file.write_text(
        "timestamp,station_id,state,duration_sec,reason_code,ideal_cycle_time_sec,good_units,scrap_units,hourly_labor_cost,unit_margin,emergency_parts_cost\n"
        "2026-12-20T08:00:00,STN-A,run,1800,normal,30,58,1,20,5,0\n"
        "2026-12-20T08:30:00,STN-A,stop,90,jam,30,0,0,20,5,0\n"
        "2026-12-20T08:41:30,STN-A,stop,120,motor_trip,30,0,0,20,5,50\n",
        encoding="utf-8",
    )

    df, summary = load_shift_log(csv_file, micro_stop_threshold_sec=120.0)

    # 08:30:00 + 90s = 08:31:30; next row is 08:41:30 => 600s (10 min) unlogged gap
    assert summary.raw_row_count == 3
    assert summary.normalized_row_count == 4
    assert summary.unlogged_gap_count == 1
    assert summary.unlogged_gap_minutes == 10.0
    assert summary.micro_stop_count == 1
    assert summary.micro_stop_minutes == 1.5
    assert list(df["loss_category"]) == [
        "PRODUCTION",
        "MICRO_STOP",
        "UNLOGGED_GAP",
        "MAJOR_BREAKDOWN",
    ]


def test_missing_columns_raises_value_error(tmp_path: Path) -> None:
    bad_csv = tmp_path / "bad.csv"
    bad_csv.write_text("timestamp,station_id,state\n2026-12-20T08:00:00,STN-A,RUN\n", encoding="utf-8")
    with pytest.raises(ValueError, match="Missing required columns"):
        load_shift_log(bad_csv)


def test_negative_duration_raises_value_error(tmp_path: Path) -> None:
    bad_csv = tmp_path / "neg.csv"
    bad_csv.write_text(
        "timestamp,station_id,state,duration_sec,reason_code,ideal_cycle_time_sec,good_units,scrap_units,hourly_labor_cost,unit_margin,emergency_parts_cost\n"
        "2026-12-20T08:00:00,STN-A,RUN,-10,NORMAL,30,10,0,20,5,0\n",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="negative"):
        load_shift_log(bad_csv)


def test_invalid_state_raises_value_error(tmp_path: Path) -> None:
    bad_csv = tmp_path / "state.csv"
    bad_csv.write_text(
        "timestamp,station_id,state,duration_sec,reason_code,ideal_cycle_time_sec,good_units,scrap_units,hourly_labor_cost,unit_margin,emergency_parts_cost\n"
        "2026-12-20T08:00:00,STN-A,BROKEN,60,NA,30,0,0,20,5,0\n",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="Invalid state"):
        load_shift_log(bad_csv)
