"""Pure, typed Industrial Engineering core formulas matching the Line Diagnostic PWA benchmarks."""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Mapping, Sequence


# ---------------------------------------------------------------------------
# 1. Overall Equipment Effectiveness (OEE)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class OEEResult:
    planned_time_min: float
    run_time_min: float
    net_run_time_min: float
    fully_productive_time_min: float
    good_units: int
    availability: float
    performance: float
    quality: float
    oee: float


def compute_oee(
    shift_min: float,
    planned_stop_min: float,
    breakdown_min: float,
    changeover_min: float,
    ideal_cycle_min: float,
    total_units: int,
    defects: int,
) -> OEEResult:
    """Compute Availability, Performance, Quality, and Overall OEE."""
    if shift_min <= 0:
        raise ValueError("shift_min must be positive")
    if planned_stop_min < 0 or breakdown_min < 0 or changeover_min < 0:
        raise ValueError("stoppage durations must be non-negative")
    if ideal_cycle_min <= 0:
        raise ValueError("ideal_cycle_min must be positive")
    if total_units < 0 or defects < 0 or defects > total_units:
        raise ValueError("defects must satisfy 0 <= defects <= total_units")

    planned_time = max(0.0, shift_min - planned_stop_min)
    downtime = breakdown_min + changeover_min
    run_time = max(0.0, planned_time - downtime)
    net_run_time = ideal_cycle_min * total_units
    good_units = total_units - defects
    fully_prod_time = ideal_cycle_min * good_units

    availability = (run_time / planned_time) if planned_time > 0 else 0.0
    performance = (net_run_time / run_time) if run_time > 0 else 0.0
    quality = (good_units / total_units) if total_units > 0 else 0.0
    oee = availability * performance * quality

    return OEEResult(
        planned_time_min=planned_time,
        run_time_min=run_time,
        net_run_time_min=net_run_time,
        fully_productive_time_min=fully_prod_time,
        good_units=good_units,
        availability=availability,
        performance=performance,
        quality=quality,
        oee=oee,
    )


# ---------------------------------------------------------------------------
# 2. Takt Time & Bottleneck Analysis
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class StationMetrics:
    station_number: int
    name: str
    cycle_time_sec: float
    utilization_pct: float
    capacity_units: int
    is_bottleneck: bool


@dataclass(frozen=True)
class BottleneckResult:
    available_time_sec: float
    demand_units: int
    takt_time_sec: float
    bottleneck: StationMetrics
    shift_capacity_units: int
    capacity_gap_units: int
    stations: tuple[StationMetrics, ...]


def compute_bottleneck(
    available_time_sec: float,
    demand_units: int,
    cycle_times_sec: Sequence[float],
    station_names: Sequence[str] | None = None,
) -> BottleneckResult:
    """Compute takt time, station utilizations, bottleneck station, shift capacity, and gap."""
    if available_time_sec <= 0:
        raise ValueError("available_time_sec must be positive")
    if demand_units <= 0:
        raise ValueError("demand_units must be positive")
    if not cycle_times_sec:
        raise ValueError("cycle_times_sec must not be empty")
    if any(ct <= 0 for ct in cycle_times_sec):
        raise ValueError("all station cycle times must be positive")

    names = (
        list(station_names)
        if station_names is not None
        else [f"Station {i + 1}" for i in range(len(cycle_times_sec))]
    )
    if len(names) != len(cycle_times_sec):
        raise ValueError("station_names length must match cycle_times_sec length")

    takt_sec = available_time_sec / demand_units
    max_ct = max(cycle_times_sec)
    bn_index = next(i for i, ct in enumerate(cycle_times_sec) if ct == max_ct)

    station_rows: list[StationMetrics] = []
    for idx, (name, ct) in enumerate(zip(names, cycle_times_sec)):
        util_pct = (ct / takt_sec) * 100.0
        cap = math.floor(available_time_sec / ct)
        station_rows.append(
            StationMetrics(
                station_number=idx + 1,
                name=name,
                cycle_time_sec=float(ct),
                utilization_pct=util_pct,
                capacity_units=cap,
                is_bottleneck=(idx == bn_index),
            )
        )

    bottleneck = station_rows[bn_index]
    shift_capacity = bottleneck.capacity_units
    capacity_gap = demand_units - shift_capacity

    return BottleneckResult(
        available_time_sec=float(available_time_sec),
        demand_units=int(demand_units),
        takt_time_sec=takt_sec,
        bottleneck=bottleneck,
        shift_capacity_units=shift_capacity,
        capacity_gap_units=capacity_gap,
        stations=tuple(station_rows),
    )


# ---------------------------------------------------------------------------
# 3. Ranked Positional Weight (RPW) Line Balancing (Helgeson-Birnie)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class TaskSpec:
    id: str
    time_sec: float
    predecessors: tuple[str, ...] = field(default_factory=tuple)
    name: str = ""
    category: str = "VA"


@dataclass(frozen=True)
class WorkstationAssignment:
    index: int
    task_ids: tuple[str, ...]
    load_sec: float
    idle_sec: float
    over_takt: bool


@dataclass(frozen=True)
class RPWResult:
    takt_sec: float
    total_work_sec: float
    min_stations: int
    actual_stations: int
    positional_weights: dict[str, float]
    stations: tuple[WorkstationAssignment, ...]
    line_efficiency: float
    balance_delay: float
    smoothness_index: float
    over_takt_tasks: tuple[str, ...]


