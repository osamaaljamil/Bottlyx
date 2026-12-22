"""Enterprise IPE modules: FMEA risk ranking, SPC (Cp/Cpk), Holt forecasting, statistical safety stock, and financial damage control."""
from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Any, Mapping, Sequence

from lineformulas import compute_bottleneck, compute_oee


SERVICE_Z: dict[int, float] = {
    90: 1.2816,
    95: 1.6449,
    98: 2.0537,
    99: 2.3263,
}


@dataclass(frozen=True)
class FMEAItem:
    station: str
    mode: str
    severity: int
    occurrence: int
    detection: int


@dataclass(frozen=True)
class FMEARow:
    station: str
    mode: str
    severity: int
    occurrence: int
    detection: int
    rpn: int
    priority: str


def compute_fmea(items: Sequence[FMEAItem]) -> list[FMEARow]:
    """Compute RPN = S * O * D and Action Priority, ranked descending by RPN."""
    rows: list[FMEARow] = []
    for it in items:
        s = max(1, min(10, int(it.severity)))
        o = max(1, min(10, int(it.occurrence)))
        d = max(1, min(10, int(it.detection)))
        rpn = s * o * d
        if s >= 9 or rpn >= 200 or (s >= 7 and o >= 7):
            priority = "HIGH"
        elif rpn >= 100 or s >= 7:
            priority = "MEDIUM"
        else:
            priority = "LOW"
        rows.append(FMEARow(it.station, it.mode, s, o, d, rpn, priority))
    rows.sort(key=lambda r: (-r.rpn, -r.severity))
    return rows


@dataclass(frozen=True)
class SPCResult:
    mean: float
    mr_bar: float
    sigma_within: float
    ucl: float
    lcl: float
    cp: float
    cpk: float
    out_of_control_indices: tuple[int, ...]
    verdict: str


def compute_spc(values: Sequence[float], lsl: float, usl: float) -> SPCResult:
    """Individuals control chart (d2 = 1.128) and Cp / Cpk process capability."""
    if len(values) < 2:
        raise ValueError("at least 2 measurements are required")
    if usl <= lsl:
        raise ValueError("usl must exceed lsl")
    mean = sum(values) / len(values)
    mr_bar = sum(abs(values[i] - values[i - 1]) for i in range(1, len(values))) / (len(values) - 1)
    sigma_within = mr_bar / 1.128
    ucl = mean + 3.0 * sigma_within
    lcl = mean - 3.0 * sigma_within
    cp = (usl - lsl) / (6.0 * sigma_within) if sigma_within > 0 else 0.0
    cpk = min((usl - mean) / (3.0 * sigma_within), (mean - lsl) / (3.0 * sigma_within)) if sigma_within > 0 else 0.0
    ooc = tuple(i + 1 for i, v in enumerate(values) if v > ucl or v < lcl)
    verdict = "Capable" if cpk >= 1.33 else ("Marginal" if cpk >= 1.0 else "Not Capable")
    return SPCResult(mean, mr_bar, sigma_within, ucl, lcl, cp, cpk, ooc, verdict)


@dataclass(frozen=True)
class ForecastResult:
    level: float
    trend: float
    future: tuple[float, ...]
    mad: float
    mape_pct: float
    tracking_signal: float
    bias_alert: bool


def compute_holt_forecast(
    demands: Sequence[float],
    alpha: float = 0.3,
    beta: float = 0.2,
    horizon: int = 3,
) -> ForecastResult:
    """Holt's linear trend exponential smoothing with MAD, MAPE, and Tracking Signal."""
    if len(demands) < 2:
        raise ValueError("at least 2 demand periods are required")
    level = float(demands[0])
    trend = float(demands[1] - demands[0])
    abs_err = 0.0
    pct_err = 0.0
    pct_n = 0
    cfe = 0.0

    for t in range(1, len(demands)):
        f = level + trend
        err = demands[t] - f
        cfe += err
        abs_err += abs(err)
        if demands[t] > 0:
            pct_err += abs(err) / demands[t]
            pct_n += 1
        next_level = alpha * demands[t] + (1.0 - alpha) * (level + trend)
        next_trend = beta * (next_level - level) + (1.0 - beta) * trend
        level, trend = next_level, next_trend

    mad = abs_err / (len(demands) - 1)
    mape_pct = (pct_err / pct_n) * 100.0 if pct_n > 0 else 0.0
    ts = (cfe / mad) if mad > 1e-9 else 0.0
    future = tuple(max(0.0, level + h * trend) for h in range(1, horizon + 1))
    return ForecastResult(level, trend, future, mad, mape_pct, ts, abs(ts) > 4.0)


