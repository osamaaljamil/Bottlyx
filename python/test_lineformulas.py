"""Pytest benchmark suite verifying python/lineformulas.py against exact JS benchmark cases."""
import pytest

from lineformulas import (
    LapRecord,
    ProductSpec,
    TaskSpec,
    compare_exact_vs_rpw,
    compute_bottleneck,
    compute_exact_line_balance,
    compute_fjsp_schedule,
    compute_kanban,
    compute_lap_statistics,
    compute_littles_law,
    compute_mixed_model_balance,
    compute_oee,
    compute_rpw,
    compute_toc_mix,
    evaluate_station_balance,
    export_laps_to_bottleneck,
    export_laps_to_rpw,
    export_laps_to_smed,
)


def test_oee_skill24_benchmark():
    res = compute_oee(
        shift_min=480,
        planned_stop_min=30,
        breakdown_min=45,
        changeover_min=25,
        ideal_cycle_min=1.2,
        total_units=260,
        defects=14,
    )
    assert res.planned_time_min == pytest.approx(450.0)
    assert res.run_time_min == pytest.approx(380.0)
    assert res.availability * 100 == pytest.approx(84.4, abs=0.1)
    assert res.performance * 100 == pytest.approx(82.1, abs=0.1)
    assert res.quality * 100 == pytest.approx(94.6, abs=0.1)
    assert res.oee * 100 == pytest.approx(65.6, abs=0.1)


def test_bottleneck_benchmark():
    res = compute_bottleneck(
        available_time_sec=27000,
        demand_units=600,
        cycle_times_sec=[38, 42, 52, 40, 36],
    )
    assert res.takt_time_sec == pytest.approx(45.0)
    assert res.bottleneck.station_number == 3
    assert res.bottleneck.cycle_time_sec == pytest.approx(52.0)
    assert res.bottleneck.utilization_pct == pytest.approx(115.56, abs=0.05)
    assert res.shift_capacity_units == 519
    assert res.capacity_gap_units == 81


def test_rpw_line_balancing_benchmark():
    tasks = [
        TaskSpec("A", 10, ()),
        TaskSpec("B", 20, ("A",)),
        TaskSpec("C", 15, ("A",)),
        TaskSpec("D", 25, ("B", "C")),
        TaskSpec("E", 10, ("D",)),
        TaskSpec("F", 5, ("E",)),
    ]
    res = compute_rpw(tasks, takt_sec=40)
    assert res.positional_weights == {"A": 85, "B": 60, "C": 55, "D": 40, "E": 15, "F": 5}
    assert [list(s.task_ids) for s in res.stations] == [["A", "B"], ["C", "D"], ["E", "F"]]
    assert [s.load_sec for s in res.stations] == [30, 40, 15]
    assert res.min_stations == 3
    assert res.actual_stations == 3
    assert res.line_efficiency * 100 == pytest.approx(70.8, abs=0.1)
    assert res.balance_delay * 100 == pytest.approx(29.2, abs=0.1)
    assert res.smoothness_index == pytest.approx(26.93, abs=0.01)


def test_kanban_sizing_benchmark():
    res = compute_kanban(
        shift_demand=480,
        shift_hours=8,
        lead_time_hours=4,
        bin_size=30,
        safety_factor=0.15,
    )
    assert res.demand_per_hour == pytest.approx(60.0)
    assert res.raw_cards == pytest.approx(9.2)
    assert res.cards == 10
    assert res.max_wip_units == pytest.approx(300.0)


def test_littles_law_benchmarks():
    r_before = compute_littles_law(throughput=60, wip=600)
    r_after = compute_littles_law(throughput=60, wip=240)
    assert r_before["lead_time"] == pytest.approx(10.0)
    assert r_after["lead_time"] == pytest.approx(4.0)