def compute_rpw(tasks: Sequence[TaskSpec], takt_sec: float) -> RPWResult:
    """Compute Helgeson-Birnie Ranked Positional Weight line balancing."""
    if takt_sec <= 0:
        raise ValueError("takt_sec must be positive")
    if not tasks:
        raise ValueError("tasks must not be empty")

    task_map: dict[str, TaskSpec] = {}
    for task in tasks:
        if task.id in task_map:
            raise ValueError(f"duplicate task id: {task.id}")
        if task.time_sec <= 0:
            raise ValueError(f"task {task.id} time_sec must be positive")
        task_map[task.id] = task

    # Build successor adjacency list and validate predecessors
    successors: dict[str, list[str]] = {t.id: [] for t in tasks}
    for task in tasks:
        for pred in task.predecessors:
            if pred not in task_map:
                raise ValueError(f"unknown predecessor '{pred}' for task '{task.id}'")
            successors[pred].append(task.id)

    # Compute transitive descendants with cycle detection
    descendants_cache: dict[str, set[str]] = {}

    def get_descendants(tid: str, visiting: set[str]) -> set[str]:
        if tid in descendants_cache:
            return descendants_cache[tid]
        if tid in visiting:
            raise ValueError(f"precedence cycle detected involving task '{tid}'")
        visiting.add(tid)
        desc: set[str] = set()
        for succ in successors[tid]:
            desc.add(succ)
            desc.update(get_descendants(succ, visiting))
        visiting.remove(tid)
        descendants_cache[tid] = desc
        return desc

    rpw: dict[str, float] = {}
    for task in tasks:
        desc = get_descendants(task.id, set())
        rpw[task.id] = task.time_sec + sum(task_map[d].time_sec for d in desc)

    # Sort descending by RPW, then descending by task time, then original order
    order_index = {t.id: idx for idx, t in enumerate(tasks)}
    sorted_ids = sorted(
        (t.id for t in tasks),
        key=lambda tid: (-rpw[tid], -task_map[tid].time_sec, order_index[tid]),
    )

    assigned: set[str] = set()
    stations: list[WorkstationAssignment] = []
    over_takt_tasks = tuple(t.id for t in tasks if t.time_sec > takt_sec)

    while len(assigned) < len(tasks):
        station_tasks: list[str] = []
        remaining_time = takt_sec

        progressed = True
        while progressed:
            progressed = False
            for tid in sorted_ids:
                if tid in assigned:
                    continue
                task = task_map[tid]
                if not all(p in assigned for p in task.predecessors):
                    continue
                if task.time_sec <= remaining_time + 1e-9:
                    station_tasks.append(tid)
                    assigned.add(tid)
                    remaining_time -= task.time_sec
                    progressed = True
                    break

        # Handle single task exceeding takt time: assign to its own dedicated station
        if not station_tasks:
            for tid in sorted_ids:
                if tid in assigned:
                    continue
                task = task_map[tid]
                if all(p in assigned for p in task.predecessors):
                    station_tasks.append(tid)
                    assigned.add(tid)
                    break

        load = sum(task_map[tid].time_sec for tid in station_tasks)
        stations.append(
            WorkstationAssignment(
                index=len(stations) + 1,
                task_ids=tuple(station_tasks),
                load_sec=load,
                idle_sec=max(0.0, takt_sec - load),
                over_takt=load > takt_sec + 1e-9,
            )
        )

    total_work = sum(t.time_sec for t in tasks)
    n_min = math.ceil(total_work / takt_sec)
    n_actual = len(stations)
    max_station_load = max(s.load_sec for s in stations)
    cycle_denom = max(takt_sec, max_station_load)
    efficiency = total_work / (n_actual * cycle_denom)
    balance_delay = 1.0 - efficiency
    smoothness_index = math.sqrt(sum((max_station_load - s.load_sec) ** 2 for s in stations))

    return RPWResult(
        takt_sec=float(takt_sec),
        total_work_sec=total_work,
        min_stations=n_min,
        actual_stations=n_actual,
        positional_weights=rpw,
        stations=tuple(stations),
        line_efficiency=efficiency,
        balance_delay=balance_delay,
        smoothness_index=smoothness_index,
        over_takt_tasks=over_takt_tasks,
    )


# ---------------------------------------------------------------------------
# 4. Theory of Constraints (TOC) Product Mix
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class ProductSpec:
    name: str
    price: float
    material_cost: float
    bottleneck_min: float
    demand_cap: float

    @property
    def unit_throughput(self) -> float:
        return self.price - self.material_cost

    @property
    def throughput_per_bn_min(self) -> float:
        return self.unit_throughput / self.bottleneck_min


@dataclass(frozen=True)
class ProductAllocation:
    name: str
    units: float
    bottleneck_min_used: float
    throughput_dollars: float


@dataclass(frozen=True)
class MixPlan:
    allocations: tuple[ProductAllocation, ...]
    total_throughput: float
    net_profit: float
    bottleneck_min_used: float


@dataclass(frozen=True)
class TOCResult:
    bottleneck_cap_min: float
    operating_expense: float
    toc_plan: MixPlan
    unit_margin_plan: MixPlan
    margin_trap_dollars: float


def _allocate_in_order(
    products: Sequence[ProductSpec],
    bottleneck_cap_min: float,
    operating_expense: float,
) -> MixPlan:
    remaining = bottleneck_cap_min
    allocs: list[ProductAllocation] = []
    total_t = 0.0
    used_min = 0.0

    for prod in products:
        if remaining <= 0 or prod.unit_throughput <= 0:
            qty = 0.0
        else:
            max_by_cap = remaining / prod.bottleneck_min
            qty = min(prod.demand_cap, max_by_cap)
        mins = qty * prod.bottleneck_min
        t_val = qty * prod.unit_throughput
        remaining = max(0.0, remaining - mins)
        used_min += mins
        total_t += t_val
        allocs.append(
            ProductAllocation(
                name=prod.name,
                units=qty,
                bottleneck_min_used=mins,
                throughput_dollars=t_val,
            )
        )

    return MixPlan(
        allocations=tuple(allocs),
        total_throughput=total_t,
        net_profit=total_t - operating_expense,
        bottleneck_min_used=used_min,
    )


def compute_toc_mix(
    products: Sequence[ProductSpec],
    bottleneck_cap_min: float,
    operating_expense: float = 0.0,
) -> TOCResult:
    """Compare TOC optimal mix (ranked by T / bottleneck min) vs. unit-margin mix."""
    if bottleneck_cap_min <= 0:
        raise ValueError("bottleneck_cap_min must be positive")
    if not products:
        raise ValueError("products must not be empty")
    for p in products:
        if p.bottleneck_min <= 0:
            raise ValueError(f"product '{p.name}' bottleneck_min must be positive")
        if p.demand_cap < 0:
            raise ValueError(f"product '{p.name}' demand_cap must be non-negative")

    toc_order = sorted(
        products,
        key=lambda p: (-p.throughput_per_bn_min, -p.unit_throughput),
    )
    margin_order = sorted(
        products,
        key=lambda p: (-p.unit_throughput, -p.throughput_per_bn_min),
    )

    toc_plan = _allocate_in_order(toc_order, bottleneck_cap_min, operating_expense)
    margin_plan = _allocate_in_order(margin_order, bottleneck_cap_min, operating_expense)

    return TOCResult(
        bottleneck_cap_min=float(bottleneck_cap_min),
        operating_expense=float(operating_expense),
        toc_plan=toc_plan,
        unit_margin_plan=margin_plan,
        margin_trap_dollars=toc_plan.total_throughput - margin_plan.total_throughput,
    )


# ---------------------------------------------------------------------------
# 5. Kanban Container Sizing
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class KanbanResult:
    demand_per_hour: float
    lead_time_hours: float
    bin_size: float
    safety_factor: float
    raw_cards: float
    cards: int
    max_wip_units: float


def compute_kanban(
    lead_time_hours: float,
    bin_size: float,
    safety_factor: float = 0.0,
    *,
    demand_per_hour: float | None = None,
    shift_demand: float | None = None,
    shift_hours: float | None = None,
) -> KanbanResult:
    """Compute required Kanban cards: N = ceil(D * L * (1 + a) / C)."""
    if demand_per_hour is None:
        if shift_demand is None or shift_hours is None or shift_hours <= 0:
            raise ValueError("provide either demand_per_hour or (shift_demand, shift_hours > 0)")
        demand_per_hour = shift_demand / shift_hours
    if demand_per_hour < 0:
        raise ValueError("demand_per_hour must be non-negative")
    if lead_time_hours < 0:
        raise ValueError("lead_time_hours must be non-negative")
    if bin_size <= 0:
        raise ValueError("bin_size must be positive")
    if safety_factor < 0:
        raise ValueError("safety_factor must be non-negative")

    raw_cards = (demand_per_hour * lead_time_hours * (1.0 + safety_factor)) / bin_size
    cards = max(1, math.ceil(raw_cards - 1e-12)) if raw_cards > 0 else 0

    return KanbanResult(
        demand_per_hour=float(demand_per_hour),
        lead_time_hours=float(lead_time_hours),
        bin_size=float(bin_size),
        safety_factor=float(safety_factor),
        raw_cards=raw_cards,
        cards=cards,
        max_wip_units=cards * bin_size,
    )


# ---------------------------------------------------------------------------
# 6. Little's Law
# ---------------------------------------------------------------------------