@dataclass(frozen=True)
class SafetyStockResult:
    z: float
    combined_std: float
    safety_stock: int
    reorder_point: int


def compute_safety_stock(
    avg_demand: float,
    std_demand: float,
    avg_lead_time: float,
    std_lead_time: float,
    service_level_pct: int = 95,
) -> SafetyStockResult:
    """Combined demand & lead-time variability safety stock and ROP."""
    z = SERVICE_Z.get(service_level_pct, 1.6449)
    combined_std = math.sqrt(avg_lead_time * (std_demand ** 2) + (avg_demand ** 2) * (std_lead_time ** 2))
    ss = math.ceil(z * combined_std)
    rop = math.ceil(avg_demand * avg_lead_time + ss)
    return SafetyStockResult(z, combined_std, ss, rop)


@dataclass(frozen=True)
class DamageScenario:
    label: str
    demand: int
    oee_pct: float
    bottleneck_util_pct: float
    capacity_gap: int
    total_shift_loss: float
    annualized_exposure: float


def compute_damage_control(
    *,
    shift_min: float,
    planned_stop_min: float,
    breakdown_min: float,
    changeover_min: float,
    ideal_cycle_min: float,
    total_units: int,
    defects: int,
    available_time_sec: float,
    shift_demand: int,
    cycle_times_sec: Sequence[float],
    margin_per_unit: float = 60.0,
    scrap_cost_per_unit: float = 40.0,
    overhead_per_hour: float = 250.0,
    shifts_per_year: int = 500,
) -> tuple[DamageScenario, DamageScenario, DamageScenario]:
    """Evaluate Base, Stress, and Worst-Case shift financial bleed and annualized exposure."""
    def _eval(label: str, dem_mult: float, brk_mult: float, scrap_mult: float) -> DamageScenario:
        brk = breakdown_min * brk_mult
        sc = min(total_units, round(defects * scrap_mult))
        oee = compute_oee(shift_min, planned_stop_min, brk, changeover_min, ideal_cycle_min, total_units, sc)
        dem = round(shift_demand * dem_mult)
        bn = compute_bottleneck(available_time_sec, dem, cycle_times_sec)
        downtime = brk + changeover_min
        burn = (downtime / 60.0) * overhead_per_hour
        lost_margin = (downtime / ideal_cycle_min) * margin_per_unit
        copq = sc * (scrap_cost_per_unit + margin_per_unit)
        total = burn + lost_margin + copq
        return DamageScenario(
            label=label,
            demand=dem,
            oee_pct=oee.oee * 100.0,
            bottleneck_util_pct=bn.bottleneck.utilization_pct,
            capacity_gap=bn.capacity_gap_units,
            total_shift_loss=total,
            annualized_exposure=total * shifts_per_year,
        )

    return (
        _eval("Base Case", 1.0, 1.0, 1.0),
        _eval("Stress (+15% Dem, +25% Brk)", 1.15, 1.25, 1.2),
        _eval("Worst (+25% Dem, 2x Brk, +50% Scrap)", 1.25, 2.0, 1.5),
    )


# ---------------------------------------------------------------------------
# 6. Expanded SPC (X-bar/R, X-bar/S, p/np/c/u), Capability Split & Pareto (R4)
# ---------------------------------------------------------------------------