def test_toc_product_mix_benchmark():
    products = [
        ProductSpec("A", price=100, material_cost=40, bottleneck_min=17, demand_cap=80),
        ProductSpec("B", price=75, material_cost=30, bottleneck_min=5, demand_cap=150),
        ProductSpec("C", price=60, material_cost=20, bottleneck_min=8, demand_cap=100),
    ]
    res = compute_toc_mix(products, bottleneck_cap_min=2400)
    toc_qty = {a.name: a.units for a in res.toc_plan.allocations}
    margin_qty = {a.name: a.units for a in res.unit_margin_plan.allocations}

    assert toc_qty["B"] == pytest.approx(150.0)
    assert toc_qty["C"] == pytest.approx(100.0)
    assert toc_qty["A"] == pytest.approx(50.0)
    assert res.toc_plan.total_throughput == pytest.approx(13750.0)

    assert margin_qty["A"] == pytest.approx(80.0)
    assert margin_qty["B"] == pytest.approx(150.0)
    assert margin_qty["C"] == pytest.approx(36.25)
    assert res.unit_margin_plan.total_throughput == pytest.approx(13000.0)
    assert res.margin_trap_dollars == pytest.approx(750.0)


def test_kanban_tiny_positive_demand_requires_at_least_one_card():
    res = compute_kanban(lead_time_hours=1e-12, bin_size=100, demand_per_hour=1)
    assert res.cards == 1


def test_lap_statistics_and_va_nva_wait_split():
    empty = compute_lap_statistics([])
    assert empty.valid is False
    assert empty.lap_count == 0

    laps = [
        LapRecord(id="L1", index=1, element_name="Pick Part", station_name="S1", duration_ms=4000, category="VA", smed_tag="Internal"),
        {"id": "L2", "index": 2, "elementName": "Pick Part", "stationName": "S1", "durationSec": 6.0, "category": "va", "smedTag": "internal"},
        {"id": "L3", "index": 3, "elementName": "Walk to Bin", "stationName": "S1", "durationSec": 5.0, "category": "NVA", "smedTag": "External"},
        {"id": "L4", "index": 4, "elementName": "Wait Press", "stationName": "S2", "durationSec": 5.0, "category": "WAIT", "smedTag": "External"},
    ]
    res = compute_lap_statistics(laps)
    assert res.valid is True
    assert res.lap_count == 4
    assert res.total_sec == pytest.approx(20.0)
    assert res.total_min == pytest.approx(20.0 / 60.0)
    assert res.mean_sec == pytest.approx(5.0)
    assert res.min_sec == pytest.approx(4.0)
    assert res.max_sec == pytest.approx(6.0)
    assert res.std_sec == pytest.approx((2.0 / 3.0) ** 0.5)
    assert res.cv == pytest.approx(((2.0 / 3.0) ** 0.5) / 5.0)
    assert res.va_sec == pytest.approx(10.0)
    assert res.nva_sec == pytest.approx(5.0)
    assert res.wait_sec == pytest.approx(5.0)
    assert res.va_pct + res.nva_pct + res.wait_pct == pytest.approx(100.0)
    assert res.internal_min == pytest.approx(10.0 / 60.0)
    assert res.external_min == pytest.approx(10.0 / 60.0)
    assert len(res.element_summary) == 3
    assert res.element_summary[0].element_name == "Pick Part"
    assert res.element_summary[0].count == 2
    assert res.element_summary[0].mean_sec == pytest.approx(5.0)


def test_lap_exports_bottleneck_rpw_smed():
    laps = [
        {"id": "L1", "index": 1, "elementName": "Pick Part", "stationName": "S1", "durationSec": 4.0, "category": "VA", "smedTag": "Internal"},
        {"id": "L2", "index": 2, "elementName": "Pick Part", "stationName": "S1", "durationSec": 6.0, "category": "VA", "smedTag": "Internal"},
        {"id": "L3", "index": 3, "elementName": "Walk to Bin", "stationName": "S1", "durationSec": 5.0, "category": "NVA", "smedTag": "External"},
        {"id": "L4", "index": 4, "elementName": "Wait Press", "stationName": "S2", "durationSec": 5.0, "category": "WAIT", "smedTag": "External", "preds": "Pick Part, Unknown, L4"},
    ]

    bn_by_st = export_laps_to_bottleneck(laps, mode="by-station", stat="mean")
    assert bn_by_st.valid is True
    assert [(s.name, s.cycle_sec) for s in bn_by_st.stations] == [("S1", 5.0), ("S2", 5.0)]
    bn_calc = compute_bottleneck(27000, 600, [s.cycle_sec for s in bn_by_st.stations], [s.name for s in bn_by_st.stations])
    assert bn_calc.shift_capacity_units == 5400

    bn_sum = export_laps_to_bottleneck(laps, mode="sum-elements", station_name="Cell 1")
    assert bn_sum.valid is True
    assert len(bn_sum.stations) == 1
    assert bn_sum.stations[0].name == "Cell 1"
    assert bn_sum.stations[0].cycle_sec == pytest.approx(15.0)

    rpw_exp = export_laps_to_rpw(laps, sequential_preds=True)
    assert rpw_exp.valid is True
    assert [t.id for t in rpw_exp.tasks] == ["T1", "T2", "T3"]
    assert rpw_exp.tasks[0].predecessors == ()
    assert rpw_exp.tasks[1].predecessors == ("T1",)
    assert rpw_exp.tasks[2].predecessors == ("T1",)  # resolved explicit "Pick Part", dropped unknown & self
    rpw_res = compute_rpw(rpw_exp.tasks, takt_sec=10.0)
    assert rpw_res.actual_stations == 2

    smed_exp = export_laps_to_smed(laps)
    assert smed_exp.valid is True
    assert smed_exp.internal_min == pytest.approx(5.0 / 60.0, abs=1e-4)
    assert smed_exp.external_min == pytest.approx(10.0 / 60.0, abs=1e-4)
    assert smed_exp.total_before_min == pytest.approx(15.0 / 60.0, abs=1e-4)


