"""Pytest suite for python/simulation.py."""
import pytest

from simulation import (
    StationConfig,
    analyze_dynamic_bottlenecks,
    compare_bottleneck_buffers,
    compute_rerouting_plan,
    run_serial_line,
    run_serial_line_once,
)


def _deterministic_stations() -> list[StationConfig]:
    cts = [30.0, 34.0, 42.0, 36.0, 32.0]
    return [StationConfig(name=f"Station {i + 1}", mean_cycle_sec=ct, distribution="fixed") for i, ct in enumerate(cts)]


def test_deterministic_throughput_and_bottleneck_utilization():
    res = run_serial_line_once(
        stations=_deterministic_stations(),
        buffer_capacities=[5, 5, 5, 5],
        sim_hours=10.0,
        warmup_hours=1.0,
        seed=42,
    )
    expected_th = 3600.0 / 42.0  # 85.714 u/h
    assert abs(res.throughput_per_hour - expected_th) / expected_th <= 0.02

    utils = [st.utilization_pct for st in res.station_stats]
    max_idx = utils.index(max(utils))
    assert max_idx == 2  # Station 3 (0-indexed 2) has highest utilization
    assert res.station_stats[2].utilization_pct > 98.0


def test_breakdowns_strictly_reduce_throughput():
    det = run_serial_line_once(
        stations=_deterministic_stations(),
        buffer_capacities=[5, 5, 5, 5],
        sim_hours=10.0,
        warmup_hours=1.0,
        seed=42,
    )
    cts = [30.0, 34.0, 42.0, 36.0, 32.0]
    with_breakdowns = [
        StationConfig(
            name=f"Station {i + 1}",
            mean_cycle_sec=ct,
            distribution="fixed",
            mtbf_sec=1800.0,
            mttr_sec=240.0,
        )
        for i, ct in enumerate(cts)
    ]
    br_res = run_serial_line_once(
        stations=with_breakdowns,
        buffer_capacities=[5, 5, 5, 5],
        sim_hours=10.0,
        warmup_hours=1.0,
        seed=42,
    )
    assert br_res.throughput_per_hour < det.throughput_per_hour


def test_reproducibility_with_identical_seed():
    stations = [
        StationConfig("S1", 30.0, "lognormal", cv=0.2, mtbf_sec=2400.0, mttr_sec=180.0),
        StationConfig("S2", 34.0, "lognormal", cv=0.2, mtbf_sec=2400.0, mttr_sec=180.0),
        StationConfig("S3", 42.0, "lognormal", cv=0.2, mtbf_sec=2400.0, mttr_sec=180.0),
        StationConfig("S4", 36.0, "lognormal", cv=0.2),
        StationConfig("S5", 32.0, "lognormal", cv=0.2),
    ]
    run1 = run_serial_line(stations, [5, 5, 5, 5], sim_hours=8.0, warmup_hours=1.0, replications=3, base_seed=123)
    run2 = run_serial_line(stations, [5, 5, 5, 5], sim_hours=8.0, warmup_hours=1.0, replications=3, base_seed=123)

    assert run1.throughput_ci == run2.throughput_ci
    assert run1.avg_wip_ci == run2.avg_wip_ci
    assert run1.station_utilization_mean_pct == run2.station_utilization_mean_pct


def test_buffer_comparison_runner():
    scenarios = compare_bottleneck_buffers(buffer_sizes=(2, 5), replications=3, sim_hours=8.0, warmup_hours=1.0, base_seed=7)
    assert set(scenarios.keys()) == {2, 5}
    for agg in scenarios.values():
        assert agg.throughput_ci.mean > 0
        assert agg.throughput_ci.upper >= agg.throughput_ci.lower


def test_zero_cycle_time_rejected():
    bad = [StationConfig("S1", 0.0, "fixed"), StationConfig("S2", 30.0, "fixed")]
    with pytest.raises(ValueError, match="mean_cycle_sec"):
        run_serial_line_once(bad, [5], sim_hours=2.0, warmup_hours=0.5, seed=1)


def test_finite_buffer_size_effect_with_crn():
    stations = [
        StationConfig("S1", 32.0, "lognormal", cv=0.2, mtbf_sec=1200.0, mttr_sec=180.0),
        StationConfig("S2", 40.0, "lognormal", cv=0.2, mtbf_sec=1200.0, mttr_sec=200.0),
        StationConfig("S3", 34.0, "lognormal", cv=0.2, mtbf_sec=1500.0, mttr_sec=180.0),
    ]
    tight = run_serial_line(stations, [1, 1], sim_hours=12.0, warmup_hours=2.0, replications=4, base_seed=77)
    buffered = run_serial_line(stations, [10, 10], sim_hours=12.0, warmup_hours=2.0, replications=4, base_seed=77)
    assert buffered.throughput_ci.mean > tight.throughput_ci.mean
    assert tight.station_blocking_mean_pct[0] > buffered.station_blocking_mean_pct[0]


