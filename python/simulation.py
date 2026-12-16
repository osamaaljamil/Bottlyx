"""SimPy discrete-event simulation of a 5-station serial production line with finite buffers."""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Literal, Sequence

import numpy as np
import simpy
from scipy import stats


@dataclass(frozen=True)
class StationConfig:
    name: str
    mean_cycle_sec: float
    distribution: Literal["fixed", "lognormal"] = "fixed"
    cv: float = 0.15
    mtbf_sec: float | None = None
    mttr_sec: float | None = None


@dataclass(frozen=True)
class StationRunStats:
    name: str
    utilization_pct: float
    starving_pct: float
    blocking_pct: float
    downtime_pct: float


@dataclass(frozen=True)
class ReplicationResult:
    seed: int | None
    throughput_per_hour: float
    avg_wip: float
    completed_units: int
    station_stats: tuple[StationRunStats, ...]


@dataclass(frozen=True)
class ConfidenceInterval:
    mean: float
    half_width: float
    lower: float
    upper: float


@dataclass(frozen=True)
class AggregatedSimulationResult:
    replications: tuple[ReplicationResult, ...]
    throughput_ci: ConfidenceInterval
    avg_wip_ci: ConfidenceInterval
    station_utilization_mean_pct: tuple[float, ...]
    station_starving_mean_pct: tuple[float, ...]
    station_blocking_mean_pct: tuple[float, ...]


def _overlap_after_warmup(start: float, end: float, warmup_sec: float) -> float:
    if end <= warmup_sec or end <= start:
        return 0.0
    return end - max(start, warmup_sec)


def _sample_cycle_time(cfg: StationConfig, rng: np.random.Generator) -> float:
    if cfg.distribution == "fixed":
        return float(cfg.mean_cycle_sec)
    if cfg.distribution == "lognormal":
        cv = max(1e-6, cfg.cv)
        sigma = math.sqrt(math.log(1.0 + cv * cv))
        mu = math.log(cfg.mean_cycle_sec) - 0.5 * sigma * sigma
        return float(rng.lognormal(mean=mu, sigma=sigma))
    raise ValueError(f"unsupported distribution: {cfg.distribution}")


def _compute_ci(values: Sequence[float], confidence: float = 0.95) -> ConfidenceInterval:
    arr = np.asarray(values, dtype=float)
    n = arr.size
    mean = float(np.mean(arr))
    if n < 2:
        return ConfidenceInterval(mean=mean, half_width=0.0, lower=mean, upper=mean)
    std = float(np.std(arr, ddof=1))
    t_crit = float(stats.t.ppf(0.5 + confidence / 2.0, df=n - 1))
    hw = t_crit * std / math.sqrt(n)
    return ConfidenceInterval(mean=mean, half_width=hw, lower=mean - hw, upper=mean + hw)