def test_evaluate_station_balance_valid_and_violation():
    valid_stations = [
        {"index": 1, "tasks": [{"id": "A", "time": 10, "preds": []}, {"id": "B", "time": 20, "preds": ["A"]}]},
        {"index": 2, "tasks": [{"id": "C", "time": 15, "preds": ["A"]}, {"id": "D", "time": 25, "preds": ["B", "C"]}]},
    ]
    ok = evaluate_station_balance(valid_stations, takt_sec=40.0)
    assert ok.valid is True
    assert ok.is_precedence_valid is True
    assert ok.precedence_violations == ()
    assert ok.actual_stations == 2
    assert ok.total_work_sec == pytest.approx(70.0)
    assert ok.efficiency == pytest.approx(70.0 / 80.0)
    assert ok.smoothness_index == pytest.approx(10.0)

    bad_stations = [
        {"index": 1, "tasks": [{"id": "B", "time": 20, "preds": ["A"]}]},
        {"index": 2, "tasks": [{"id": "A", "time": 10, "preds": []}]},
    ]
    bad = evaluate_station_balance(bad_stations, takt_sec=40.0)
    assert bad.valid is True
    assert bad.is_precedence_valid is False
    assert len(bad.precedence_violations) == 1
    assert bad.precedence_violations[0].task_id == "B"
    assert bad.precedence_violations[0].pred_id == "A"
    assert bad.precedence_violations[0].task_station == 1
    assert bad.precedence_violations[0].pred_station == 2


def test_mixed_model_balance_overload_detection():
    models = [{"name": "M1", "demand": 60}, {"name": "M2", "demand": 40}]
    tasks = [
        {"id": "T1", "preds": [], "timesByModel": {"M1": 10, "M2": 20}},
        {"id": "T2", "preds": ["T1"], "timesByModel": {"M1": 10, "M2": 20}},
    ]
    res = compute_mixed_model_balance(models, tasks, takt_sec=30.0)
    assert res.valid is True
    assert res.total_demand == pytest.approx(100.0)
    assert len(res.stations) == 1  # weighted load 28 <= 30
    assert res.stations[0].model_loads["M1"] == pytest.approx(20.0)
    assert res.stations[0].model_loads["M2"] == pytest.approx(40.0)
    assert res.peak_model_load == pytest.approx(40.0)
    assert res.has_model_overload is True
    assert res.stations[0].over_takt_models == ("M2",)