def test_wip_profile_and_growth_populated():
    res = run_serial_line_once(
        stations=_deterministic_stations(),
        buffer_capacities=[5, 5, 5, 5],
        sim_hours=6.0,
        warmup_hours=1.0,
        seed=42,
        sample_interval_sec=600.0,
    )
    assert len(res.wip_profile) >= 20
    assert res.max_wip >= res.avg_wip
    assert len(res.buffer_stats) == 4
    assert isinstance(res.wip_growth_per_hour, float)


def test_dynamic_bottlenecks_shifting_and_alerts():
    stations = [
        {"name": "S1", "cycleSec": 30.0, "breakdownMin": 0.0, "wipUpstream": 2, "bufferCap": 20},
        {"name": "S2", "cycleSec": 38.0, "breakdownMin": 120.0, "wipUpstream": 18, "bufferCap": 20},
        {"name": "S3", "cycleSec": 42.0, "breakdownMin": 0.0, "wipUpstream": 4, "bufferCap": 20},
    ]
    snapshots = [
        {"oeePct": 72.0, "bottleneckUtilPct": 86.0},
        {"oeePct": 68.0, "bottleneckUtilPct": 91.0},
        {"oeePct": 63.0, "bottleneckUtilPct": 95.0},
    ]
    sim_stub = {
        "avgWip": 22.0,
        "wipGrowthPerHour": 1.5,
        "stationStats": [
            {"name": "S1", "utilizationPct": 65.0, "blockingPct": 22.0},
            {"name": "S2", "utilizationPct": 96.0, "blockingPct": 2.0},
            {"name": "S3", "utilizationPct": 88.0, "blockingPct": 0.0},
        ],
    }
    res = analyze_dynamic_bottlenecks(
        stations=stations,
        demand=600,
        available_time_sec=27000.0,
        snapshots=snapshots,
        sim_result=sim_stub,
    )
    assert res.valid is True
    assert res.nominal_bottleneck is not None and res.nominal_bottleneck.name == "S3"
    assert res.effective_bottleneck is not None and res.effective_bottleneck.name == "S2"
    assert res.is_shifting is True
    assert res.lead_time_to_breach_shifts == pytest.approx(0.0)
    triggers = {a.trigger_type for a in res.alerts}
    assert {"SHIFTING_BOTTLENECK", "BUFFER_SATURATION", "AVAILABILITY_DRIFT", "WIP_SURGE"}.issubset(triggers)

    # Positive lead_time_to_breach_shifts when effective util < 100% and slope > 0
    sub_100 = analyze_dynamic_bottlenecks(
        stations=[{"name": "S1", "cycleSec": 40.0}],
        demand=600,
        available_time_sec=27000.0,
        snapshots=[{"oeePct": 80.0, "bottleneckUtilPct": 85.0}, {"oeePct": 78.0, "bottleneckUtilPct": 89.0}],
    )
    # takt = 45s -> util = 40/45*100 = 88.8889%, slope = 4.0 -> (100 - 88.8889)/4 = 2.7778
    assert sub_100.lead_time_to_breach_shifts == pytest.approx((100.0 - (40.0 / 45.0) * 100.0) / 4.0)


def test_rerouting_plan_capacity_recovery_and_validation():
    stations = [
        {"name": "S1", "cycleSec": 30.0},
        {"name": "S2", "cycleSec": 40.0},
        {"name": "S3", "cycleSec": 50.0},
        {"name": "S4", "cycleSec": 35.0},
    ]
    routes = [
        {"fromStation": "S3", "toStation": "S1", "offloadPct": 20.0, "transferPenaltySec": 2.0},
    ]
    res = compute_rerouting_plan(stations, routes, demand=600, available_time_sec=27000.0)
    assert res.valid is True
    assert res.old_bottleneck_station == "S3"
    assert res.new_bottleneck_station == "S1"
    assert res.old_shift_capacity == 540
    assert res.new_shift_capacity == 642
    assert res.capacity_recovered == 102
    assert res.new_capacity_gap == -42

    # Validation checks
    bad_self = compute_rerouting_plan(stations, [{"fromStation": "S3", "toStation": "S3", "offloadPct": 10}], 600, 27000)
    assert bad_self.valid is False
    bad_unknown = compute_rerouting_plan(stations, [{"fromStation": "S3", "toStation": "S99", "offloadPct": 10}], 600, 27000)
    assert bad_unknown.valid is False
