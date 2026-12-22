"""SimPy discrete-event simulation of a 5-station serial production line with finite buffers."""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Literal, Mapping, Sequence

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
class BufferRunStats:
    index: int
    label: str
    capacity: int
    avg_occupancy: float
    max_occupancy: int
    full_pct: float
    empty_pct: float


@dataclass(frozen=True)
class ReplicationResult:
    seed: int | None
    throughput_per_hour: float
    avg_wip: float
    completed_units: int
    station_stats: tuple[StationRunStats, ...]
    max_wip: int = 0
    wip_growth_per_hour: float = 0.0
    wip_profile: tuple[dict[str, Any], ...] = ()
    buffer_stats: tuple[BufferRunStats, ...] = ()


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


def _ols_slope(xs: Sequence[float], ys: Sequence[float]) -> float:
    n = min(len(xs), len(ys))
    if n < 2:
        return 0.0
    mx = sum(xs[:n]) / n
    my = sum(ys[:n]) / n
    denom = sum((xs[i] - mx) ** 2 for i in range(n))
    if denom <= 1e-12:
        return 0.0
    return sum((xs[i] - mx) * (ys[i] - my) for i in range(n)) / denom


def run_serial_line_once(
    stations: Sequence[StationConfig],
    buffer_capacities: Sequence[int],
    sim_hours: float = 10.0,
    warmup_hours: float = 1.0,
    seed: int | None = None,
    sample_interval_sec: float = 300.0,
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
    max_wip = 0
    wip_area = 0.0
    last_wip_t = 0.0
    wip_profile: list[dict[str, Any]] = []

    n_bufs = len(buffers)
    buf_occ = [0] * n_bufs
    buf_area = [0.0] * n_bufs
    buf_max = [0] * n_bufs
    buf_full_time = [0.0] * n_bufs
    buf_empty_time = [0.0] * n_bufs
    buf_last_t = [0.0] * n_bufs

    def record_buf_change(b_idx: int, new_occ: int) -> None:
        now = env.now
        dt = _overlap_after_warmup(buf_last_t[b_idx], now, warmup_sec)
        occ = buf_occ[b_idx]
        cap = int(buffer_capacities[b_idx])
        buf_area[b_idx] += occ * dt
        if occ >= cap:
            buf_full_time[b_idx] += dt
        if occ <= 0:
            buf_empty_time[b_idx] += dt
        buf_last_t[b_idx] = now
        buf_occ[b_idx] = new_occ
        if now >= warmup_sec and new_occ > buf_max[b_idx]:
            buf_max[b_idx] = new_occ

    def record_wip_change(delta: int) -> None:
        nonlocal current_wip, max_wip, wip_area, last_wip_t
        now = env.now
        dt = _overlap_after_warmup(last_wip_t, now, warmup_sec)
        wip_area += current_wip * dt
        last_wip_t = now
        current_wip += delta
        if now >= warmup_sec and current_wip > max_wip:
            max_wip = current_wip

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
                record_buf_change(idx - 1, len(buffers[idx - 1].items))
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
                record_buf_change(idx, len(buffers[idx].items))
                block_time[idx] += _overlap_after_warmup(t_blk, env.now, warmup_sec)
                active_state[idx] = None
            else:
                record_wip_change(-1)
                if env.now >= warmup_sec:
                    completed_units += 1

    def wip_sampler():
        if sample_interval_sec <= 0:
            return
        while True:
            if env.now >= warmup_sec:
                wip_profile.append(
                    {
                        "time_min": env.now / 60.0,
                        "total_wip": current_wip,
                        "buffer_levels": [len(b.items) for b in buffers],
                    }
                )
            yield env.timeout(sample_interval_sec)

    for i, st_cfg in enumerate(stations):
        env.process(station_process(i, st_cfg))
    if sample_interval_sec > 0:
        env.process(wip_sampler())

    env.run(until=total_sec)

    # Finalize WIP area, buffer areas, and any open station state up to total_sec
    wip_area += current_wip * _overlap_after_warmup(last_wip_t, total_sec, warmup_sec)
    if current_wip > max_wip:
        max_wip = current_wip
    for b_idx in range(n_bufs):
        dt = _overlap_after_warmup(buf_last_t[b_idx], total_sec, warmup_sec)
        occ = buf_occ[b_idx]
        cap = int(buffer_capacities[b_idx])
        buf_area[b_idx] += occ * dt
        if occ >= cap:
            buf_full_time[b_idx] += dt
        if occ <= 0:
            buf_empty_time[b_idx] += dt
        if occ > buf_max[b_idx]:
            buf_max[b_idx] = occ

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

    wip_growth_per_hour = 0.0
    if len(wip_profile) >= 2:
        t_hours = [pt["time_min"] / 60.0 for pt in wip_profile]
        wips = [float(pt["total_wip"]) for pt in wip_profile]
        wip_growth_per_hour = _ols_slope(t_hours, wips)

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
    buffer_stats = tuple(
        BufferRunStats(
            index=b_idx,
            label=f"B{b_idx + 1} ({stations[b_idx].name} -> {stations[b_idx + 1].name})",
            capacity=int(buffer_capacities[b_idx]),
            avg_occupancy=buf_area[b_idx] / obs_sec,
            max_occupancy=buf_max[b_idx],
            full_pct=(buf_full_time[b_idx] / obs_sec) * 100.0,
            empty_pct=(buf_empty_time[b_idx] / obs_sec) * 100.0,
        )
        for b_idx in range(n_bufs)
    )

    return ReplicationResult(
        seed=seed,
        throughput_per_hour=throughput_per_hour,
        avg_wip=avg_wip,
        completed_units=completed_units,
        station_stats=station_stats,
        max_wip=max_wip,
        wip_growth_per_hour=wip_growth_per_hour,
        wip_profile=tuple(wip_profile),
        buffer_stats=buffer_stats,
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


# ---------------------------------------------------------------------------
# Dynamic Bottleneck Detection & Alternate-Route Workload Rerouting (R6)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class StationEffectiveMetrics:
    name: str
    nominal_cycle_sec: float
    effective_cycle_sec: float
    effective_util_pct: float
    wip_pressure_pct: float


@dataclass(frozen=True)
class DynamicBottleneckAlert:
    id: str
    severity: Literal["CRITICAL", "HIGH", "MODERATE"]
    trigger_type: str
    station: str
    message: str
    lead_time_to_breach_shifts: float | None
    recommended_action: str


@dataclass(frozen=True)
class DynamicBottleneckAnalysis:
    valid: bool
    error: str | None = None
    nominal_bottleneck: StationEffectiveMetrics | None = None
    effective_bottleneck: StationEffectiveMetrics | None = None
    is_shifting: bool = False
    alerts: tuple[DynamicBottleneckAlert, ...] = ()
    station_effective: tuple[StationEffectiveMetrics, ...] = ()
    lead_time_to_breach_shifts: float | None = None


def analyze_dynamic_bottlenecks(
    stations: Sequence[Mapping[str, Any]],
    demand: int | float,
    available_time_sec: float,
    snapshots: Sequence[Mapping[str, Any]] | None = None,
    sim_result: AggregatedSimulationResult | ReplicationResult | Mapping[str, Any] | None = None,
) -> DynamicBottleneckAnalysis:
    """Detect shifting bottlenecks, buffer saturation, availability drift, and WIP surges."""
    if not stations:
        return DynamicBottleneckAnalysis(valid=False, error="stations must not be empty")
    if demand <= 0 or available_time_sec <= 0:
        return DynamicBottleneckAnalysis(valid=False, error="demand and available_time_sec must be positive")

    takt_sec = float(available_time_sec) / float(demand)
    station_rows: list[StationEffectiveMetrics] = []
    total_buffer_cap = 0.0

    for idx, st in enumerate(stations):
        name = str(st.get("name", f"Station {idx + 1}")).strip()
        cycle_sec = float(st.get("cycle_sec", st.get("cycleSec", 0.0)))
        if cycle_sec <= 0.0:
            return DynamicBottleneckAnalysis(valid=False, error=f"station '{name}' cycle_sec must be positive")

        mtbf = st.get("mtbf_sec", st.get("mtbfSec"))
        mttr = st.get("mttr_sec", st.get("mttrSec"))
        brk_min = max(0.0, float(st.get("breakdown_min", st.get("breakdownMin", 0.0)) or 0.0))
        chg_min = max(0.0, float(st.get("changeover_min", st.get("changeoverMin", 0.0)) or 0.0))
        wip_up = max(0.0, float(st.get("wip_upstream", st.get("wipUpstream", 0.0)) or 0.0))
        buf_cap = max(0.0, float(st.get("buffer_cap", st.get("bufferCap", 0.0)) or 0.0))
        total_buffer_cap += buf_cap

        if mtbf is not None and mttr is not None and float(mtbf) > 0.0 and float(mttr) > 0.0:
            avail_factor = float(mtbf) / (float(mtbf) + float(mttr))
        elif (brk_min > 0.0 or chg_min > 0.0) and available_time_sec > 0.0:
            avail_factor = max(0.1, 1.0 - ((brk_min + chg_min) * 60.0) / float(available_time_sec))
        else:
            avail_factor = 1.0

        eff_cycle = cycle_sec / avail_factor
        eff_util = (eff_cycle / takt_sec) * 100.0 if takt_sec > 0.0 else 0.0
        wip_pressure = (wip_up / buf_cap) * 100.0 if buf_cap > 0.0 else 0.0

        station_rows.append(
            StationEffectiveMetrics(
                name=name,
                nominal_cycle_sec=cycle_sec,
                effective_cycle_sec=eff_cycle,
                effective_util_pct=eff_util,
                wip_pressure_pct=wip_pressure,
            )
        )

    nominal_bn = max(station_rows, key=lambda s: s.nominal_cycle_sec)
    effective_bn = max(station_rows, key=lambda s: s.effective_cycle_sec)

    # Extract optional snapshot trends for lead-time-to-breach and AVAILABILITY_DRIFT
    snap_list = list(snapshots or ())
    lead_time_to_breach: float | None = None
    if effective_bn.effective_util_pct >= 100.0:
        lead_time_to_breach = 0.0
    elif len(snap_list) >= 2:
        bn_utils = [
            float(s.get("bottleneck_util_pct", s.get("bottleneckUtilPct", 0.0)))
            for s in snap_list
        ]
        slope_per_shift = _ols_slope(list(range(len(bn_utils))), bn_utils)
        if slope_per_shift > 1e-6:
            lead_time_to_breach = (100.0 - effective_bn.effective_util_pct) / slope_per_shift

    # Extract optional simulation metrics
    sim_station_utils: list[tuple[str, float, float]] = []
    sim_avg_wip = 0.0
    sim_wip_growth = 0.0
    if sim_result is not None:
        if isinstance(sim_result, ReplicationResult):
            sim_avg_wip = sim_result.avg_wip
            sim_wip_growth = sim_result.wip_growth_per_hour
            sim_station_utils = [
                (s.name, s.utilization_pct, s.blocking_pct) for s in sim_result.station_stats
            ]
        elif isinstance(sim_result, AggregatedSimulationResult):
            sim_avg_wip = sim_result.avg_wip_ci.mean
            if sim_result.replications:
                rep_growths = [r.wip_growth_per_hour for r in sim_result.replications]
                sim_wip_growth = sum(rep_growths) / len(rep_growths)
                first_rep = sim_result.replications[0]
                sim_station_utils = [
                    (
                        first_rep.station_stats[i].name,
                        sim_result.station_utilization_mean_pct[i],
                        sim_result.station_blocking_mean_pct[i],
                    )
                    for i in range(len(first_rep.station_stats))
                ]
        elif isinstance(sim_result, Mapping):
            sim_avg_wip = float(sim_result.get("avg_wip", sim_result.get("avgWip", 0.0)) or 0.0)
            sim_wip_growth = float(sim_result.get("wip_growth_per_hour", sim_result.get("wipGrowthPerHour", 0.0)) or 0.0)
            raw_stats = sim_result.get("station_stats", sim_result.get("stationStats", ()))
            for s in raw_stats:
                sim_station_utils.append(
                    (
                        str(s.get("name", "")),
                        float(s.get("utilization_pct", s.get("utilizationPct", 0.0)) or 0.0),
                        float(s.get("blocking_pct", s.get("blockingPct", 0.0)) or 0.0),
                    )
                )

    alerts: list[DynamicBottleneckAlert] = []
    alert_seq = 0

    def next_alert_id() -> str:
        nonlocal alert_seq
        alert_seq += 1
        return f"ALT-{alert_seq}"

    # 1. SHIFTING_BOTTLENECK
    sim_top_station = max(sim_station_utils, key=lambda x: x[1])[0] if sim_station_utils else None
    sim_shifted = sim_top_station is not None and sim_top_station != nominal_bn.name
    eff_shifted = effective_bn.name != nominal_bn.name
    if eff_shifted or sim_shifted:
        shifted_target = effective_bn.name if eff_shifted else str(sim_top_station)
        sev: Literal["CRITICAL", "HIGH", "MODERATE"] = (
            "CRITICAL" if effective_bn.effective_util_pct >= 100.0 else "HIGH"
        )
        alerts.append(
            DynamicBottleneckAlert(
                id=next_alert_id(),
                severity=sev,
                trigger_type="SHIFTING_BOTTLENECK",
                station=shifted_target,
                message=(
                    f"Constraint shifted from nominal '{nominal_bn.name}' "
                    f"({nominal_bn.nominal_cycle_sec:.1f}s) to '{shifted_target}' "
                    f"(effective {effective_bn.effective_cycle_sec:.1f}s)."
                ),
                lead_time_to_breach_shifts=lead_time_to_breach,
                recommended_action=f"Offload work or prioritize maintenance/SMED at '{shifted_target}'.",
            )
        )

    # 2. BUFFER_SATURATION
    saturated_stations = [s for s in station_rows if s.wip_pressure_pct >= 85.0]
    sim_blocked = [row for row in sim_station_utils if row[2] >= 15.0]
    if saturated_stations or sim_blocked:
        if saturated_stations:
            worst_sat = max(saturated_stations, key=lambda s: s.wip_pressure_pct)
            sat_station = worst_sat.name
            sat_pressure = worst_sat.wip_pressure_pct
        else:
            sat_station = sim_blocked[0][0]
            sat_pressure = 0.0
        max_blk = max((row[2] for row in sim_blocked), default=0.0)
        sev_buf: Literal["CRITICAL", "HIGH", "MODERATE"] = (
            "CRITICAL" if (sat_pressure >= 95.0 or max_blk >= 25.0) else "HIGH"
        )
        alerts.append(
            DynamicBottleneckAlert(
                id=next_alert_id(),
                severity=sev_buf,
                trigger_type="BUFFER_SATURATION",
                station=sat_station,
                message=(
                    f"Upstream buffer saturation at '{sat_station}' "
                    f"(WIP pressure {sat_pressure:.1f}%, sim blocking {max_blk:.1f}%)."
                ),
                lead_time_to_breach_shifts=lead_time_to_breach,
                recommended_action=f"Enforce Kanban cap and expedite downstream pull from '{sat_station}'.",
            )
        )

    # 3. AVAILABILITY_DRIFT
    if len(snap_list) >= 3:
        oees = [float(s.get("oee_pct", s.get("oeePct", 0.0))) for s in snap_list]
        bn_utils = [float(s.get("bottleneck_util_pct", s.get("bottleneckUtilPct", 0.0))) for s in snap_list]
        oee_mono_drop = all(oees[i] < oees[i - 1] for i in range(1, len(oees)))
        bn_rising = bn_utils[-1] > 85.0 and all(bn_utils[i] > bn_utils[i - 1] for i in range(1, len(bn_utils)))
        if oee_mono_drop or bn_rising:
            sev_drift: Literal["CRITICAL", "HIGH", "MODERATE"] = (
                "HIGH" if effective_bn.effective_util_pct > 90.0 else "MODERATE"
            )
            alerts.append(
                DynamicBottleneckAlert(
                    id=next_alert_id(),
                    severity=sev_drift,
                    trigger_type="AVAILABILITY_DRIFT",
                    station=effective_bn.name,
                    message=(
                        f"Multi-shift drift detected on '{effective_bn.name}' "
                        f"(OEE drop={oee_mono_drop}, Util={bn_utils[-1]:.1f}%)."
                    ),
                    lead_time_to_breach_shifts=lead_time_to_breach,
                    recommended_action=f"Schedule preventive maintenance and root-cause CAPA on '{effective_bn.name}'.",
                )
            )

    # 4. WIP_SURGE
    wip_excess = total_buffer_cap > 0.0 and sim_avg_wip > 1.5 * total_buffer_cap
    if sim_wip_growth > 0.5 or wip_excess:
        sev_wip: Literal["CRITICAL", "HIGH", "MODERATE"] = "HIGH" if sim_wip_growth > 2.0 else "MODERATE"
        alerts.append(
            DynamicBottleneckAlert(
                id=next_alert_id(),
                severity=sev_wip,
                trigger_type="WIP_SURGE",
                station=effective_bn.name,
                message=(
                    f"WIP accumulation surge detected (growth {sim_wip_growth:.2f} u/h, "
                    f"avg WIP {sim_avg_wip:.1f} u)."
                ),
                lead_time_to_breach_shifts=lead_time_to_breach,
                recommended_action="Throttle line release rate (CONWIP) to match bottleneck pace.",
            )
        )

    is_shifting = eff_shifted or sim_shifted
    return DynamicBottleneckAnalysis(
        valid=True,
        error=None,
        nominal_bottleneck=nominal_bn,
        effective_bottleneck=effective_bn,
        is_shifting=is_shifting,
        alerts=tuple(alerts),
        station_effective=tuple(station_rows),
        lead_time_to_breach_shifts=lead_time_to_breach,
    )


@dataclass(frozen=True)
class StationBeforeAfterUtil:
    name: str
    before_cycle_sec: float
    after_cycle_sec: float
    before_util_pct: float
    after_util_pct: float


@dataclass(frozen=True)
class ReroutingPlanResult:
    valid: bool
    error: str | None = None
    takt_sec: float = 0.0
    old_bottleneck_station: str = ""
    new_bottleneck_station: str = ""
    old_shift_capacity: int = 0
    new_shift_capacity: int = 0
    old_capacity_gap: int = 0
    new_capacity_gap: int = 0
    capacity_recovered: int = 0
    util_balance_before_after: tuple[StationBeforeAfterUtil, ...] = ()


def compute_rerouting_plan(
    stations: Sequence[Mapping[str, Any]],
    alternate_routes: Sequence[Mapping[str, Any]],
    demand: int | float,
    available_time_sec: float,
) -> ReroutingPlanResult:
    """Evaluate workload offloading across alternate routes and compute recovered shift capacity."""
    if not stations:
        return ReroutingPlanResult(valid=False, error="stations must not be empty")
    if demand <= 0 or available_time_sec <= 0:
        return ReroutingPlanResult(valid=False, error="demand and available_time_sec must be positive")

    names: list[str] = []
    before_cycles: list[float] = []
    name_to_idx: dict[str, int] = {}

    for idx, st in enumerate(stations):
        name = str(st.get("name", f"Station {idx + 1}")).strip()
        ct = float(st.get("cycle_sec", st.get("cycleSec", 0.0)))
        if ct <= 0.0:
            return ReroutingPlanResult(valid=False, error=f"station '{name}' cycle_sec must be positive")
        names.append(name)
        before_cycles.append(ct)
        name_to_idx[name] = idx

    after_cycles = list(before_cycles)
    for route in alternate_routes or ():
        from_st = str(route.get("from_station", route.get("fromStation", ""))).strip()
        to_st = str(route.get("to_station", route.get("toStation", ""))).strip()
        if from_st not in name_to_idx or to_st not in name_to_idx:
            return ReroutingPlanResult(valid=False, error=f"unknown station in route '{from_st}' -> '{to_st}'")
        if from_st == to_st:
            return ReroutingPlanResult(valid=False, error=f"from_station and to_station cannot be identical ('{from_st}')")

        offload_pct = max(0.0, min(100.0, float(route.get("offload_pct", route.get("offloadPct", 0.0)) or 0.0)))
        penalty_sec = max(0.0, float(route.get("transfer_penalty_sec", route.get("transferPenaltySec", 0.0)) or 0.0))

        f_idx = name_to_idx[from_st]
        t_idx = name_to_idx[to_st]
        transferred_sec = after_cycles[f_idx] * (offload_pct / 100.0)
        after_cycles[f_idx] = after_cycles[f_idx] - transferred_sec
        after_cycles[t_idx] = after_cycles[t_idx] + transferred_sec + penalty_sec

    takt_sec = float(available_time_sec) / float(demand)
    old_max = max(before_cycles)
    new_max = max(after_cycles)
    old_bn_idx = before_cycles.index(old_max)
    new_bn_idx = after_cycles.index(new_max)

    old_cap = math.floor(float(available_time_sec) / old_max)
    new_cap = math.floor(float(available_time_sec) / new_max)
    dem_int = int(round(float(demand)))

    balance = tuple(
        StationBeforeAfterUtil(
            name=names[i],
            before_cycle_sec=before_cycles[i],
            after_cycle_sec=after_cycles[i],
            before_util_pct=(before_cycles[i] / takt_sec) * 100.0,
            after_util_pct=(after_cycles[i] / takt_sec) * 100.0,
        )
        for i in range(len(names))
    )

    return ReroutingPlanResult(
        valid=True,
        error=None,
        takt_sec=takt_sec,
        old_bottleneck_station=names[old_bn_idx],
        new_bottleneck_station=names[new_bn_idx],
        old_shift_capacity=old_cap,
        new_shift_capacity=new_cap,
        old_capacity_gap=dem_int - old_cap,
        new_capacity_gap=dem_int - new_cap,
        capacity_recovered=new_cap - old_cap,
        util_balance_before_after=balance,
    )


if __name__ == "__main__":
    main()