def compute_littles_law(
    *,
    wip: float | None = None,
    throughput: float | None = None,
    lead_time: float | None = None,
) -> dict[str, float | str]:
    """Solve Little's Law (WIP = Throughput * Lead Time) given any two positive values."""
    provided = sum(v is not None for v in (wip, throughput, lead_time))
    if provided != 2:
        raise ValueError("provide exactly two of wip, throughput, lead_time")

    if lead_time is None:
        assert wip is not None and throughput is not None
        if throughput <= 0 or wip < 0:
            raise ValueError("throughput must be > 0 and wip >= 0")
        return {"wip": float(wip), "throughput": float(throughput), "lead_time": wip / throughput, "solved_for": "lead_time"}

    if wip is None:
        assert throughput is not None and lead_time is not None
        if throughput < 0 or lead_time < 0:
            raise ValueError("throughput and lead_time must be >= 0")
        return {"wip": throughput * lead_time, "throughput": float(throughput), "lead_time": float(lead_time), "solved_for": "wip"}

    assert wip is not None and lead_time is not None
    if lead_time <= 0 or wip < 0:
        raise ValueError("lead_time must be > 0 and wip >= 0")
    return {"wip": float(wip), "throughput": wip / lead_time, "lead_time": float(lead_time), "solved_for": "throughput"}


# ---------------------------------------------------------------------------
# 7. Gemba Stopwatch & Element-Lap Statistics / Exports (R1)
# ---------------------------------------------------------------------------

def _round_half_up(val: float) -> int:
    return int(math.floor(val + 0.5))


@dataclass(frozen=True)
class LapRecord:
    id: str
    index: int
    element_name: str
    station_name: str = ""
    duration_ms: float | None = None
    duration_sec: float | None = None
    category: str = "VA"
    smed_tag: str = "Internal"
    preds: tuple[str, ...] | str | None = None
    notes: str = ""


@dataclass(frozen=True)
class ElementSummaryItem:
    element_name: str
    count: int
    total_sec: float
    mean_sec: float
    min_sec: float
    max_sec: float
    category: str
    smed_tag: str


@dataclass(frozen=True)
class LapStatisticsResult:
    valid: bool
    lap_count: int
    total_sec: float
    total_min: float
    mean_sec: float
    min_sec: float
    max_sec: float
    std_sec: float
    cv: float
    va_sec: float
    nva_sec: float
    wait_sec: float
    va_pct: float
    nva_pct: float
    wait_pct: float
    internal_min: float
    external_min: float
    element_summary: tuple[ElementSummaryItem, ...]


@dataclass(frozen=True)
class LapBottleneckStation:
    name: str
    cycle_sec: float
    cycle_min: float
    sample_count: int


@dataclass(frozen=True)
class LapBottleneckExport:
    valid: bool
    stations: tuple[LapBottleneckStation, ...]
    total_cycle_sec: float


@dataclass(frozen=True)
class LapRPWExport:
    valid: bool
    tasks: tuple[TaskSpec, ...]


@dataclass(frozen=True)
class SMEDTaskSpec:
    name: str
    minutes: float
    tag: str


@dataclass(frozen=True)
class LapSMEDExport:
    valid: bool
    tasks: tuple[SMEDTaskSpec, ...]
    total_before_min: float
    internal_min: float
    external_min: float


def _normalize_lap(lap: LapRecord | Mapping[str, Any], idx: int) -> LapRecord:
    if isinstance(lap, LapRecord):
        raw_id = lap.id
        raw_index = lap.index
        raw_el = lap.element_name
        raw_st = lap.station_name
        raw_ms = lap.duration_ms
        raw_sec = lap.duration_sec
        raw_cat = lap.category
        raw_tag = lap.smed_tag
        raw_preds = lap.preds
        raw_notes = lap.notes
    else:
        raw_id = str(lap.get("id", f"L{idx + 1}"))
        raw_index = int(lap.get("index", idx + 1))
        raw_el = lap.get("element_name", lap.get("elementName", f"Element {idx + 1}"))
        raw_st = lap.get("station_name", lap.get("stationName", ""))
        raw_ms = lap.get("duration_ms", lap.get("durationMs"))
        raw_sec = lap.get("duration_sec", lap.get("durationSec"))
        raw_cat = lap.get("category", "VA")
        raw_tag = lap.get("smed_tag", lap.get("smedTag", "Internal"))
        raw_preds = lap.get("preds", lap.get("predecessors"))
        raw_notes = lap.get("notes", "")

    el_name = str(raw_el or "").strip() or f"Element {idx + 1}"
    st_name = str(raw_st or "").strip()

    if raw_ms is not None:
        sec = max(0.0, float(raw_ms) / 1000.0)
    elif raw_sec is not None:
        sec = max(0.0, float(raw_sec))
    else:
        sec = 0.0

    cat_upper = str(raw_cat or "VA").strip().upper()
    category = cat_upper if cat_upper in ("VA", "NVA", "WAIT") else "VA"

    tag_lower = str(raw_tag or "Internal").strip().lower()
    smed_tag = "External" if tag_lower == "external" else "Internal"

    return LapRecord(
        id=str(raw_id or f"L{idx + 1}").strip(),
        index=raw_index,
        element_name=el_name,
        station_name=st_name,
        duration_ms=sec * 1000.0,
        duration_sec=sec,
        category=category,
        smed_tag=smed_tag,
        preds=raw_preds,
        notes=str(raw_notes or ""),
    )


def compute_lap_statistics(laps: Sequence[LapRecord | Mapping[str, Any]]) -> LapStatisticsResult:
    """Compute Gemba stopwatch lap statistics, VA/NVA/WAIT split, and per-element summaries."""
    if not laps:
        return LapStatisticsResult(
            valid=False,
            lap_count=0,
            total_sec=0.0,
            total_min=0.0,
            mean_sec=0.0,
            min_sec=0.0,
            max_sec=0.0,
            std_sec=0.0,
            cv=0.0,
            va_sec=0.0,
            nva_sec=0.0,
            wait_sec=0.0,
            va_pct=0.0,
            nva_pct=0.0,
            wait_pct=0.0,
            internal_min=0.0,
            external_min=0.0,
            element_summary=(),
        )

    norm = [_normalize_lap(lap, idx) for idx, lap in enumerate(laps)]
    n = len(norm)
    secs = [lap.duration_sec if lap.duration_sec is not None else 0.0 for lap in norm]
    total_sec = sum(secs)
    total_min = total_sec / 60.0
    mean_sec = total_sec / n
    min_sec = min(secs)
    max_sec = max(secs)
    if n >= 2:
        var = sum((s - mean_sec) ** 2 for s in secs) / (n - 1)
        std_sec = math.sqrt(var)
    else:
        std_sec = 0.0
    cv = (std_sec / mean_sec) if mean_sec > 0.0 else 0.0

    va_sec = sum(s for lap, s in zip(norm, secs) if lap.category == "VA")
    nva_sec = sum(s for lap, s in zip(norm, secs) if lap.category == "NVA")
    wait_sec = sum(s for lap, s in zip(norm, secs) if lap.category == "WAIT")

    va_pct = (va_sec / total_sec) * 100.0 if total_sec > 0.0 else 0.0
    nva_pct = (nva_sec / total_sec) * 100.0 if total_sec > 0.0 else 0.0
    wait_pct = (wait_sec / total_sec) * 100.0 if total_sec > 0.0 else 0.0

    internal_min = sum((s / 60.0) for lap, s in zip(norm, secs) if lap.smed_tag == "Internal")
    external_min = sum((s / 60.0) for lap, s in zip(norm, secs) if lap.smed_tag == "External")

    groups: dict[str, list[LapRecord]] = {}
    for lap in norm:
        groups.setdefault(lap.element_name, []).append(lap)

    summaries: list[ElementSummaryItem] = []
    for el_name, grp in groups.items():
        g_secs = [g.duration_sec if g.duration_sec is not None else 0.0 for g in grp]
        g_total = sum(g_secs)
        summaries.append(
            ElementSummaryItem(
                element_name=el_name,
                count=len(grp),
                total_sec=g_total,
                mean_sec=g_total / len(grp),
                min_sec=min(g_secs),
                max_sec=max(g_secs),
                category=grp[0].category,
                smed_tag=grp[0].smed_tag,
            )
        )

    return LapStatisticsResult(
        valid=True,
        lap_count=n,
        total_sec=total_sec,
        total_min=total_min,
        mean_sec=mean_sec,
        min_sec=min_sec,
        max_sec=max_sec,
        std_sec=std_sec,
        cv=cv,
        va_sec=va_sec,
        nva_sec=nva_sec,
        wait_sec=wait_sec,
        va_pct=va_pct,
        nva_pct=nva_pct,
        wait_pct=wait_pct,
        internal_min=internal_min,
        external_min=external_min,
        element_summary=tuple(summaries),
    )