SPC_CONSTANTS: dict[int, dict[str, float]] = {
    2: {"A2": 1.880, "D3": 0.0, "D4": 3.267, "d2": 1.128, "A3": 2.659, "B3": 0.0, "B4": 3.267, "c4": 0.7979},
    3: {"A2": 1.023, "D3": 0.0, "D4": 2.574, "d2": 1.693, "A3": 1.954, "B3": 0.0, "B4": 2.568, "c4": 0.8862},
    4: {"A2": 0.729, "D3": 0.0, "D4": 2.282, "d2": 2.059, "A3": 1.628, "B3": 0.0, "B4": 2.266, "c4": 0.9213},
    5: {"A2": 0.577, "D3": 0.0, "D4": 2.114, "d2": 2.326, "A3": 1.427, "B3": 0.0, "B4": 2.089, "c4": 0.9400},
    6: {"A2": 0.483, "D3": 0.0, "D4": 2.004, "d2": 2.534, "A3": 1.287, "B3": 0.030, "B4": 1.970, "c4": 0.9515},
    7: {"A2": 0.419, "D3": 0.076, "D4": 1.924, "d2": 2.704, "A3": 1.182, "B3": 0.118, "B4": 1.882, "c4": 0.9594},
    8: {"A2": 0.373, "D3": 0.136, "D4": 1.864, "d2": 2.847, "A3": 1.099, "B3": 0.185, "B4": 1.815, "c4": 0.9650},
    9: {"A2": 0.337, "D3": 0.184, "D4": 1.816, "d2": 2.970, "A3": 1.032, "B3": 0.239, "B4": 1.761, "c4": 0.9693},
    10: {"A2": 0.308, "D3": 0.223, "D4": 1.777, "d2": 3.078, "A3": 0.975, "B3": 0.284, "B4": 1.716, "c4": 0.9727},
}


@dataclass(frozen=True)
class SubgroupSPCResult:
    valid: bool
    error: str | None = None
    chart_type: str = "xbar-r"
    subgroup_size: int = 0
    subgroup_count: int = 0
    grand_mean: float = 0.0
    r_bar: float = 0.0
    s_bar: float = 0.0
    disp_center: float = 0.0
    ucl_x: float = 0.0
    lcl_x: float = 0.0
    ucl_disp: float = 0.0
    lcl_disp: float = 0.0
    sigma_within: float = 0.0
    sigma_overall: float = 0.0
    stability_ratio: float = 1.0
    cp: float | None = None
    cpk: float | None = None
    pp: float | None = None
    ppk: float | None = None
    verdict: str = "No Spec Limits"
    xbars: tuple[float, ...] = ()
    ranges: tuple[float, ...] = ()
    std_devs: tuple[float, ...] = ()
    disp_values: tuple[float, ...] = ()
    ooc_primary: tuple[int, ...] = ()
    ooc_dispersion: tuple[int, ...] = ()


def _parse_subgroups(raw: Sequence[Sequence[float]] | str) -> tuple[list[list[float]], str | None]:
    if isinstance(raw, str):
        rows: list[list[float]] = []
        for line in re.split(r"[\n;]+", raw):
            stripped = line.strip()
            if not stripped:
                continue
            tokens = [tok for tok in re.split(r"[,\s]+", stripped) if tok]
            vals: list[float] = []
            for tok in tokens:
                try:
                    v = float(tok)
                except ValueError:
                    return [], f"invalid numeric token '{tok}' in subgroups"
                if not math.isfinite(v):
                    return [], "subgroups contain non-finite value"
                vals.append(v)
            if vals:
                rows.append(vals)
        return rows, None

    rows_seq: list[list[float]] = []
    for g in raw:
        vals_seq = [float(x) for x in g]
        if any(not math.isfinite(v) for v in vals_seq):
            return [], "subgroups contain non-finite value"
        rows_seq.append(vals_seq)
    return rows_seq, None