def test_exact_vs_rpw_beats_rpw_on_suboptimal_and_smoothness_benchmarks():
    # Classic benchmark: Exact <= RPW
    classic = [
        TaskSpec("A", 10, ()),
        TaskSpec("B", 20, ("A",)),
        TaskSpec("C", 15, ("A",)),
        TaskSpec("D", 25, ("B", "C")),
        TaskSpec("E", 10, ("D",)),
        TaskSpec("F", 5, ("E",)),
    ]
    classic_exact = compute_exact_line_balance(classic, takt_sec=40.0)
    assert classic_exact.is_exact is True
    assert classic_exact.actual_stations <= 3

    # Constructed 5-task RPW-suboptimal benchmark (takt=10, total=20 -> N_min=2, RPW=3, Exact=2)
    rpw_subopt = [
        TaskSpec("T1", 6, ()),
        TaskSpec("T2", 2, ()),
        TaskSpec("T3", 5, ()),
        TaskSpec("T4", 4, ()),
        TaskSpec("T5", 3, ("T1", "T2")),
    ]
    cmp_res = compare_exact_vs_rpw(rpw_subopt, takt_sec=10.0)
    assert cmp_res.valid is True
    assert cmp_res.rpw.actual_stations == 3
    assert cmp_res.exact.actual_stations == 2
    assert cmp_res.exact.is_exact is True
    assert cmp_res.station_delta == 1
    assert cmp_res.exact_improved is True
    assert cmp_res.exact.line_efficiency == pytest.approx(1.0)
    assert cmp_res.exact.smoothness_index == pytest.approx(0.0)

    # Smoothness tie-breaker when station count is equal: [30, 10, 20] at takt=40
    smooth_tasks = [TaskSpec("S1", 30, ()), TaskSpec("S2", 20, ()), TaskSpec("S3", 10, ())]
    cmp_smooth = compare_exact_vs_rpw(smooth_tasks, takt_sec=40.0)
    assert cmp_smooth.rpw.actual_stations == 2
    assert cmp_smooth.exact.actual_stations == 2
    assert cmp_smooth.station_delta == 0
    assert cmp_smooth.exact.smoothness_index == pytest.approx(0.0)
    assert cmp_smooth.rpw.smoothness_index == pytest.approx(20.0)
    assert cmp_smooth.exact_improved is True


def test_fjsp_schedule_setup_matrix_and_rules():
    machines = ["M1", "M2"]
    jobs = [
        {
            "id": "J1",
            "family": "F1",
            "due": 12,
            "operations": [
                {"opId": "J1-O1", "eligibleMachines": [{"machine": "M1", "procTime": 4}, {"machine": "M2", "procTime": 6}]},
                {"opId": "J1-O2", "eligibleMachines": [{"machine": "M1", "procTime": 3}, {"machine": "M2", "procTime": 5}]},
            ],
        },
        {
            "id": "J2",
            "family": "F2",
            "due": 10,
            "operations": [
                {"opId": "J2-O1", "eligibleMachines": [{"machine": "M1", "procTime": 5}, {"machine": "M2", "procTime": 4}]},
                {"opId": "J2-O2", "eligibleMachines": [{"machine": "M1", "procTime": 6}, {"machine": "M2", "procTime": 3}]},
            ],
        },
    ]
    setups = {
        "M1": {"F1": {"F2": 4}, "F2": {"F1": 4}},
        "M2": {"F1": {"F2": 2}, "F2": {"F1": 2}},
    }

    res1 = compute_fjsp_schedule(machines, jobs, setup_matrices=setups, rule="AUTO")
    res2 = compute_fjsp_schedule(machines, jobs, setup_matrices=setups, rule="AUTO")
    assert res1.valid is True
    assert res1 == res2  # deterministic
    assert set(res1.comparison.keys()) == {"SPT", "EDD", "MWR", "FIFO"}
    assert res1.makespan == min(v["makespan"] for v in res1.comparison.values())

    # Check intra-job precedence & non-overlapping machine intervals
    by_job: dict[str, list[tuple[float, float]]] = {}
    by_machine: dict[str, list[tuple[float, float]]] = {m: [] for m in machines}
    for op in res1.schedule:
        assert op.setup_start <= op.setup_end <= op.proc_start <= op.proc_end
        by_job.setdefault(op.job_id, []).append((op.proc_start, op.proc_end))
        by_machine[op.machine].append((op.setup_start, op.proc_end))
    for intervals in by_job.values():
        for i in range(1, len(intervals)):
            assert intervals[i][0] >= intervals[i - 1][1] - 1e-9
    for intervals in by_machine.values():
        for i in range(1, len(intervals)):
            assert intervals[i][0] >= intervals[i - 1][1] - 1e-9

    # Validation checks
    assert compute_fjsp_schedule([], jobs).valid is False
    assert compute_fjsp_schedule(machines, [{"id": "Bad", "operations": [{"opId": "O1", "eligibleMachines": [{"machine": "M99", "procTime": 5}]}]}]).valid is False