def export_laps_to_bottleneck(
    laps: Sequence[LapRecord | Mapping[str, Any]],
    mode: str = "by-station",
    station_name: str = "Timed Station",
    stat: str = "mean",
    round_sec: bool = True,
) -> LapBottleneckExport:
    """Aggregate stopwatch laps into station cycle times for bottleneck analysis."""
    if not laps:
        return LapBottleneckExport(valid=False, stations=(), total_cycle_sec=0.0)

    norm = [_normalize_lap(lap, idx) for idx, lap in enumerate(laps)]

    if mode == "sum-elements":
        el_groups: dict[str, list[float]] = {}
        for lap in norm:
            sec = lap.duration_sec if lap.duration_sec is not None else 0.0
            el_groups.setdefault(lap.element_name, []).append(sec)
        sum_sec = sum(sum(vals) / len(vals) for vals in el_groups.values())
        cycle_sec = float(max(1, _round_half_up(sum_sec))) if round_sec else max(0.1, round(sum_sec, 2))
        st = LapBottleneckStation(
            name=station_name.strip() or "Timed Station",
            cycle_sec=cycle_sec,
            cycle_min=sum_sec / 60.0,
            sample_count=len(norm),
        )
        return LapBottleneckExport(valid=True, stations=(st,), total_cycle_sec=cycle_sec)

    groups: dict[str, list[float]] = {}
    for lap in norm:
        key = lap.station_name or lap.element_name
        sec = lap.duration_sec if lap.duration_sec is not None else 0.0
        groups.setdefault(key, []).append(sec)

    stations: list[LapBottleneckStation] = []
    for name, vals in groups.items():
        if stat == "max":
            agg = max(vals)
        elif stat == "sum":
            agg = sum(vals)
        else:
            agg = sum(vals) / len(vals)
        cycle_sec = float(max(1, _round_half_up(agg))) if round_sec else max(0.1, round(agg, 2))
        stations.append(
            LapBottleneckStation(
                name=name,
                cycle_sec=cycle_sec,
                cycle_min=agg / 60.0,
                sample_count=len(vals),
            )
        )

    total_cycle = sum(s.cycle_sec for s in stations)
    return LapBottleneckExport(valid=True, stations=tuple(stations), total_cycle_sec=total_cycle)


def export_laps_to_rpw(
    laps: Sequence[LapRecord | Mapping[str, Any]],
    sequential_preds: bool = True,
) -> LapRPWExport:
    """Convert stopwatch element laps into TaskSpec entries consumable by compute_rpw."""
    if not laps:
        return LapRPWExport(valid=False, tasks=())

    norm = [_normalize_lap(lap, idx) for idx, lap in enumerate(laps)]
    groups: dict[str, list[LapRecord]] = {}
    for lap in norm:
        groups.setdefault(lap.element_name, []).append(lap)

    group_entries = list(groups.items())
    lookup: dict[str, str] = {}
    for idx, (el_name, grp) in enumerate(group_entries):
        tid = f"T{idx + 1}"
        lookup[tid.lower()] = tid
        lookup[el_name.strip().lower()] = tid
        for lap in grp:
            if lap.id:
                lookup[lap.id.strip().lower()] = tid

    tasks: list[TaskSpec] = []
    for idx, (el_name, grp) in enumerate(group_entries):
        tid = f"T{idx + 1}"
        mean_sec = sum((g.duration_sec or 0.0) for g in grp) / len(grp)
        time_sec = max(0.1, round(mean_sec, 2))

        explicit_tokens: list[str] | None = None
        for lap in grp:
            if lap.preds is not None:
                if isinstance(lap.preds, str):
                    if lap.preds.strip():
                        explicit_tokens = [tok.strip() for tok in lap.preds.split(",") if tok.strip()]
                        break
                else:
                    explicit_tokens = [str(tok).strip() for tok in lap.preds if str(tok).strip()]
                    break

        preds: list[str] = []
        if explicit_tokens is not None:
            seen_preds: set[str] = set()
            for tok in explicit_tokens:
                mapped = lookup.get(tok.lower())
                if mapped and mapped != tid and mapped not in seen_preds:
                    seen_preds.add(mapped)
                    preds.append(mapped)
        elif sequential_preds and idx > 0:
            preds = [f"T{idx}"]

        tasks.append(
            TaskSpec(
                id=tid,
                time_sec=time_sec,
                predecessors=tuple(preds),
                name=el_name,
                category=grp[0].category,
            )
        )

    return LapRPWExport(valid=True, tasks=tuple(tasks))


def export_laps_to_smed(laps: Sequence[LapRecord | Mapping[str, Any]]) -> LapSMEDExport:
    """Group stopwatch laps into SMED tasks with Internal/External minute totals."""
    if not laps:
        return LapSMEDExport(valid=False, tasks=(), total_before_min=0.0, internal_min=0.0, external_min=0.0)

    norm = [_normalize_lap(lap, idx) for idx, lap in enumerate(laps)]
    groups: dict[str, list[LapRecord]] = {}
    for lap in norm:
        groups.setdefault(lap.element_name, []).append(lap)

    smed_tasks: list[SMEDTaskSpec] = []
    for el_name, grp in groups.items():
        mean_sec = sum((g.duration_sec or 0.0) for g in grp) / len(grp)
        minutes = round(mean_sec / 60.0, 4)
        tag = "External" if grp[0].smed_tag == "External" else "Internal"
        smed_tasks.append(SMEDTaskSpec(name=el_name, minutes=minutes, tag=tag))

    total_before_min = sum(t.minutes for t in smed_tasks)
    internal_min = sum(t.minutes for t in smed_tasks if t.tag == "Internal")
    external_min = sum(t.minutes for t in smed_tasks if t.tag == "External")

    return LapSMEDExport(
        valid=True,
        tasks=tuple(smed_tasks),
        total_before_min=total_before_min,
        internal_min=internal_min,
        external_min=external_min,
    )


