from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Literal

import pandas as pd

OEEConvention = Literal["tpm", "strict"]


@dataclass(frozen=True)
class StationOEEResult:
    station_id: str
    oee_convention: str
    planned_time_min: float
    run_time_min: float
    operating_time_min: float
    downtime_min: float
    availability: float
    performance: float
    quality: float
    oee: float
    good_units: int
    scrap_units: int
    micro_stop_min: float
    slow_cycle_min: float
    major_breakdown_min: float
    changeover_min: float
    idle_starved_min: float
    unlogged_gap_min: float
    lost_margin_cost: float
    slow_cycle_loss_cost: float
    idle_labor_cost: float
    scrap_loss_cost: float
    emergency_parts_cost: float
    total_loss_cost: float
    true_downtime_cost_per_hr: float

    def to_dict(self) -> dict[str, object]:
        return asdict(self)


def compute_station_oee_and_cost(
    df: pd.DataFrame,
    *,
    planned_shift_sec: float | None = None,
    convention: OEEConvention = "tpm",
) -> list[StationOEEResult]:
    """Compute ISO 22400 OEE loss tree, micro-stop vs slow-cycle split, and financial cost.

    Conventions:
    - ``"tpm"`` (default): Long stops (breakdowns, changeovers, idle, unlogged gaps) reduce
      Availability; micro-stops and slow cycles both sit inside Performance Loss and are
      reported separately as ``micro_stop_min`` and ``slow_cycle_min``.
    - ``"strict"``: All non-RUN time (including micro-stops) reduces Availability;
      Performance Loss isolates pure ``slow_cycle_min``.
    """
    if convention not in ("tpm", "strict"):
        raise ValueError(f"Unsupported OEE convention: {convention!r}. Use 'tpm' or 'strict'.")

    results: list[StationOEEResult] = []

    for station_id, group in df.groupby("station_id", sort=True):
        observed_total_sec = float(group["duration_sec"].sum())
        planned_sec = float(planned_shift_sec) if planned_shift_sec is not None else observed_total_sec
        if planned_sec <= 0:
            raise ValueError(f"Station {station_id} has non-positive planned time.")

        run_sec = float(group.loc[group["loss_category"] == "PRODUCTION", "duration_sec"].sum())
        micro_sec = float(group.loc[group["loss_category"] == "MICRO_STOP", "duration_sec"].sum())

        # Total non-running time (for financial loss accounting)
        total_stop_sec = max(planned_sec - run_sec, 0.0)

        # Operating time depends on OEE reporting convention
        if convention == "tpm":
            operating_sec = min(run_sec + micro_sec, planned_sec)
        else:
            operating_sec = run_sec

        good_units = int(group["good_units"].sum())
        scrap_units = int(group["scrap_units"].sum())
        total_units = good_units + scrap_units

        ideal_ct_sec = float(group["ideal_cycle_time_sec"].iloc[0])
        hourly_labor = float(group["hourly_labor_cost"].mean())
        unit_margin = float(group["unit_margin"].mean())
        emergency_parts = float(group["emergency_parts_cost"].sum())

        ideal_prod_sec = total_units * ideal_ct_sec
        slow_cycle_sec = max(run_sec - ideal_prod_sec, 0.0)

        availability = min(operating_sec / planned_sec, 1.0)
        if operating_sec > 0:
            performance = min(ideal_prod_sec / operating_sec, 1.0)
        else:
            performance = 0.0

        quality = (good_units / total_units) if total_units > 0 else 1.0
        oee = availability * performance * quality

        def _cat_min(cat: str) -> float:
            return round(float(group.loc[group["loss_category"] == cat, "duration_sec"].sum()) / 60.0, 2)

        lost_units_from_downtime = total_stop_sec / ideal_ct_sec
        lost_margin_cost = lost_units_from_downtime * unit_margin
        slow_cycle_loss_cost = (slow_cycle_sec / ideal_ct_sec) * unit_margin
        idle_labor_cost = (total_stop_sec / 3600.0) * hourly_labor
        scrap_loss_cost = scrap_units * unit_margin
        total_loss_cost = lost_margin_cost + idle_labor_cost + scrap_loss_cost + emergency_parts

        downtime_hr = total_stop_sec / 3600.0
        true_downtime_cost_per_hr = (
            (lost_margin_cost + idle_labor_cost + emergency_parts) / downtime_hr if downtime_hr > 0 else 0.0
        )

        results.append(
            StationOEEResult(
                station_id=str(station_id),
                oee_convention=convention,
                planned_time_min=round(planned_sec / 60.0, 2),
                run_time_min=round(run_sec / 60.0, 2),
                operating_time_min=round(operating_sec / 60.0, 2),
                downtime_min=round(total_stop_sec / 60.0, 2),
                availability=round(availability, 4),
                performance=round(performance, 4),
                quality=round(quality, 4),
                oee=round(oee, 4),
                good_units=good_units,
                scrap_units=scrap_units,
                micro_stop_min=_cat_min("MICRO_STOP"),
                slow_cycle_min=round(slow_cycle_sec / 60.0, 2),
                major_breakdown_min=_cat_min("MAJOR_BREAKDOWN"),
                changeover_min=_cat_min("CHANGEOVER"),
                idle_starved_min=_cat_min("IDLE_STARVED"),
                unlogged_gap_min=_cat_min("UNLOGGED_GAP"),
                lost_margin_cost=round(lost_margin_cost, 2),
                slow_cycle_loss_cost=round(slow_cycle_loss_cost, 2),
                idle_labor_cost=round(idle_labor_cost, 2),
                scrap_loss_cost=round(scrap_loss_cost, 2),
                emergency_parts_cost=round(emergency_parts, 2),
                total_loss_cost=round(total_loss_cost, 2),
                true_downtime_cost_per_hr=round(true_downtime_cost_per_hr, 2),
            )
        )

    return results