def compute_subgroup_spc(
    subgroups: Sequence[Sequence[float]] | str,
    chart_type: str = "xbar-r",
    lsl: float | None = None,
    usl: float | None = None,
) -> SubgroupSPCResult:
    """Compute X-bar/R or X-bar/S subgroup control chart limits and Cp/Cpk vs Pp/Ppk capability."""
    ct = str(chart_type or "xbar-r").strip().lower()
    if ct not in ("xbar-r", "xbar-s"):
        return SubgroupSPCResult(valid=False, error=f"unsupported subgroup chart_type: {chart_type}", chart_type=ct)

    parsed, parse_err = _parse_subgroups(subgroups)
    if parse_err is not None:
        return SubgroupSPCResult(valid=False, error=parse_err, chart_type=ct)

    if len(parsed) < 2:
        return SubgroupSPCResult(valid=False, error="at least 2 subgroups are required", chart_type=ct)

    n = len(parsed[0])
    if n < 2 or n > 10:
        return SubgroupSPCResult(valid=False, error="subgroup size n must be between 2 and 10", chart_type=ct)
    if any(len(g) != n for g in parsed):
        return SubgroupSPCResult(valid=False, error="all subgroups must have equal size", chart_type=ct)

    k = len(parsed)
    xbars: list[float] = []
    ranges: list[float] = []
    std_devs: list[float] = []
    all_obs: list[float] = []

    for g in parsed:
        xb = sum(g) / n
        r_val = max(g) - min(g)
        s_val = math.sqrt(sum((x - xb) ** 2 for x in g) / (n - 1))
        xbars.append(xb)
        ranges.append(r_val)
        std_devs.append(s_val)
        all_obs.extend(g)

    grand_mean = sum(xbars) / k
    r_bar = sum(ranges) / k
    s_bar = sum(std_devs) / k

    consts = SPC_CONSTANTS[n]
    if ct == "xbar-r":
        ucl_x = grand_mean + consts["A2"] * r_bar
        lcl_x = grand_mean - consts["A2"] * r_bar
        ucl_disp = consts["D4"] * r_bar
        lcl_disp = consts["D3"] * r_bar
        disp_center = r_bar
        disp_values = tuple(ranges)
        sigma_within = r_bar / consts["d2"]
    else:
        ucl_x = grand_mean + consts["A3"] * s_bar
        lcl_x = grand_mean - consts["A3"] * s_bar
        ucl_disp = consts["B4"] * s_bar
        lcl_disp = consts["B3"] * s_bar
        disp_center = s_bar
        disp_values = tuple(std_devs)
        sigma_within = s_bar / consts["c4"]

    total_n = len(all_obs)
    sigma_overall = math.sqrt(sum((x - grand_mean) ** 2 for x in all_obs) / (total_n - 1))
    stability_ratio = (
        sigma_overall / sigma_within
        if sigma_within > 0.0
        else (1.0 if sigma_overall == 0.0 else math.inf)
    )

    ooc_primary = tuple(i + 1 for i, xb in enumerate(xbars) if xb > ucl_x or xb < lcl_x)
    ooc_dispersion = tuple(i + 1 for i, dv in enumerate(disp_values) if dv > ucl_disp or dv < lcl_disp)

    has_lsl = lsl is not None and math.isfinite(float(lsl))
    has_usl = usl is not None and math.isfinite(float(usl))
    cp: float | None = None
    cpk: float | None = None
    pp: float | None = None
    ppk: float | None = None

    if not has_lsl or not has_usl:
        verdict = "No Spec Limits"
    else:
        lsl_f = float(lsl)  # type: ignore[arg-type]
        usl_f = float(usl)  # type: ignore[arg-type]
        if usl_f <= lsl_f:
            verdict = "Invalid Spec Limits"
        else:
            if sigma_within > 0.0:
                cp = (usl_f - lsl_f) / (6.0 * sigma_within)
                cpk = min((usl_f - grand_mean) / (3.0 * sigma_within), (grand_mean - lsl_f) / (3.0 * sigma_within))
            else:
                cp = 0.0
                cpk = 0.0

            if sigma_overall > 0.0:
                pp = (usl_f - lsl_f) / (6.0 * sigma_overall)
                ppk = min((usl_f - grand_mean) / (3.0 * sigma_overall), (grand_mean - lsl_f) / (3.0 * sigma_overall))
            else:
                pp = 0.0
                ppk = 0.0

            verdict = "Capable" if cpk >= 1.33 else ("Marginal" if cpk >= 1.0 else "Not Capable")

    return SubgroupSPCResult(
        valid=True,
        error=None,
        chart_type=ct,
        subgroup_size=n,
        subgroup_count=k,
        grand_mean=grand_mean,
        r_bar=r_bar,
        s_bar=s_bar,
        disp_center=disp_center,
        ucl_x=ucl_x,
        lcl_x=lcl_x,
        ucl_disp=ucl_disp,
        lcl_disp=lcl_disp,
        sigma_within=sigma_within,
        sigma_overall=sigma_overall,
        stability_ratio=stability_ratio,
        cp=cp,
        cpk=cpk,
        pp=pp,
        ppk=ppk,
        verdict=verdict,
        xbars=tuple(xbars),
        ranges=tuple(ranges),
        std_devs=tuple(std_devs),
        disp_values=disp_values,
        ooc_primary=ooc_primary,
        ooc_dispersion=ooc_dispersion,
    )