# ---------------------------------------------------------------------------
# 8. Yamazumi Evaluation, Mixed-Model, Exact SALBP-1, & FJSP (R2)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class PrecedenceViolation:
    task_id: str
    pred_id: str
    task_station: int
    pred_station: int


@dataclass(frozen=True)
class EvaluatedStation:
    index: int
    tasks: tuple[TaskSpec, ...]
    load_sec: float
    idle_sec: float
    over_takt: bool


@dataclass(frozen=True)
class StationBalanceEvaluation:
    valid: bool
    takt_sec: float
    total_work_sec: float
    min_stations: int
    actual_stations: int
    efficiency: float
    balance_delay: float
    smoothness_index: float
    is_precedence_valid: bool
    precedence_violations: tuple[PrecedenceViolation, ...]
    stations: tuple[EvaluatedStation, ...]


def _normalize_task_item(item: TaskSpec | Mapping[str, Any]) -> TaskSpec:
    if isinstance(item, TaskSpec):
        return item
    tid = str(item.get("id", "")).strip()
    t_val = item.get("time_sec", item.get("time", 0.0))
    raw_preds = item.get("predecessors", item.get("preds", ()))
    if isinstance(raw_preds, str):
        preds = tuple(p.strip() for p in raw_preds.split(",") if p.strip())
    else:
        preds = tuple(str(p).strip() for p in (raw_preds or ()) if str(p).strip())
    return TaskSpec(
        id=tid,
        time_sec=float(t_val),
        predecessors=preds,
        name=str(item.get("name", "")),
        category=str(item.get("category", "VA")),
    )


def evaluate_station_balance(
    stations: Sequence[WorkstationAssignment | Mapping[str, Any] | Sequence[TaskSpec | Mapping[str, Any]]],
    takt_sec: float,
    task_catalog: Sequence[TaskSpec | Mapping[str, Any]] | None = None,
) -> StationBalanceEvaluation:
    """Evaluate a station assignment (e.g. Yamazumi board) for metrics and precedence validity."""
    if takt_sec <= 0 or not stations:
        return StationBalanceEvaluation(
            valid=False,
            takt_sec=float(takt_sec),
            total_work_sec=0.0,
            min_stations=0,
            actual_stations=0,
            efficiency=0.0,
            balance_delay=1.0,
            smoothness_index=0.0,
            is_precedence_valid=True,
            precedence_violations=(),
            stations=(),
        )

    catalog_map: dict[str, TaskSpec] = {}
    if task_catalog:
        for item in task_catalog:
            ts = _normalize_task_item(item)
            catalog_map[ts.id] = ts

    parsed_stations: list[list[TaskSpec]] = []
    for st in stations:
        if isinstance(st, WorkstationAssignment):
            st_tasks = [catalog_map[tid] for tid in st.task_ids if tid in catalog_map]
            parsed_stations.append(st_tasks)
        elif isinstance(st, Mapping):
            raw_list = st.get("tasks", ())
            parsed_stations.append([_normalize_task_item(t) for t in raw_list])
        else:
            parsed_stations.append([_normalize_task_item(t) for t in st])

    non_empty = [st for st in parsed_stations if len(st) > 0]
    if not non_empty:
        return StationBalanceEvaluation(
            valid=False,
            takt_sec=float(takt_sec),
            total_work_sec=0.0,
            min_stations=0,
            actual_stations=0,
            efficiency=0.0,
            balance_delay=1.0,
            smoothness_index=0.0,
            is_precedence_valid=True,
            precedence_violations=(),
            stations=(),
        )

    task_station_idx: dict[str, int] = {}
    for s_idx, st_tasks in enumerate(non_empty):
        for t in st_tasks:
            task_station_idx[t.id] = s_idx

    violations: list[PrecedenceViolation] = []
    for s_idx, st_tasks in enumerate(non_empty):
        for t in st_tasks:
            for pred_id in t.predecessors:
                if pred_id in task_station_idx:
                    pred_idx = task_station_idx[pred_id]
                    if pred_idx > s_idx:
                        violations.append(
                            PrecedenceViolation(
                                task_id=t.id,
                                pred_id=pred_id,
                                task_station=s_idx + 1,
                                pred_station=pred_idx + 1,
                            )
                        )

    eval_stations: list[EvaluatedStation] = []
    total_work = 0.0
    for s_idx, st_tasks in enumerate(non_empty):
        load = sum(t.time_sec for t in st_tasks)
        total_work += load
        eval_stations.append(
            EvaluatedStation(
                index=s_idx + 1,
                tasks=tuple(st_tasks),
                load_sec=load,
                idle_sec=max(0.0, takt_sec - load),
                over_takt=load > takt_sec + 1e-9,
            )
        )

    n_min = math.ceil(total_work / takt_sec)
    n_actual = len(eval_stations)
    max_load = max(st.load_sec for st in eval_stations)
    denom = n_actual * max(takt_sec, max_load)
    efficiency = (total_work / denom) if denom > 0 else 0.0
    balance_delay = 1.0 - efficiency
    smoothness_index = math.sqrt(sum((max_load - st.load_sec) ** 2 for st in eval_stations))

    return StationBalanceEvaluation(
        valid=True,
        takt_sec=float(takt_sec),
        total_work_sec=total_work,
        min_stations=n_min,
        actual_stations=n_actual,
        efficiency=efficiency,
        balance_delay=balance_delay,
        smoothness_index=smoothness_index,
        is_precedence_valid=(len(violations) == 0),
        precedence_violations=tuple(violations),
        stations=tuple(eval_stations),
    )


@dataclass(frozen=True)
class MixedModelSpec:
    name: str
    demand: float


@dataclass(frozen=True)
class MixedModelTaskSpec:
    id: str
    times_by_model: Mapping[str, float]
    predecessors: tuple[str, ...] = field(default_factory=tuple)


@dataclass(frozen=True)
class MixedModelStationLoad:
    index: int
    task_ids: tuple[str, ...]
    weighted_load_sec: float
    model_loads: dict[str, float]
    peak_model_load: float
    over_takt_models: tuple[str, ...]


@dataclass(frozen=True)
class MixedModelBalanceResult:
    valid: bool
    takt_sec: float
    models: tuple[MixedModelSpec, ...]
    total_demand: float
    rpw_weighted: RPWResult | None
    stations: tuple[MixedModelStationLoad, ...]
    peak_model_load: float
    has_model_overload: bool


