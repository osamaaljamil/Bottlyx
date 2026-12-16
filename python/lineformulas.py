"""Pure, typed Industrial Engineering core formulas matching the Line Diagnostic PWA benchmarks."""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Sequence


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
