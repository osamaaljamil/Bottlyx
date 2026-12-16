"""Pytest suite for python/simulation.py."""
import pytest

from simulation import (
    StationConfig,
    compare_bottleneck_buffers,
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
