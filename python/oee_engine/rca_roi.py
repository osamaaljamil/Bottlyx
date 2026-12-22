from __future__ import annotations

from dataclasses import asdict, dataclass

import numpy as np
import pandas as pd

from .oee_cost import StationOEEResult


@dataclass(frozen=True)
class ReasonParetoItem:
    reason_code: str
    loss_category: str
    event_count: int
    total_minutes: float
    lost_margin_cost: float
    idle_labor_cost: float
    emergency_parts_cost: float
    total_dollar_impact: float
    share_pct: float
    cumulative_pct: float

    def to_dict(self) -> dict[str, object]:
        return asdict(self)


@dataclass(frozen=True)
class RecoveryScenario:
    action_name: str
    target_scope: str
    reduction_pct: float
    minutes_saved_per_shift: float
    oee_gain_points: float
    monthly_hours_recovered: float
    monthly_cash_recovered: float

    def to_dict(self) -> dict[str, object]:
        return asdict(self)


@dataclass(frozen=True)
class StationSPCDrift:
    station_id: str
    run_intervals: int
    mean_perf_ratio: float
    sigma_est: float
    ucl: float
    lcl: float
    rule1_out_of_control_count: int
    rule2_shift_detected: bool
    status: str

    def to_dict(self) -> dict[str, object]:
        return asdict(self)


def compute_reason_pareto(df: pd.DataFrame) -> list[ReasonParetoItem]:
    """Rank all downtime/loss reason codes by total financial impact (80/20 Pareto)."""
    losses = df[df["loss_category"] != "PRODUCTION"].copy()
    if losses.empty:
        return []

    losses["lost_margin"] = (losses["duration_sec"] / losses["ideal_cycle_time_sec"]) * losses["unit_margin"]
    losses["idle_labor"] = (losses["duration_sec"] / 3600.0) * losses["hourly_labor_cost"]
    losses["dollar_impact"] = losses["lost_margin"] + losses["idle_labor"] + losses["emergency_parts_cost"]

    grouped = (
        losses.groupby(["reason_code", "loss_category"], as_index=False)
        .agg(
            event_count=("duration_sec", "count"),
            total_sec=("duration_sec", "sum"),
            lost_margin_cost=("lost_margin", "sum"),
            idle_labor_cost=("idle_labor", "sum"),
            emergency_parts_cost=("emergency_parts_cost", "sum"),
            total_dollar_impact=("dollar_impact", "sum"),
        )
        .sort_values(["total_dollar_impact", "total_sec"], ascending=[False, False])
        .reset_index(drop=True)
    )

    grand_total = float(grouped["total_dollar_impact"].sum())
    items: list[ReasonParetoItem] = []
    cum_pct = 0.0

    for _, row in grouped.iterrows():
        impact = float(row["total_dollar_impact"])
        share = (impact / grand_total * 100.0) if grand_total > 0 else 0.0
        cum_pct = min(cum_pct + share, 100.0)
        items.append(
            ReasonParetoItem(
                reason_code=str(row["reason_code"]),
                loss_category=str(row["loss_category"]),
                event_count=int(row["event_count"]),
                total_minutes=round(float(row["total_sec"]) / 60.0, 2),
                lost_margin_cost=round(float(row["lost_margin_cost"]), 2),
                idle_labor_cost=round(float(row["idle_labor_cost"]), 2),
                emergency_parts_cost=round(float(row["emergency_parts_cost"]), 2),
                total_dollar_impact=round(impact, 2),
                share_pct=round(share, 1),
                cumulative_pct=round(cum_pct, 1),
            )
        )

    return items