def compute_mixed_model_balance(
    models: Sequence[MixedModelSpec | Mapping[str, Any]],
    tasks: Sequence[MixedModelTaskSpec | Mapping[str, Any]],
    takt_sec: float,
) -> MixedModelBalanceResult:
    """Demand-weighted mixed-model RPW balancing with per-model station overload detection."""
    if not models or not tasks or takt_sec <= 0:
        return MixedModelBalanceResult(
            valid=False,
            takt_sec=float(takt_sec),
            models=(),
            total_demand=0.0,
            rpw_weighted=None,
            stations=(),
            peak_model_load=0.0,
            has_model_overload=False,
        )

    norm_models: list[MixedModelSpec] = []
    for m in models:
        if isinstance(m, MixedModelSpec):
            norm_models.append(MixedModelSpec(m.name.strip(), max(0.0, float(m.demand))))
        else:
            norm_models.append(MixedModelSpec(str(m.get("name", "")).strip(), max(0.0, float(m.get("demand", 0.0)))))

    total_demand = sum(m.demand for m in norm_models)
    if total_demand <= 0:
        return MixedModelBalanceResult(
            valid=False,
            takt_sec=float(takt_sec),
            models=tuple(norm_models),
            total_demand=0.0,
            rpw_weighted=None,
            stations=(),
            peak_model_load=0.0,
            has_model_overload=False,
        )

    shares = {m.name: m.demand / total_demand for m in norm_models}
    task_times_map: dict[str, dict[str, float]] = {}
    weighted_tasks: list[TaskSpec] = []

    for item in tasks:
        if isinstance(item, MixedModelTaskSpec):
            tid = item.id.strip()
            tbm = {k: max(0.0, float(v)) for k, v in item.times_by_model.items()}
            preds = item.predecessors
        else:
            tid = str(item.get("id", "")).strip()
            raw_tbm = item.get("times_by_model", item.get("timesByModel", {}))
            tbm = {str(k): max(0.0, float(v)) for k, v in raw_tbm.items()}
            raw_preds = item.get("predecessors", item.get("preds", ()))
            if isinstance(raw_preds, str):
                preds = tuple(p.strip() for p in raw_preds.split(",") if p.strip())
            else:
                preds = tuple(str(p).strip() for p in (raw_preds or ()) if str(p).strip())

        task_times_map[tid] = tbm
        w_time = sum(shares[m.name] * tbm.get(m.name, 0.0) for m in norm_models)
        weighted_tasks.append(TaskSpec(id=tid, time_sec=max(1e-4, w_time), predecessors=preds))

    rpw_res = compute_rpw(weighted_tasks, float(takt_sec))

    station_loads: list[MixedModelStationLoad] = []
    overall_peak = 0.0
    any_overload = False

    for st in rpw_res.stations:
        m_loads: dict[str, float] = {}
        for m in norm_models:
            m_loads[m.name] = sum(task_times_map[tid].get(m.name, 0.0) for tid in st.task_ids)
        peak = max(m_loads.values()) if m_loads else 0.0
        over = tuple(m.name for m in norm_models if m_loads[m.name] > takt_sec + 1e-9)
        if peak > overall_peak:
            overall_peak = peak
        if over:
            any_overload = True
        station_loads.append(
            MixedModelStationLoad(
                index=st.index,
                task_ids=st.task_ids,
                weighted_load_sec=st.load_sec,
                model_loads=m_loads,
                peak_model_load=peak,
                over_takt_models=over,
            )
        )

    return MixedModelBalanceResult(
        valid=True,
        takt_sec=float(takt_sec),
        models=tuple(norm_models),
        total_demand=total_demand,
        rpw_weighted=rpw_res,
        stations=tuple(station_loads),
        peak_model_load=overall_peak,
        has_model_overload=any_overload,
    )


@dataclass(frozen=True)
class ExactBalanceResult:
    takt_sec: float
    total_work_sec: float
    min_stations: int
    actual_stations: int
    positional_weights: dict[str, float]
    stations: tuple[WorkstationAssignment, ...]
    line_efficiency: float
    balance_delay: float
    smoothness_index: float
    over_takt_tasks: tuple[str, ...]
    is_exact: bool
    nodes_visited: int


def compute_exact_line_balance(
    tasks: Sequence[TaskSpec],
    takt_sec: float,
    max_nodes: int = 150000,
) -> ExactBalanceResult:
    """Exact SALBP-1 DFS branch-and-bound minimizing station count, then smoothness index."""
    if max_nodes < 1:
        raise ValueError("max_nodes must be >= 1")

    rpw_ub = compute_rpw(tasks, takt_sec)
    n = len(tasks)
    task_map = {t.id: t for t in tasks}
    id_to_idx = {t.id: idx for idx, t in enumerate(tasks)}
    idx_to_id = [t.id for t in tasks]
    times = [float(t.time_sec) for t in tasks]
    pred_masks = [0] * n
    for idx, t in enumerate(tasks):
        mask = 0
        for p in t.predecessors:
            mask |= 1 << id_to_idx[p]
        pred_masks[idx] = mask

    # Order indices descending by RPW, then descending by time, then input order
    rpw_order = sorted(
        range(n),
        key=lambda i: (-rpw_ub.positional_weights[idx_to_id[i]], -times[i], i),
    )

    best_station_count = rpw_ub.actual_stations
    best_smoothness = rpw_ub.smoothness_index
    best_assignment: list[list[int]] = [[id_to_idx[tid] for tid in st.task_ids] for st in rpw_ub.stations]

    all_mask = (1 << n) - 1
    nodes_visited = 0
    budget_exhausted = False

    def lower_bound(closed_count: int, current_load: float, unassigned_mask: int) -> int:
        rem_normal = 0.0
        rem_over = 0
        m = unassigned_mask
        while m:
            lsb = m & -m
            idx = lsb.bit_length() - 1
            t_val = times[idx]
            if t_val > takt_sec + 1e-9:
                rem_over += 1
            else:
                rem_normal += t_val
            m ^= lsb
        total_normal = current_load + rem_normal
        normal_stations = math.ceil(max(0.0, total_normal / takt_sec - 1e-12)) if total_normal > 1e-12 else 0
        return closed_count + normal_stations + rem_over

    def dfs(
        assigned_mask: int,
        closed_stations: list[list[int]],
        current_station: list[int],
        current_load: float,
        forbidden_in_station: int,
    ) -> None:
        nonlocal best_station_count, best_smoothness, best_assignment, nodes_visited, budget_exhausted
        if budget_exhausted:
            return
        nodes_visited += 1
        if nodes_visited >= max_nodes:
            budget_exhausted = True
            return

        if assigned_mask == all_mask:
            final_stations = closed_stations + ([current_station] if current_station else [])
            n_st = len(final_stations)
            loads = [sum(times[i] for i in st) for st in final_stations]
            max_load = max(loads)
            si = math.sqrt(sum((max_load - ld) ** 2 for ld in loads))
            if n_st < best_station_count or (n_st == best_station_count and si < best_smoothness - 1e-9):
                best_station_count = n_st
                best_smoothness = si
                best_assignment = [list(st) for st in final_stations]
            return

        unassigned_mask = all_mask ^ assigned_mask
        lb = lower_bound(len(closed_stations), current_load, unassigned_mask)
        if lb > best_station_count:
            return

        fitting_ready: list[int] = []
        over_ready: list[int] = []
        for idx in rpw_order:
            bit = 1 << idx
            if not (unassigned_mask & bit):
                continue
            if (pred_masks[idx] & assigned_mask) != pred_masks[idx]:
                continue
            if times[idx] > takt_sec + 1e-9:
                over_ready.append(idx)
            elif current_load + times[idx] <= takt_sec + 1e-9:
                if not (forbidden_in_station & bit):
                    fitting_ready.append(idx)

        local_forbidden = forbidden_in_station
        for idx in fitting_ready:
            bit = 1 << idx
            current_station.append(idx)
            dfs(assigned_mask | bit, closed_stations, current_station, current_load + times[idx], local_forbidden)
            current_station.pop()
            local_forbidden |= bit
            if budget_exhausted:
                return

        if not current_station:
            # No fitting task available and station is empty -> must place an over-takt task in its own station
            for idx in over_ready:
                bit = 1 << idx
                closed_stations.append([idx])
                dfs(assigned_mask | bit, closed_stations, [], 0.0, 0)
                closed_stations.pop()
                if budget_exhausted:
                    return
        else:
            # Allow closing current station (even if fitting tasks remain, to optimize smoothness index)
            # Only explore if closing the station cannot already violate best_station_count
            if lower_bound(len(closed_stations) + 1, 0.0, unassigned_mask) <= best_station_count:
                closed_stations.append(list(current_station))
                dfs(assigned_mask, closed_stations, [], 0.0, 0)
                closed_stations.pop()

    dfs(0, [], [], 0.0, 0)

    stations: list[WorkstationAssignment] = []
    for s_idx, st_indices in enumerate(best_assignment):
        tids = tuple(idx_to_id[i] for i in st_indices)
        load = sum(task_map[tid].time_sec for tid in tids)
        stations.append(
            WorkstationAssignment(
                index=s_idx + 1,
                task_ids=tids,
                load_sec=load,
                idle_sec=max(0.0, takt_sec - load),
                over_takt=load > takt_sec + 1e-9,
            )
        )

    total_work = rpw_ub.total_work_sec
    n_actual = len(stations)
    max_station_load = max(s.load_sec for s in stations)
    cycle_denom = max(takt_sec, max_station_load)
    efficiency = total_work / (n_actual * cycle_denom)
    balance_delay = 1.0 - efficiency
    smoothness_index = math.sqrt(sum((max_station_load - s.load_sec) ** 2 for s in stations))

    return ExactBalanceResult(
        takt_sec=float(takt_sec),
        total_work_sec=total_work,
        min_stations=rpw_ub.min_stations,
        actual_stations=n_actual,
        positional_weights=rpw_ub.positional_weights,
        stations=tuple(stations),
        line_efficiency=efficiency,
        balance_delay=balance_delay,
        smoothness_index=smoothness_index,
        over_takt_tasks=rpw_ub.over_takt_tasks,
        is_exact=(not budget_exhausted),
        nodes_visited=nodes_visited,
    )