def run_serial_line_once(
    stations: Sequence[StationConfig],
    buffer_capacities: Sequence[int],
    sim_hours: float = 10.0,
    warmup_hours: float = 1.0,
    seed: int | None = None,
) -> ReplicationResult:
    """Run a single SimPy replication of a serial line with finite inter-station buffers."""
    n_stations = len(stations)
    if n_stations < 2:
        raise ValueError("at least 2 stations are required")
    if len(buffer_capacities) != n_stations - 1:
        raise ValueError("buffer_capacities length must be len(stations) - 1")
    if any(cap <= 0 for cap in buffer_capacities):
        raise ValueError("all buffer capacities must be positive integers")
    if any(st.mean_cycle_sec <= 0 for st in stations):
        raise ValueError("all station mean_cycle_sec values must be positive")
    if sim_hours <= warmup_hours or warmup_hours < 0:
        raise ValueError("require 0 <= warmup_hours < sim_hours")

    total_sec = sim_hours * 3600.0
    warmup_sec = warmup_hours * 3600.0
    obs_sec = total_sec - warmup_sec

    rng = np.random.default_rng(seed)
    env = simpy.Environment()
    buffers = [simpy.Store(env, capacity=int(cap)) for cap in buffer_capacities]

    busy_time = [0.0] * n_stations
    starve_time = [0.0] * n_stations
    block_time = [0.0] * n_stations
    down_time = [0.0] * n_stations

    # Track open interval state for exact end-of-horizon truncation
    active_state: list[tuple[str, float] | None] = [None] * n_stations

    completed_units = 0
    current_wip = 0
    wip_area = 0.0
    last_wip_t = 0.0

    def record_wip_change(delta: int) -> None:
        nonlocal current_wip, wip_area, last_wip_t
        now = env.now
        dt = _overlap_after_warmup(last_wip_t, now, warmup_sec)
        wip_area += current_wip * dt
        last_wip_t = now
        current_wip += delta

    def station_process(idx: int, cfg: StationConfig):
        nonlocal completed_units
        has_breakdowns = (
            cfg.mtbf_sec is not None
            and cfg.mttr_sec is not None
            and cfg.mtbf_sec > 0
            and cfg.mttr_sec > 0
        )
        time_to_fail = float(rng.exponential(cfg.mtbf_sec)) if has_breakdowns else math.inf
        part_seq = 0

        while True:
            # 1. Acquire part from upstream buffer (station 0 has infinite supply)
            if idx == 0:
                part_seq += 1
                part = part_seq
                record_wip_change(+1)
            else:
                t0 = env.now
                active_state[idx] = ("starve", t0)
                part = yield buffers[idx - 1].get()
                starve_time[idx] += _overlap_after_warmup(t0, env.now, warmup_sec)
                active_state[idx] = None

            # 2. Process part (with optional exponential breakdowns interrupting active run time)
            rem_proc = _sample_cycle_time(cfg, rng)
            while rem_proc > 1e-12:
                if has_breakdowns and rem_proc >= time_to_fail:
                    run_chunk = time_to_fail
                    t_run = env.now
                    active_state[idx] = ("busy", t_run)
                    yield env.timeout(run_chunk)
                    busy_time[idx] += _overlap_after_warmup(t_run, env.now, warmup_sec)
                    active_state[idx] = None
                    rem_proc -= run_chunk

                    repair = float(rng.exponential(cfg.mttr_sec))  # type: ignore[arg-type]
                    t_down = env.now
                    active_state[idx] = ("down", t_down)
                    yield env.timeout(repair)
                    down_time[idx] += _overlap_after_warmup(t_down, env.now, warmup_sec)
                    active_state[idx] = None

                    time_to_fail = float(rng.exponential(cfg.mtbf_sec))  # type: ignore[arg-type]
                else:
                    t_run = env.now
                    active_state[idx] = ("busy", t_run)
                    yield env.timeout(rem_proc)
                    busy_time[idx] += _overlap_after_warmup(t_run, env.now, warmup_sec)
                    active_state[idx] = None
                    if has_breakdowns:
                        time_to_fail -= rem_proc
                    rem_proc = 0.0

            # 3. Release part to downstream buffer or exit line
            if idx < n_stations - 1:
                t_blk = env.now
                active_state[idx] = ("block", t_blk)
                yield buffers[idx].put(part)
                block_time[idx] += _overlap_after_warmup(t_blk, env.now, warmup_sec)
                active_state[idx] = None
            else:
                record_wip_change(-1)
                if env.now >= warmup_sec:
                    completed_units += 1

    for i, st_cfg in enumerate(stations):
        env.process(station_process(i, st_cfg))

    env.run(until=total_sec)

    # Finalize WIP area and any open station state up to total_sec
    wip_area += current_wip * _overlap_after_warmup(last_wip_t, total_sec, warmup_sec)
    for i, st in enumerate(active_state):
        if st is None:
            continue
        state_name, t_start = st
        dt = _overlap_after_warmup(t_start, total_sec, warmup_sec)
        if state_name == "busy":
            busy_time[i] += dt
        elif state_name == "starve":
            starve_time[i] += dt
        elif state_name == "block":
            block_time[i] += dt
        elif state_name == "down":
            down_time[i] += dt

    obs_hours = obs_sec / 3600.0
    throughput_per_hour = completed_units / obs_hours
    avg_wip = wip_area / obs_sec

    station_stats = tuple(
        StationRunStats(
            name=stations[i].name,
            utilization_pct=(busy_time[i] / obs_sec) * 100.0,
            starving_pct=(starve_time[i] / obs_sec) * 100.0,
            blocking_pct=(block_time[i] / obs_sec) * 100.0,
            downtime_pct=(down_time[i] / obs_sec) * 100.0,
        )
        for i in range(n_stations)
    )

    return ReplicationResult(
        seed=seed,
        throughput_per_hour=throughput_per_hour,
        avg_wip=avg_wip,
        completed_units=completed_units,
        station_stats=station_stats,
    )