def compute_recovery_scenarios(
    station_results: list[StationOEEResult],
    pareto_items: list[ReasonParetoItem],
    *,
    shifts_per_month: int = 42,
) -> list[RecoveryScenario]:
    """Estimate monthly cash and OEE recovery for top actionable levers."""
    if not station_results or not pareto_items:
        return []

    bottleneck = min(station_results, key=lambda r: r.oee)
    planned_min = bottleneck.planned_time_min
    scenarios: list[RecoveryScenario] = []

    # 1. Top Micro-Stop Fix (70% reduction)
    top_micro = next((p for p in pareto_items if p.loss_category == "MICRO_STOP"), None)
    if top_micro is not None:
        red = 0.70
        mins_saved = top_micro.total_minutes * red
        oee_gain = (mins_saved / planned_min) * bottleneck.quality * 100.0 if planned_min > 0 else 0.0
        scenarios.append(
            RecoveryScenario(
                action_name=f"Eliminate Top Micro-Stop ({top_micro.reason_code})",
                target_scope="Micro-Stop / Handling Fix",
                reduction_pct=70.0,
                minutes_saved_per_shift=round(mins_saved, 2),
                oee_gain_points=round(oee_gain, 2),
                monthly_hours_recovered=round((mins_saved * shifts_per_month) / 60.0, 1),
                monthly_cash_recovered=round(top_micro.total_dollar_impact * red * shifts_per_month, 2),
            )
        )

    # 2. SMED Changeover Reduction (40% reduction across changeovers)
    changeovers = [p for p in pareto_items if p.loss_category == "CHANGEOVER"]
    if changeovers:
        red = 0.40
        total_co_min = sum(p.total_minutes for p in changeovers)
        total_co_dollars = sum(p.total_dollar_impact for p in changeovers)
        mins_saved = total_co_min * red
        oee_gain = (mins_saved / planned_min) * bottleneck.quality * 100.0 if planned_min > 0 else 0.0
        scenarios.append(
            RecoveryScenario(
                action_name="SMED Internal-to-External Changeover Reduction",
                target_scope=", ".join(p.reason_code for p in changeovers[:2]),
                reduction_pct=40.0,
                minutes_saved_per_shift=round(mins_saved, 2),
                oee_gain_points=round(oee_gain, 2),
                monthly_hours_recovered=round((mins_saved * shifts_per_month) / 60.0, 1),
                monthly_cash_recovered=round(total_co_dollars * red * shifts_per_month, 2),
            )
        )

    # 3. Condition-Based PM on Top Major Breakdown (50% downtime + 100% emergency parts premium eliminated)
    top_brk = next((p for p in pareto_items if p.loss_category == "MAJOR_BREAKDOWN"), None)
    if top_brk is not None:
        red = 0.50
        mins_saved = top_brk.total_minutes * red
        oee_gain = (mins_saved / planned_min) * bottleneck.quality * 100.0 if planned_min > 0 else 0.0
        shift_savings = (top_brk.lost_margin_cost + top_brk.idle_labor_cost) * red + top_brk.emergency_parts_cost * 0.35
        scenarios.append(
            RecoveryScenario(
                action_name=f"Preventive Maintenance on {top_brk.reason_code}",
                target_scope="Major Breakdown / PM Shift",
                reduction_pct=50.0,
                minutes_saved_per_shift=round(mins_saved, 2),
                oee_gain_points=round(oee_gain, 2),
                monthly_hours_recovered=round((mins_saved * shifts_per_month) / 60.0, 1),
                monthly_cash_recovered=round(shift_savings * shifts_per_month, 2),
            )
        )

    # 4. Close Unlogged Time Gaps (100% visibility audit)
    gaps = [p for p in pareto_items if p.loss_category == "UNLOGGED_GAP"]
    if gaps:
        total_gap_min = sum(p.total_minutes for p in gaps)
        total_gap_dollars = sum(p.total_dollar_impact for p in gaps)
        oee_gain = (total_gap_min * 0.5 / planned_min) * bottleneck.quality * 100.0 if planned_min > 0 else 0.0
        scenarios.append(
            RecoveryScenario(
                action_name="Eliminate Unlogged Shift Gaps (50% Recovery After Logging)",
                target_scope="Automated Timestamp Capture",
                reduction_pct=50.0,
                minutes_saved_per_shift=round(total_gap_min * 0.5, 2),
                oee_gain_points=round(oee_gain, 2),
                monthly_hours_recovered=round((total_gap_min * 0.5 * shifts_per_month) / 60.0, 1),
                monthly_cash_recovered=round(total_gap_dollars * 0.5 * shifts_per_month, 2),
            )
        )

    return sorted(scenarios, key=lambda s: s.monthly_cash_recovered, reverse=True)


def run_spc_cycle_drift_check(df: pd.DataFrame) -> list[StationSPCDrift]:
    """Run Individuals (X-mR) SPC + Nelson Rules 1 & 2 on per-interval performance ratio."""
    runs = df[(df["loss_category"] == "PRODUCTION") & (df["duration_sec"] > 0)].copy()
    if runs.empty:
        return []

    runs["total_units"] = runs["good_units"] + runs["scrap_units"]
    runs["perf_ratio"] = (runs["total_units"] * runs["ideal_cycle_time_sec"]) / runs["duration_sec"]

    diagnostics: list[StationSPCDrift] = []
    for station_id, group in runs.groupby("station_id", sort=True):
        vals = group["perf_ratio"].to_numpy(dtype=float)
        n = len(vals)
        mean_val = float(np.mean(vals))
        if n >= 2:
            mr_bar = float(np.mean(np.abs(np.diff(vals))))
            sigma = mr_bar / 1.128  # d2 constant for moving range of n=2
        else:
            sigma = 0.0

        ucl = mean_val + 3.0 * sigma
        lcl = max(mean_val - 3.0 * sigma, 0.0)

        if sigma > 1e-9:
            rule1_count = int(np.sum((vals > ucl) | (vals < lcl)))
        else:
            rule1_count = 0

        # Nelson Rule 2: 7 or more consecutive points strictly above or below center line
        rule2 = False
        if n >= 7 and sigma > 1e-9:
            signs = np.sign(vals - mean_val)
            streak = 1
            for idx in range(1, n):
                if signs[idx] != 0 and signs[idx] == signs[idx - 1]:
                    streak += 1
                    if streak >= 7:
                        rule2 = True
                        break
                else:
                    streak = 1

        if rule1_count > 0 or rule2:
            status = "DRIFT_OR_SPECIAL_CAUSE"
        elif n < 5:
            status = "INSUFFICIENT_RUN_SAMPLES"
        else:
            status = "IN_CONTROL"

        diagnostics.append(
            StationSPCDrift(
                station_id=str(station_id),
                run_intervals=n,
                mean_perf_ratio=round(mean_val, 4),
                sigma_est=round(sigma, 4),
                ucl=round(ucl, 4),
                lcl=round(lcl, 4),
                rule1_out_of_control_count=rule1_count,
                rule2_shift_detected=rule2,
                status=status,
            )
        )

    return diagnostics