@dataclass(frozen=True)
class OverallCapabilityResult:
    valid: bool
    mean: float
    sigma_overall: float
    pp: float | None
    ppk: float | None


def compute_overall_capability(
    values: Sequence[float],
    lsl: float | None = None,
    usl: float | None = None,
) -> OverallCapabilityResult:
    """Compute overall (long-term) sample sigma, Pp, and Ppk for Individuals datasets."""
    if len(values) < 2:
        return OverallCapabilityResult(valid=False, mean=0.0, sigma_overall=0.0, pp=None, ppk=None)
    vals = [float(v) for v in values]
    mean = sum(vals) / len(vals)
    sigma_overall = math.sqrt(sum((v - mean) ** 2 for v in vals) / (len(vals) - 1))

    if lsl is None or usl is None or not math.isfinite(float(lsl)) or not math.isfinite(float(usl)) or float(usl) <= float(lsl):
        return OverallCapabilityResult(valid=True, mean=mean, sigma_overall=sigma_overall, pp=None, ppk=None)

    lsl_f = float(lsl)
    usl_f = float(usl)
    if sigma_overall > 0.0:
        pp = (usl_f - lsl_f) / (6.0 * sigma_overall)
        ppk = min((usl_f - mean) / (3.0 * sigma_overall), (mean - lsl_f) / (3.0 * sigma_overall))
    else:
        pp = 0.0
        ppk = 0.0
    return OverallCapabilityResult(valid=True, mean=mean, sigma_overall=sigma_overall, pp=pp, ppk=ppk)


@dataclass(frozen=True)
class AttributeSPCPoint:
    index: int
    value: float
    size: float
    ucl: float
    lcl: float
    ooc: bool


@dataclass(frozen=True)
class AttributeSPCResult:
    valid: bool
    error: str | None = None
    chart_type: str = "p"
    center_line: float = 0.0
    avg_size: float = 0.0
    points: tuple[AttributeSPCPoint, ...] = ()
    out_of_control: tuple[int, ...] = ()