@dataclass(frozen=True)
class ExactVsRPWComparison:
    valid: bool
    rpw: RPWResult
    exact: ExactBalanceResult
    station_delta: int
    efficiency_gain_pct: float
    delay_reduction_pct: float
    smoothness_delta: float
    exact_improved: bool


def compare_exact_vs_rpw(
    tasks: Sequence[TaskSpec],
    takt_sec: float,
    max_nodes: int = 150000,
) -> ExactVsRPWComparison:
    """Compare Helgeson-Birnie RPW heuristic against exact SALBP-1 branch-and-bound."""
    rpw_res = compute_rpw(tasks, takt_sec)
    exact_res = compute_exact_line_balance(tasks, takt_sec, max_nodes=max_nodes)
    improved = exact_res.actual_stations < rpw_res.actual_stations or (
        exact_res.actual_stations == rpw_res.actual_stations
        and exact_res.smoothness_index < rpw_res.smoothness_index - 1e-6
    )
    return ExactVsRPWComparison(
        valid=True,
        rpw=rpw_res,
        exact=exact_res,
        station_delta=rpw_res.actual_stations - exact_res.actual_stations,
        efficiency_gain_pct=(exact_res.line_efficiency - rpw_res.line_efficiency) * 100.0,
        delay_reduction_pct=(rpw_res.balance_delay - exact_res.balance_delay) * 100.0,
        smoothness_delta=rpw_res.smoothness_index - exact_res.smoothness_index,
        exact_improved=improved,
    )


# ---------------------------------------------------------------------------
# 9. Multi-Machine Flexible Job-Shop Scheduling (FJSP) with Setup Matrices (R2)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class FJSPScheduledOp:
    job_id: str
    op_id: str
    family: str
    machine: str
    setup_start: float
    setup_end: float
    proc_start: float
    proc_end: float
    setup_time: float
    proc_time: float


@dataclass(frozen=True)
class FJSPMachineUtil:
    machine: str
    busy_time: float
    setup_time: float
    idle_time: float
    util_pct: float
    busy_util_pct: float


@dataclass(frozen=True)
class FJSPScheduleResult:
    valid: bool
    error: str | None = None
    rule_used: str = "AUTO"
    makespan: float = 0.0
    total_setup_time: float = 0.0
    total_proc_time: float = 0.0
    mean_flow_time: float = 0.0
    avg_tardiness: float = 0.0
    tardy_jobs: int = 0
    machine_utilization: tuple[FJSPMachineUtil, ...] = ()
    schedule: tuple[FJSPScheduledOp, ...] = ()
    comparison: dict[str, dict[str, float | int]] = field(default_factory=dict)


def _run_fjsp_rule(
    machines: list[str],
    norm_jobs: list[dict[str, Any]],
    setup_matrices: Mapping[str, Mapping[str, Mapping[str, float]]],
    rule: str,
) -> FJSPScheduleResult:
    machine_order = {m: idx for idx, m in enumerate(machines)}
    machine_ready: dict[str, float] = {m: 0.0 for m in machines}
    last_family: dict[str, str | None] = {m: None for m in machines}

    n_jobs = len(norm_jobs)
    next_op_idx = [0] * n_jobs
    job_ready_time = [0.0] * n_jobs
    schedule: list[FJSPScheduledOp] = []

    def lookup_setup(m: str, prev_fam: str | None, next_fam: str) -> float:
        m_mat = setup_matrices.get(m)
        if not m_mat:
            return 0.0
        key = "__init__" if prev_fam is None else prev_fam
        return float(m_mat.get(key, {}).get(next_fam, 0.0))

    total_ops = sum(len(j["operations"]) for j in norm_jobs)
    while len(schedule) < total_ops:
        # Step 1: evaluate all ready (job, next_op) across all eligible machines
        candidates: list[dict[str, Any]] = []
        for j_idx, job in enumerate(norm_jobs):
            op_idx = next_op_idx[j_idx]
            if op_idx >= len(job["operations"]):
                continue
            op = job["operations"][op_idx]
            op_fam = op["family"]
            for m, proc_time in op["eligible"]:
                setup_time = lookup_setup(m, last_family[m], op_fam)
                setup_start = machine_ready[m]
                setup_end = setup_start + setup_time
                proc_start = max(setup_end, job_ready_time[j_idx])
                proc_end = proc_start + proc_time
                candidates.append(
                    {
                        "j_idx": j_idx,
                        "job": job,
                        "op": op,
                        "op_fam": op_fam,
                        "machine": m,
                        "setup_time": setup_time,
                        "setup_start": setup_start,
                        "setup_end": setup_end,
                        "proc_start": proc_start,
                        "proc_end": proc_end,
                        "proc_time": proc_time,
                    }
                )

        # Step 2: find earliest proc_end* and its machine m*
        best_cand = min(
            candidates,
            key=lambda c: (c["proc_end"], c["proc_start"], machine_order[c["machine"]], c["j_idx"]),
        )
        m_star = best_cand["machine"]
        proc_end_star = best_cand["proc_end"]

        # Step 3: Giffler-Thompson conflict set C on m* with proc_start < proc_end*
        conflict_set = [
            c for c in candidates if c["machine"] == m_star and c["proc_start"] < proc_end_star - 1e-12
        ]
        if not conflict_set:
            conflict_set = [
                c for c in candidates if c["machine"] == m_star and c["proc_start"] <= proc_end_star + 1e-12
            ]

        # Step 4: apply dispatching rule
        def sort_key(c: dict[str, Any]) -> tuple[Any, ...]:
            j_idx = c["j_idx"]
            job = c["job"]
            if rule == "SPT":
                primary = c["proc_time"]
            elif rule == "EDD":
                primary = job["due"]
            elif rule == "MWR":
                rem_work = sum(
                    min(pt for _, pt in op_rem["eligible"])
                    for op_rem in job["operations"][next_op_idx[j_idx]:]
                )
                primary = -rem_work
            else:  # FIFO
                primary = job_ready_time[j_idx]
            return (primary, c["proc_end"], c["proc_start"], j_idx)

        chosen = min(conflict_set, key=sort_key)

        schedule.append(
            FJSPScheduledOp(
                job_id=chosen["job"]["id"],
                op_id=chosen["op"]["op_id"],
                family=chosen["op_fam"],
                machine=m_star,
                setup_start=chosen["setup_start"],
                setup_end=chosen["setup_end"],
                proc_start=chosen["proc_start"],
                proc_end=chosen["proc_end"],
                setup_time=chosen["setup_time"],
                proc_time=chosen["proc_time"],
            )
        )
        machine_ready[m_star] = chosen["proc_end"]
        last_family[m_star] = chosen["op_fam"]
        job_ready_time[chosen["j_idx"]] = chosen["proc_end"]
        next_op_idx[chosen["j_idx"]] += 1

    makespan = max((op.proc_end for op in schedule), default=0.0)
    total_setup_time = sum(op.setup_time for op in schedule)
    total_proc_time = sum(op.proc_time for op in schedule)
    mean_flow_time = sum(job_ready_time) / n_jobs
    tardiness = [
        max(0.0, job_ready_time[j] - norm_jobs[j]["due"]) if math.isfinite(norm_jobs[j]["due"]) else 0.0
        for j in range(n_jobs)
    ]
    avg_tardiness = sum(tardiness) / n_jobs
    tardy_jobs = sum(1 for td in tardiness if td > 1e-9)

    utils: list[FJSPMachineUtil] = []
    for m in machines:
        busy = sum(op.proc_time for op in schedule if op.machine == m)
        setup = sum(op.setup_time for op in schedule if op.machine == m)
        idle = max(0.0, makespan - busy - setup)
        util_pct = ((busy + setup) / makespan) * 100.0 if makespan > 0.0 else 0.0
        busy_util_pct = (busy / makespan) * 100.0 if makespan > 0.0 else 0.0
        utils.append(
            FJSPMachineUtil(
                machine=m,
                busy_time=busy,
                setup_time=setup,
                idle_time=idle,
                util_pct=util_pct,
                busy_util_pct=busy_util_pct,
            )
        )

    return FJSPScheduleResult(
        valid=True,
        error=None,
        rule_used=rule,
        makespan=makespan,
        total_setup_time=total_setup_time,
        total_proc_time=total_proc_time,
        mean_flow_time=mean_flow_time,
        avg_tardiness=avg_tardiness,
        tardy_jobs=tardy_jobs,
        machine_utilization=tuple(utils),
        schedule=tuple(schedule),
    )


