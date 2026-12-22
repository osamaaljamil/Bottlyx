"""Pytest suite for python/enterprise_ipe.py matching the PWA enterprise benchmarks."""
import pytest

from enterprise_ipe import (
    SPC_CONSTANTS,
    FMEAItem,
    compute_attribute_spc,
    compute_damage_control,
    compute_defect_pareto,
    compute_fmea,
    compute_holt_forecast,
    compute_overall_capability,
    compute_safety_stock,
    compute_spaghetti_flow,
    compute_spc,
    compute_subgroup_spc,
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


def test_spc_constants_table_exact():
    assert set(SPC_CONSTANTS.keys()) == set(range(2, 11))
    assert SPC_CONSTANTS[2]["A2"] == pytest.approx(1.880)
    assert SPC_CONSTANTS[2]["d2"] == pytest.approx(1.128)
    assert SPC_CONSTANTS[5]["A2"] == pytest.approx(0.577)
    assert SPC_CONSTANTS[5]["D4"] == pytest.approx(2.114)
    assert SPC_CONSTANTS[5]["c4"] == pytest.approx(0.9400)
    assert SPC_CONSTANTS[6]["B3"] == pytest.approx(0.030)
    assert SPC_CONSTANTS[10]["A3"] == pytest.approx(0.975)
    assert SPC_CONSTANTS[10]["B4"] == pytest.approx(1.716)


def test_subgroup_spc_xbar_r_xbar_s_and_capability_split():
    subgroups = [
        [10.0, 10.2, 9.8, 10.1, 9.9],
        [10.1, 10.3, 9.9, 10.0, 10.2],
        [9.9, 10.1, 9.7, 10.0, 9.8],
        [10.0, 10.2, 9.8, 10.1, 9.9],
    ]
    xr = compute_subgroup_spc(subgroups, chart_type="xbar-r", lsl=9.5, usl=10.5)
    assert xr.valid is True
    assert xr.subgroup_size == 5
    assert xr.subgroup_count == 4
    assert xr.grand_mean == pytest.approx(10.0)
    assert xr.r_bar == pytest.approx(0.4)
    assert xr.ucl_x == pytest.approx(10.0 + 0.577 * 0.4)
    assert xr.lcl_x == pytest.approx(10.0 - 0.577 * 0.4)
    assert xr.ucl_disp == pytest.approx(2.114 * 0.4)
    assert xr.lcl_disp == pytest.approx(0.0)
    assert xr.sigma_within == pytest.approx(0.4 / 2.326)
    assert xr.ooc_primary == ()
    assert xr.cp is not None and xr.pp is not None

    xs = compute_subgroup_spc(subgroups, chart_type="xbar-s", lsl=9.5, usl=10.5)
    expected_s = (0.025) ** 0.5
    assert xs.valid is True
    assert xs.s_bar == pytest.approx(expected_s)
    assert xs.ucl_x == pytest.approx(10.0 + 1.427 * expected_s)
    assert xs.lcl_x == pytest.approx(10.0 - 1.427 * expected_s)
    assert xs.ucl_disp == pytest.approx(2.089 * expected_s)
    assert xs.lcl_disp == pytest.approx(0.0)
    assert xs.sigma_within == pytest.approx(expected_s / 0.9400)

    # String parsing & optional/invalid spec limits
    parsed_no_spec = compute_subgroup_spc("10.0, 10.2, 9.8, 10.1, 9.9; 10.1 10.3 9.9 10.0 10.2")
    assert parsed_no_spec.valid is True
    assert parsed_no_spec.cp is None
    assert parsed_no_spec.pp is None
    assert parsed_no_spec.verdict == "No Spec Limits"

    bad_spec = compute_subgroup_spc(subgroups, chart_type="xbar-r", lsl=10.5, usl=10.0)
    assert bad_spec.valid is True
    assert bad_spec.cp is None
    assert bad_spec.verdict == "Invalid Spec Limits"

    # Between-subgroup mean shift demonstrates Pp/Ppk < Cp/Cpk and stability_ratio > 1
    shifted = [
        [9.90, 9.91, 9.89, 9.90],
        [9.90, 9.91, 9.89, 9.90],
        [10.10, 10.11, 10.09, 10.10],
        [10.10, 10.11, 10.09, 10.10],
    ]
    sh = compute_subgroup_spc(shifted, chart_type="xbar-r", lsl=9.80, usl=10.20)
    assert sh.valid is True
    assert sh.pp is not None and sh.cp is not None
    assert sh.ppk is not None and sh.cpk is not None
    assert sh.pp < sh.cp
    assert sh.ppk < sh.cpk
    assert sh.stability_ratio > 5.0
    assert sh.ooc_primary == (1, 2, 3, 4)

    # Individuals overall capability helper
    ov = compute_overall_capability([10.00, 10.02, 9.99, 10.01, 10.00, 10.03, 9.98, 10.01, 10.02, 9.99], 9.90, 10.10)
    assert ov.valid is True
    assert ov.pp is not None and ov.ppk is not None
    assert ov.pp >= ov.ppk


def test_attribute_spc_all_four_charts_and_validation():
    p_samples = [
        {"defects": 2, "size": 100},
        {"defects": 3, "size": 100},
        {"defects": 25, "size": 100},
        {"defects": 2, "size": 100},
    ]
    p_res = compute_attribute_spc("p", p_samples)
    assert p_res.valid is True
    assert p_res.center_line == pytest.approx(0.08)
    assert all(0.0 <= pt.lcl <= pt.ucl <= 1.0 for pt in p_res.points)
    assert p_res.out_of_control == (3,)

    np_res = compute_attribute_spc("np", p_samples)
    assert np_res.valid is True
    assert np_res.center_line == pytest.approx(8.0)
    assert np_res.out_of_control == (3,)

    c_res = compute_attribute_spc("c", [{"defects": 4}, {"defects": 5}, {"defects": 20}, {"defects": 3}])
    assert c_res.valid is True
    assert c_res.center_line == pytest.approx(8.0)
    assert c_res.out_of_control == (3,)

    u_res = compute_attribute_spc(
        "u",
        [{"defects": 2, "size": 2}, {"defects": 4, "size": 4}, {"defects": 18, "size": 2}, {"defects": 2, "size": 2}],
    )
    assert u_res.valid is True
    assert u_res.center_line == pytest.approx(2.6)
    assert u_res.out_of_control == (3,)

    # Validation checks
    assert compute_attribute_spc("p", [{"defects": 12, "size": 10}, {"defects": 1, "size": 10}]).valid is False
    assert compute_attribute_spc("np", [{"defects": 1, "size": 10}, {"defects": 1, "size": 12}]).valid is False


def test_defect_pareto_sorting_and_cumulative():
    res = compute_defect_pareto([
        {"type": "Scratch", "count": 10, "unitCost": 5.0},
        {"type": "Burr", "count": 50, "unitCost": 10.0},
        {"type": "Scratch", "count": 15, "unitCost": 5.0},
        {"type": "Crack", "count": 25, "unitCost": 20.0},
    ])
    assert res.valid is True
    assert res.total_defects == pytest.approx(100.0)
    assert res.total_cost == pytest.approx(50 * 10.0 + 25 * 20.0 + 25 * 5.0)
    assert res.top_type == "Burr"
    assert [it.type for it in res.items] == ["Burr", "Crack", "Scratch"]
    assert res.items[-1].cum_pct == pytest.approx(100.0)
    assert res.items[0].vital_few is True
    assert res.items[1].vital_few is True


def test_spaghetti_flow_euclidean_rectilinear_and_waste():
    stations = [
        {"id": "S1", "name": "Receiving", "x": 0.0, "y": 0.0},
        {"id": "S2", "name": "CNC", "x": 3.0, "y": 4.0},
        {"id": "S3", "name": "Pack", "x": 6.0, "y": 0.0},
    ]
    paths = [
        {
            "id": "P1",
            "flowType": "operator",
            "waypoints": [{"stationId": "S1"}, {"stationId": "S2"}, {"stationId": "S3"}],
            "tripsPerShift": 10,
            "distanceMetric": "euclidean",
        },
        {
            "id": "P2",
            "flowType": "forklift",
            "waypoints": [{"stationId": "S1"}, {"stationId": "S2"}],
            "tripsPerShift": 5,
            "distanceMetric": "rectilinear",
        },
    ]
    res = compute_spaghetti_flow(stations, paths, walk_speed_mps=1.2, forklift_speed_mps=2.0, cost_per_meter=0.5)
    assert res.valid is True
    assert res.path_results[0].trip_distance == pytest.approx(10.0)
    assert res.path_results[0].shift_distance == pytest.approx(100.0)
    assert res.path_results[1].trip_distance == pytest.approx(7.0)
    assert res.path_results[1].shift_distance == pytest.approx(35.0)
    assert res.operator_distance == pytest.approx(100.0)
    assert res.forklift_distance == pytest.approx(35.0)
    assert res.material_distance == pytest.approx(0.0)
    assert res.total_shift_distance == pytest.approx(135.0)
    assert res.total_slp_score == pytest.approx(67.5)
    # Ideal = P1 straight (6 * 10 = 60) + P2 straight (5 * 5 = 25) = 85
    assert res.ideal_min_distance == pytest.approx(85.0)
    assert res.flow_waste_distance == pytest.approx(50.0)
    assert res.flow_waste_pct == pytest.approx((50.0 / 135.0) * 100.0)
    assert res.total_travel_min == pytest.approx((100.0 / 1.2 + 35.0 / 2.0) / 60.0)