def compute_attribute_spc(
    chart_type: str,
    samples: Sequence[Mapping[str, Any]],
) -> AttributeSPCResult:
    """Compute p, np, c, or u attribute control chart limits with limit clamping and OOC flags."""
    ct = str(chart_type or "").strip().lower()
    if ct not in ("p", "np", "c", "u"):
        return AttributeSPCResult(valid=False, error=f"unsupported attribute chart_type: {chart_type}", chart_type=ct)
    if not samples or len(samples) < 2:
        return AttributeSPCResult(valid=False, error="at least 2 samples are required", chart_type=ct)

    parsed: list[tuple[float, float]] = []
    for idx, s in enumerate(samples):
        defects = float(s.get("defects", -1.0))
        raw_size = s.get("size", 1.0 if ct == "c" else 0.0)
        size = float(raw_size) if raw_size is not None else 0.0
        if not math.isfinite(defects) or defects < 0.0:
            return AttributeSPCResult(valid=False, error=f"sample {idx + 1}: defects must be non-negative", chart_type=ct)
        if ct in ("p", "np", "u") and (not math.isfinite(size) or size <= 0.0):
            return AttributeSPCResult(valid=False, error=f"sample {idx + 1}: size must be positive", chart_type=ct)
        if ct in ("p", "np") and defects > size:
            return AttributeSPCResult(valid=False, error="Defects cannot exceed sample size for p/np charts.", chart_type=ct)
        parsed.append((defects, size))

    if ct == "np":
        first_size = parsed[0][1]
        if any(abs(sz - first_size) > 1e-9 for _, sz in parsed):
            return AttributeSPCResult(valid=False, error="np-chart requires constant subgroup size.", chart_type=ct)

    total_defects = sum(d for d, _ in parsed)
    total_size = sum(sz for _, sz in parsed)
    avg_size = total_size / len(parsed)

    points: list[AttributeSPCPoint] = []
    if ct == "p":
        p_bar = total_defects / total_size
        center = p_bar
        for idx, (d, sz) in enumerate(parsed):
            val = d / sz
            sigma = math.sqrt(p_bar * (1.0 - p_bar) / sz)
            ucl = min(1.0, center + 3.0 * sigma)
            lcl = max(0.0, center - 3.0 * sigma)
            ooc = val > ucl or val < lcl
            points.append(AttributeSPCPoint(index=idx + 1, value=val, size=sz, ucl=ucl, lcl=lcl, ooc=ooc))
    elif ct == "np":
        n_const = parsed[0][1]
        p_bar = total_defects / total_size
        center = n_const * p_bar
        sigma = math.sqrt(n_const * p_bar * (1.0 - p_bar))
        ucl = min(n_const, center + 3.0 * sigma)
        lcl = max(0.0, center - 3.0 * sigma)
        for idx, (d, sz) in enumerate(parsed):
            ooc = d > ucl or d < lcl
            points.append(AttributeSPCPoint(index=idx + 1, value=d, size=sz, ucl=ucl, lcl=lcl, ooc=ooc))
    elif ct == "c":
        center = total_defects / len(parsed)
        sigma = math.sqrt(center)
        ucl = center + 3.0 * sigma
        lcl = max(0.0, center - 3.0 * sigma)
        for idx, (d, sz) in enumerate(parsed):
            ooc = d > ucl or d < lcl
            points.append(AttributeSPCPoint(index=idx + 1, value=d, size=sz, ucl=ucl, lcl=lcl, ooc=ooc))
    else:  # u
        u_bar = total_defects / total_size
        center = u_bar
        for idx, (d, sz) in enumerate(parsed):
            val = d / sz
            sigma = math.sqrt(u_bar / sz)
            ucl = center + 3.0 * sigma
            lcl = max(0.0, center - 3.0 * sigma)
            ooc = val > ucl or val < lcl
            points.append(AttributeSPCPoint(index=idx + 1, value=val, size=sz, ucl=ucl, lcl=lcl, ooc=ooc))

    ooc_indices = tuple(pt.index for pt in points if pt.ooc)
    return AttributeSPCResult(
        valid=True,
        error=None,
        chart_type=ct,
        center_line=center,
        avg_size=avg_size,
        points=tuple(points),
        out_of_control=ooc_indices,
    )


@dataclass(frozen=True)
class DefectParetoItem:
    type: str
    count: float
    pct: float
    cum_pct: float
    cost_impact: float
    vital_few: bool
    station: str = ""


@dataclass(frozen=True)
class DefectParetoResult:
    valid: bool
    total_defects: float
    total_cost: float
    top_type: str
    items: tuple[DefectParetoItem, ...]


