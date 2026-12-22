from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import pandas as pd

REQUIRED_COLUMNS: tuple[str, ...] = (
    "timestamp",
    "station_id",
    "state",
    "duration_sec",
    "reason_code",
    "ideal_cycle_time_sec",
    "good_units",
    "scrap_units",
    "hourly_labor_cost",
    "unit_margin",
    "emergency_parts_cost",
)

VALID_STATES: frozenset[str] = frozenset({"RUN", "STOP", "IDLE", "CHANGEOVER"})


@dataclass(frozen=True)
class IngestionSummary:
    source_path: str
    raw_row_count: int
    normalized_row_count: int
    station_count: int
    unlogged_gap_count: int
    unlogged_gap_minutes: float
    micro_stop_count: int
    micro_stop_minutes: float


def _classify_loss_category(state: str, duration_sec: float, micro_stop_threshold_sec: float) -> str:
    if state == "RUN":
        return "PRODUCTION"
    if state == "STOP":
        return "MICRO_STOP" if duration_sec < micro_stop_threshold_sec else "MAJOR_BREAKDOWN"
    if state == "CHANGEOVER":
        return "CHANGEOVER"
    if state == "IDLE":
        return "IDLE_STARVED"
    if state == "UNLOGGED_GAP":
        return "UNLOGGED_GAP"
    raise ValueError(f"Unsupported operational state: {state!r}")


def load_shift_log(
    csv_path: str | Path,
    *,
    micro_stop_threshold_sec: float = 120.0,
    gap_tolerance_sec: float = 5.0,
) -> tuple[pd.DataFrame, IngestionSummary]:
    """Load, validate, normalize, and gap-audit a shop-floor shift log CSV.

    Detects unlogged timestamp gaps between consecutive events on each station
    and inserts explicit ``UNLOGGED_GAP`` rows so hidden downtime is captured
    in Availability and cost calculations.
    """
    path = Path(csv_path)
    if not path.exists():
        raise FileNotFoundError(f"Shift log not found: {path}")

    df = pd.read_csv(path)
    raw_count = len(df)

    missing_cols = [col for col in REQUIRED_COLUMNS if col not in df.columns]
    if missing_cols:
        raise ValueError(f"Missing required columns: {', '.join(missing_cols)}")

    if df.empty:
        raise ValueError("Shift log CSV contains no rows.")

    df = df.copy()
    df["station_id"] = df["station_id"].astype(str).str.strip()
    df["state"] = df["state"].astype(str).str.strip().str.upper()
    df["reason_code"] = df["reason_code"].fillna("UNSPECIFIED").astype(str).str.strip().str.upper()

    invalid_states = sorted(set(df["state"]) - VALID_STATES)
    if invalid_states:
        raise ValueError(f"Invalid state values: {', '.join(invalid_states)}")

    df["timestamp"] = pd.to_datetime(df["timestamp"], errors="raise")

    numeric_cols = [
        "duration_sec",
        "ideal_cycle_time_sec",
        "good_units",
        "scrap_units",
        "hourly_labor_cost",
        "unit_margin",
        "emergency_parts_cost",
    ]
    for col in numeric_cols:
        df[col] = pd.to_numeric(df[col], errors="raise")

    if (df["duration_sec"] < 0).any():
        raise ValueError("duration_sec cannot contain negative values.")
    if (df["ideal_cycle_time_sec"] <= 0).any():
        raise ValueError("ideal_cycle_time_sec must be strictly positive.")
    if (df["good_units"] < 0).any() or (df["scrap_units"] < 0).any():
        raise ValueError("good_units and scrap_units cannot be negative.")

    df = df.sort_values(["station_id", "timestamp"], kind="mergesort").reset_index(drop=True)

    # Detect unlogged gaps per station and synthesize explicit UNLOGGED_GAP intervals.
    gap_rows: list[dict[str, object]] = []
    for station_id, group in df.groupby("station_id", sort=False):
        group = group.reset_index(drop=True)
        for idx in range(len(group) - 1):
            curr = group.iloc[idx]
            nxt = group.iloc[idx + 1]
            expected_next = curr["timestamp"] + pd.to_timedelta(float(curr["duration_sec"]), unit="s")
            gap_sec = (nxt["timestamp"] - expected_next).total_seconds()
            if gap_sec > gap_tolerance_sec:
                gap_rows.append(
                    {
                        "timestamp": expected_next,
                        "station_id": station_id,
                        "state": "UNLOGGED_GAP",
                        "duration_sec": float(gap_sec),
                        "reason_code": "UNLOGGED_TIME_GAP",
                        "ideal_cycle_time_sec": float(curr["ideal_cycle_time_sec"]),
                        "good_units": 0,
                        "scrap_units": 0,
                        "hourly_labor_cost": float(curr["hourly_labor_cost"]),
                        "unit_margin": float(curr["unit_margin"]),
                        "emergency_parts_cost": 0.0,
                    }
                )

    if gap_rows:
        df = pd.concat([df, pd.DataFrame(gap_rows)], ignore_index=True)
        df = df.sort_values(["station_id", "timestamp"], kind="mergesort").reset_index(drop=True)

    df["loss_category"] = [
        _classify_loss_category(state, float(dur), micro_stop_threshold_sec)
        for state, dur in zip(df["state"], df["duration_sec"])
    ]

    gap_mask = df["loss_category"] == "UNLOGGED_GAP"
    micro_mask = df["loss_category"] == "MICRO_STOP"

    summary = IngestionSummary(
        source_path=str(path),
        raw_row_count=raw_count,
        normalized_row_count=len(df),
        station_count=int(df["station_id"].nunique()),
        unlogged_gap_count=int(gap_mask.sum()),
        unlogged_gap_minutes=round(float(df.loc[gap_mask, "duration_sec"].sum()) / 60.0, 2),
        micro_stop_count=int(micro_mask.sum()),
        micro_stop_minutes=round(float(df.loc[micro_mask, "duration_sec"].sum()) / 60.0, 2),
    )
    return df, summary
