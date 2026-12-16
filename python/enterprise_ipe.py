"""Enterprise IPE modules: FMEA risk ranking, SPC (Cp/Cpk), Holt forecasting, statistical safety stock, and financial damage control."""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Sequence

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