def compute_defect_pareto(items: Sequence[Mapping[str, Any]]) -> DefectParetoResult:
    """Aggregate defect counts and COPQ by defect type, sorted descending with cumulative %."""
    if not items:
        return DefectParetoResult(valid=False, total_defects=0.0, total_cost=0.0, top_type="", items=())

    agg: dict[str, dict[str, Any]] = {}
    for it in items:
        dtype = str(it.get("type", "")).strip()
        count = max(0.0, float(it.get("count", 0.0)))
        if not dtype or count <= 0.0:
            continue
        unit_cost = max(0.0, float(it.get("unit_cost", it.get("unitCost", 0.0))))
        station = str(it.get("station", "")).strip()
        if dtype not in agg:
            agg[dtype] = {"count": 0.0, "cost": 0.0, "station": station}
        agg[dtype]["count"] += count
        agg[dtype]["cost"] += count * unit_cost
        if not agg[dtype]["station"] and station:
            agg[dtype]["station"] = station

    if not agg:
        return DefectParetoResult(valid=False, total_defects=0.0, total_cost=0.0, top_type="", items=())

    sorted_entries = sorted(agg.items(), key=lambda kv: (-kv[1]["count"], kv[0]))
    total_defects = sum(v["count"] for _, v in sorted_entries)
    total_cost = sum(v["cost"] for _, v in sorted_entries)

    rows: list[DefectParetoItem] = []
    running = 0.0
    for idx, (dtype, data) in enumerate(sorted_entries):
        cnt = data["count"]
        running += cnt
        pct = (cnt / total_defects) * 100.0 if total_defects > 0.0 else 0.0
        cum_pct = (running / total_defects) * 100.0 if total_defects > 0.0 else 0.0
        rows.append(
            DefectParetoItem(
                type=dtype,
                count=cnt,
                pct=pct,
                cum_pct=cum_pct,
                cost_impact=data["cost"],
                vital_few=(cum_pct <= 80.0 + 1e-9 or idx == 0),
                station=data["station"],
            )
        )

    return DefectParetoResult(
        valid=True,
        total_defects=total_defects,
        total_cost=total_cost,
        top_type=rows[0].type,
        items=tuple(rows),
    )


# ---------------------------------------------------------------------------
# 7. 2D Spatial Floorplan & Spaghetti Diagram Flow Analysis (R5)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class SpaghettiSegment:
    from_x: float
    from_y: float
    to_x: float
    to_y: float
    distance: float


@dataclass(frozen=True)
class SpaghettiPathResult:
    id: str
    flow_type: str
    label: str
    trips_per_shift: float
    distance_metric: str
    trip_distance: float
    shift_distance: float
    travel_min: float
    slp_cost: float
    ideal_shift_distance: float
    segments: tuple[SpaghettiSegment, ...]


@dataclass(frozen=True)
class SpaghettiFlowResult:
    valid: bool
    error: str | None = None
    path_results: tuple[SpaghettiPathResult, ...] = ()
    total_trip_distance: float = 0.0
    total_shift_distance: float = 0.0
    operator_distance: float = 0.0
    material_distance: float = 0.0
    forklift_distance: float = 0.0
    total_travel_min: float = 0.0
    total_slp_score: float = 0.0
    ideal_min_distance: float = 0.0
    flow_waste_distance: float = 0.0
    flow_waste_pct: float = 0.0


