"""Pytest suite for remaining IPE 30-Skill Roadmap benchmarks."""
import pytest

from remaining_skills import (
    compute_capex_dcf,
    compute_cost_variance_and_make_buy,
    compute_johnsons_rule,
    compute_niosh,
    compute_sam,
    solve_transportation_lp,
)


def test_skill03_transportation_lp_3plant_4wh():
    res = solve_transportation_lp(
        supply=[300, 400, 500],
        demand=[250, 350, 300, 200],
        cost_matrix=[
            [8, 6, 10, 9],
            [9, 12, 13, 7],
            [14, 9, 16, 5],
        ],
    )
    assert res["min_cost"] == pytest.approx(9400.0, abs=1e-6)


def test_skill05_sam_pmts_benchmark():
    res = compute_sam(total_tmu=1200, pfd_pct=15, shift_hours=8, line_eff_pct=85)
    assert res["basic_min"] == pytest.approx(0.72)
    assert res["sam"] == pytest.approx(0.828)
    assert res["shift_target_at_eff"] == pytest.approx(492.75, abs=0.1)


def test_skill18_capex_dcf_benchmark():
    res = compute_capex_dcf(capex=3_000_000, annual_cf=900_000, years=5, discount_rate=0.12)
    assert res["npv"] == pytest.approx(244298.58, abs=5.0)
    assert res["irr_pct"] == pytest.approx(15.24, abs=0.1)
    assert res["approved"] is True


def test_skill25_johnsons_rule_benchmark():
    res = compute_johnsons_rule([("J1", 3, 6), ("J2", 5, 2), ("J3", 1, 4), ("J4", 6, 7)])
    assert res["sequence"][0] == "J3"
    assert res["sequence"][-1] == "J2"
    assert res["makespan"] == pytest.approx(20.0)


def test_skill29_costing_and_make_buy_pdf_benchmark():
    res = compute_cost_variance_and_make_buy(
        units=1000, std_qty_per_unit=2.5, std_price=220, actual_qty=2680, actual_price=212,
        buy_price=450, in_house_fixed=1_200_000, in_house_var=290,
    )
    assert res["mpv"] == pytest.approx(-21440.0)
    assert res["muv"] == pytest.approx(39600.0)
    assert res["break_even_qty"] == pytest.approx(7500.0)


def test_skill30_niosh_pdf_benchmark():
    res = compute_niosh(load_kg=18, H=40, V=75, D=25, A=45, FM=0.75, CM=1.0)
    assert res["rwl"] == pytest.approx(9.22875, abs=0.01)
    assert res["li"] == pytest.approx(1.95, abs=0.02)
    assert res["risk"] == "Elevated Risk"
    assert res["lowest_multiplier"] == "HM"
