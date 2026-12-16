"""Pytest benchmark suite verifying python/lineformulas.py against exact JS benchmark cases."""
import pytest

from lineformulas import (
    ProductSpec,
    TaskSpec,
    compute_bottleneck,
    compute_kanban,
    compute_littles_law,
    compute_oee,
    compute_rpw,
    compute_toc_mix,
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