def run_serial_line(
    stations: Sequence[StationConfig],
    buffer_capacities: Sequence[int],
    sim_hours: float = 10.0,
    warmup_hours: float = 1.0,
    replications: int = 10,
    base_seed: int | None = 42,
) -> AggregatedSimulationResult:
    """Run multiple replications and compute 95% confidence intervals."""
    if replications < 1:
        raise ValueError("replications must be >= 1")

    runs: list[ReplicationResult] = []
    for r in range(replications):
        rep_seed = None if base_seed is None else base_seed + r
        runs.append(
            run_serial_line_once(
                stations=stations,
                buffer_capacities=buffer_capacities,
                sim_hours=sim_hours,
                warmup_hours=warmup_hours,
                seed=rep_seed,
            )
        )

    th_ci = _compute_ci([r.throughput_per_hour for r in runs])
    wip_ci = _compute_ci([r.avg_wip for r in runs])
    n_st = len(stations)

    util_means = tuple(float(np.mean([r.station_stats[i].utilization_pct for r in runs])) for i in range(n_st))
    starve_means = tuple(float(np.mean([r.station_stats[i].starving_pct for r in runs])) for i in range(n_st))
    block_means = tuple(float(np.mean([r.station_stats[i].blocking_pct for r in runs])) for i in range(n_st))

    return AggregatedSimulationResult(
        replications=tuple(runs),
        throughput_ci=th_ci,
        avg_wip_ci=wip_ci,
        station_utilization_mean_pct=util_means,
        station_starving_mean_pct=starve_means,
        station_blocking_mean_pct=block_means,
    )


def compare_bottleneck_buffers(
    buffer_sizes: Sequence[int] = (2, 5, 10),
    replications: int = 10,
    sim_hours: float = 24.0,
    warmup_hours: float = 2.0,
    base_seed: int = 100,
) -> dict[int, AggregatedSimulationResult]:
    """Compare buffer capacities placed immediately before the bottleneck (Station 3)."""
    stations = [
        StationConfig("S1 Stamping", 30.0, "lognormal", cv=0.15, mtbf_sec=3600.0, mttr_sec=180.0),
        StationConfig("S2 Forming", 34.0, "lognormal", cv=0.15, mtbf_sec=3200.0, mttr_sec=200.0),
        StationConfig("S3 Bottleneck CNC", 42.0, "lognormal", cv=0.15, mtbf_sec=4500.0, mttr_sec=240.0),
        StationConfig("S4 Finishing", 36.0, "lognormal", cv=0.15, mtbf_sec=4000.0, mttr_sec=180.0),
        StationConfig("S5 Pack & QC", 32.0, "lognormal", cv=0.15),
    ]
    results: dict[int, AggregatedSimulationResult] = {}
    for buf in buffer_sizes:
        # Buffer index 1 sits directly upstream of Station 3 (the bottleneck)
        caps = [5, int(buf), 5, 5]
        results[int(buf)] = run_serial_line(
            stations=stations,
            buffer_capacities=caps,
            sim_hours=sim_hours,
            warmup_hours=warmup_hours,
            replications=replications,
            base_seed=base_seed,
        )
    return results


def main() -> None:
    scenarios = compare_bottleneck_buffers(buffer_sizes=(2, 5, 10), replications=10)
    print("=== Bottleneck Buffer Comparison (5-Station Serial Line) ===")
    best_buf = None
    best_th = -1.0
    for buf, agg in scenarios.items():
        ci = agg.throughput_ci
        wip = agg.avg_wip_ci
        print(
            f"Buffer before S3 = {buf:2d} | Throughput = {ci.mean:.2f} +/- {ci.half_width:.2f} u/h "
            f"(95% CI [{ci.lower:.2f}, {ci.upper:.2f}]) | Avg WIP = {wip.mean:.2f} u"
        )
        if ci.mean > best_th:
            best_th = ci.mean
            best_buf = buf
    print(f"Highest throughput scenario: Buffer = {best_buf} ({best_th:.2f} units/hour)")


if __name__ == "__main__":
    main()