def compute_spaghetti_flow(
    stations: Sequence[Mapping[str, Any]],
    paths: Sequence[Mapping[str, Any]],
    walk_speed_mps: float = 1.2,
    forklift_speed_mps: float = 2.0,
    cost_per_meter: float = 1.0,
    baseline_ideal_dist: float | None = None,
) -> SpaghettiFlowResult:
    """Compute 2D Euclidean/rectilinear spaghetti distances, travel time, SLP cost, and flow waste."""
    if not paths:
        return SpaghettiFlowResult(valid=False, error="paths must not be empty")

    station_coords: dict[str, tuple[float, float]] = {}
    for st in stations or ():
        sid = str(st.get("id", "")).strip()
        if sid:
            station_coords[sid] = (float(st.get("x", 0.0)), float(st.get("y", 0.0)))

    walk_spd = max(0.01, float(walk_speed_mps))
    fork_spd = max(0.01, float(forklift_speed_mps))
    cpm = max(0.0, float(cost_per_meter))

    path_results: list[SpaghettiPathResult] = []
    total_trip = 0.0
    total_shift = 0.0
    op_dist = 0.0
    mat_dist = 0.0
    fork_dist = 0.0
    total_travel_min = 0.0
    total_slp = 0.0
    computed_ideal = 0.0

    for idx, p in enumerate(paths):
        pid = str(p.get("id", f"P{idx + 1}")).strip()
        ftype = str(p.get("flow_type", p.get("flowType", "operator"))).strip().lower()
        if ftype not in ("operator", "material", "forklift"):
            ftype = "operator"
        label = str(p.get("label", pid)).strip()
        trips = max(0.0, float(p.get("trips_per_shift", p.get("tripsPerShift", 1.0))))
        metric = str(p.get("distance_metric", p.get("distanceMetric", "euclidean"))).strip().lower()
        if metric not in ("euclidean", "rectilinear"):
            metric = "euclidean"

        raw_wps = p.get("waypoints", ())
        resolved_wps: list[tuple[float, float]] = []
        for wp in raw_wps:
            sid = wp.get("station_id", wp.get("stationId"))
            if sid is not None and str(sid).strip() != "":
                sid_str = str(sid).strip()
                if sid_str not in station_coords:
                    return SpaghettiFlowResult(valid=False, error=f"unknown stationId '{sid_str}' in path '{pid}'")
                resolved_wps.append(station_coords[sid_str])
            else:
                if wp.get("x") is None or wp.get("y") is None:
                    return SpaghettiFlowResult(valid=False, error=f"waypoint missing coordinates in path '{pid}'")
                resolved_wps.append((float(wp["x"]), float(wp["y"])))

        segments: list[SpaghettiSegment] = []
        trip_dist = 0.0
        for i in range(1, len(resolved_wps)):
            x1, y1 = resolved_wps[i - 1]
            x2, y2 = resolved_wps[i]
            if metric == "rectilinear":
                seg_dist = abs(x2 - x1) + abs(y2 - y1)
            else:
                seg_dist = math.hypot(x2 - x1, y2 - y1)
            trip_dist += seg_dist
            segments.append(SpaghettiSegment(from_x=x1, from_y=y1, to_x=x2, to_y=y2, distance=seg_dist))

        shift_dist = trip_dist * trips
        speed = fork_spd if ftype == "forklift" else walk_spd
        travel_min = (shift_dist / speed) / 60.0
        slp_cost = shift_dist * cpm

        if len(resolved_wps) >= 2:
            fx, fy = resolved_wps[0]
            lx, ly = resolved_wps[-1]
            ideal_path_dist = math.hypot(lx - fx, ly - fy) * trips
        else:
            ideal_path_dist = 0.0

        total_trip += trip_dist
        total_shift += shift_dist
        if ftype == "operator":
            op_dist += shift_dist
        elif ftype == "material":
            mat_dist += shift_dist
        else:
            fork_dist += shift_dist
        total_travel_min += travel_min
        total_slp += slp_cost
        computed_ideal += ideal_path_dist

        path_results.append(
            SpaghettiPathResult(
                id=pid,
                flow_type=ftype,
                label=label,
                trips_per_shift=trips,
                distance_metric=metric,
                trip_distance=trip_dist,
                shift_distance=shift_dist,
                travel_min=travel_min,
                slp_cost=slp_cost,
                ideal_shift_distance=ideal_path_dist,
                segments=tuple(segments),
            )
        )

    ideal_min_distance = (
        max(0.0, float(baseline_ideal_dist))
        if baseline_ideal_dist is not None and math.isfinite(float(baseline_ideal_dist))
        else computed_ideal
    )
    flow_waste_distance = max(0.0, total_shift - ideal_min_distance)
    flow_waste_pct = (flow_waste_distance / total_shift) * 100.0 if total_shift > 0.0 else 0.0

    return SpaghettiFlowResult(
        valid=True,
        error=None,
        path_results=tuple(path_results),
        total_trip_distance=total_trip,
        total_shift_distance=total_shift,
        operator_distance=op_dist,
        material_distance=mat_dist,
        forklift_distance=fork_dist,
        total_travel_min=total_travel_min,
        total_slp_score=total_slp,
        ideal_min_distance=ideal_min_distance,
        flow_waste_distance=flow_waste_distance,
        flow_waste_pct=flow_waste_pct,
    )