def compute_fjsp_schedule(
    machines: Sequence[str],
    jobs: Sequence[Mapping[str, Any]],
    setup_matrices: Mapping[str, Mapping[str, Mapping[str, float]]] | None = None,
    rule: str = "AUTO",
) -> FJSPScheduleResult:
    """Giffler-Thompson active scheduler for multi-machine FJSP with sequence-dependent setups."""
    if not machines:
        return FJSPScheduleResult(valid=False, error="machines must not be empty")
    if not jobs:
        return FJSPScheduleResult(valid=False, error="jobs must not be empty")

    rule_upper = str(rule or "AUTO").strip().upper()
    if rule_upper not in ("SPT", "EDD", "MWR", "FIFO", "AUTO"):
        return FJSPScheduleResult(valid=False, error=f"unsupported dispatching rule: {rule}")

    machine_list = [str(m).strip() for m in machines]
    machine_set = set(machine_list)
    if len(machine_set) != len(machine_list) or any(not m for m in machine_list):
        return FJSPScheduleResult(valid=False, error="machines must be unique non-empty names")

    setups = setup_matrices or {}
    for m, from_map in setups.items():
        if not from_map:
            continue
        for _, to_map in from_map.items():
            if not to_map:
                continue
            for _, val in to_map.items():
                if float(val) < 0.0:
                    return FJSPScheduleResult(valid=False, error=f"negative setupTime on machine '{m}'")

    norm_jobs: list[dict[str, Any]] = []
    for j_idx, job in enumerate(jobs):
        jid = str(job.get("id", f"J{j_idx + 1}")).strip()
        j_fam = str(job.get("family") or jid).strip()
        raw_due = job.get("due")
        due = float(raw_due) if raw_due is not None else math.inf
        raw_ops = job.get("operations", ())
        if not raw_ops:
            return FJSPScheduleResult(valid=False, error=f"job '{jid}' must have at least one operation")
        norm_ops: list[dict[str, Any]] = []
        for o_idx, op in enumerate(raw_ops):
            op_id = str(op.get("op_id", op.get("opId", f"{jid}-O{o_idx + 1}"))).strip()
            op_fam = str(op.get("family") or j_fam).strip()
            raw_elig = op.get("eligible_machines", op.get("eligibleMachines", ()))
            if not raw_elig:
                return FJSPScheduleResult(valid=False, error=f"operation '{op_id}' has no eligibleMachines")
            elig_list: list[tuple[str, float]] = []
            for em in raw_elig:
                if isinstance(em, Mapping):
                    m_name = str(em.get("machine", "")).strip()
                    p_time = float(em.get("proc_time", em.get("procTime", -1.0)))
                else:
                    m_name = str(em[0]).strip()
                    p_time = float(em[1])
                if m_name not in machine_set:
                    return FJSPScheduleResult(valid=False, error=f"unknown machine '{m_name}' in operation '{op_id}'")
                if p_time < 0.0:
                    return FJSPScheduleResult(valid=False, error=f"negative procTime in operation '{op_id}'")
                elig_list.append((m_name, p_time))
            norm_ops.append({"op_id": op_id, "family": op_fam, "eligible": elig_list})
        norm_jobs.append({"id": jid, "family": j_fam, "due": due, "operations": norm_ops})

    rules_order = ("SPT", "EDD", "MWR", "FIFO")
    all_runs = {r: _run_fjsp_rule(machine_list, norm_jobs, setups, r) for r in rules_order}
    comparison: dict[str, dict[str, float | int]] = {
        r: {
            "makespan": res.makespan,
            "total_setup_time": res.total_setup_time,
            "mean_flow_time": res.mean_flow_time,
            "avg_tardiness": res.avg_tardiness,
            "tardy_jobs": res.tardy_jobs,
        }
        for r, res in all_runs.items()
    }

    if rule_upper == "AUTO":
        best_rule = min(
            rules_order,
            key=lambda r: (all_runs[r].makespan, all_runs[r].total_setup_time, rules_order.index(r)),
        )
        chosen = all_runs[best_rule]
    else:
        chosen = all_runs[rule_upper]

    return FJSPScheduleResult(
        valid=chosen.valid,
        error=chosen.error,
        rule_used=chosen.rule_used,
        makespan=chosen.makespan,
        total_setup_time=chosen.total_setup_time,
        total_proc_time=chosen.total_proc_time,
        mean_flow_time=chosen.mean_flow_time,
        avg_tardiness=chosen.avg_tardiness,
        tardy_jobs=chosen.tardy_jobs,
        machine_utilization=chosen.machine_utilization,
        schedule=chosen.schedule,
        comparison=comparison,
    )
