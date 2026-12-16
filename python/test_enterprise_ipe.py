"""Pytest suite for python/enterprise_ipe.py matching the PWA enterprise benchmarks."""
import pytest

from enterprise_ipe import (
    FMEAItem,
    compute_damage_control,
    compute_fmea,
    compute_holt_forecast,
    compute_safety_stock,
    compute_spc,
)


def test_fmea_ranking_and_priority():
    ranked = compute_fmea([
        FMEAItem("S2 CNC", "Spindle Breakage", 9, 6, 5),
        FMEAItem("S1 Press", "Die Jam", 8, 5, 4),
        FMEAItem("S5 Pack", "Label Skew", 3, 4, 3),
    ])
    assert [r.rpn for r in ranked] == [270, 160, 36]
    assert [r.priority for r in ranked] == ["HIGH", "MEDIUM", "LOW"]


def test_spc_capability_benchmark():
    res = compute_spc(
        [10.00, 10.02, 9.99, 10.01, 10.00, 10.03, 9.98, 10.01, 10.02, 9.99],
        lsl=9.90,
        usl=10.10,
    )
    assert res.mean == pytest.approx(10.005, abs=1e-4)
    assert res.cp == pytest.approx(1.471, abs=0.02)
    assert res.cpk == pytest.approx(1.397, abs=0.02)
    assert res.out_of_control_indices == ()
    assert res.verdict == "Capable"


def test_holt_forecast_and_safety_stock():
    fc = compute_holt_forecast([380, 395, 410, 405, 425, 440, 435, 455], alpha=0.3, beta=0.2, horizon=3)
    assert len(fc.future) == 3
    assert fc.future[0] > 450.0
    assert fc.mape_pct < 5.0

    ss = compute_safety_stock(avg_demand=400, std_demand=30, avg_lead_time=4, std_lead_time=0.5, service_level_pct=95)
    assert ss.safety_stock == 344
    assert ss.reorder_point == 1944


def test_damage_control_stress_scenarios():
    base, stress, worst = compute_damage_control(
        shift_min=480, planned_stop_min=30, breakdown_min=45, changeover_min=25,
        ideal_cycle_min=1.2, total_units=260, defects=14,
        available_time_sec=27000, shift_demand=600, cycle_times_sec=[38, 42, 52, 40, 36],
        margin_per_unit=60, scrap_cost_per_unit=40, overhead_per_hour=250, shifts_per_year=500,
    )
    assert base.total_shift_loss == pytest.approx(5191.67, abs=0.5)
    assert stress.total_shift_loss > base.total_shift_loss
    assert worst.total_shift_loss > stress.total_shift_loss
