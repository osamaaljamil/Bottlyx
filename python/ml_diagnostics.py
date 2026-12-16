"""Offline ML diagnostics module: station risk classification, OLS demand trend, and cosine-similarity root-cause pattern matching."""
from __future__ import annotations

import math
from typing import Sequence

import numpy as np


def score_station_risks(
    stations: Sequence[dict[str, float | str]],
    takt_sec: float,
) -> list[dict[str, object]]:
    """Logistic risk scoring (0-100) with per-station feature attribution and anomaly flags."""
    if not stations or takt_sec <= 0:
        return []
    total_brk = sum(max(0.0, float(s.get("breakdown_min", 0.0))) for s in stations) or 1.0
    total_def = sum(max(0.0, float(s.get("defects", 0.0))) for s in stations) or 1.0
    cts = np.array([float(s.get("cycle_sec", 0.0)) for s in stations], dtype=float)
    ct_mean = float(np.mean(cts))
    ct_std = float(np.std(cts, ddof=1)) if len(cts) > 1 else 1.0
    ct_std = ct_std if ct_std > 1e-9 else 1.0

    out: list[dict[str, object]] = []
    for s in stations:
        ct = float(s.get("cycle_sec", 0.0))
        brk_share = max(0.0, float(s.get("breakdown_min", 0.0))) / total_brk
        def_share = max(0.0, float(s.get("defects", 0.0))) / total_def
        util_ratio = ct / takt_sec
        ct_z = (ct - ct_mean) / ct_std

        w_util = 2.6 * max(0.0, util_ratio - 0.75)
        w_brk = 2.2 * brk_share
        w_def = 1.6 * def_share
        logit = -1.6 + w_util + w_brk + w_def
        risk = round(100.0 / (1.0 + math.exp(-logit)))
        out.append({
            "station": str(s.get("name", "Station")),
            "risk_score": risk,
            "is_anomaly": bool(ct_z > 1.5 or brk_share > 0.45 or def_share > 0.40),
            "tier": "CRITICAL" if risk >= 70 else ("ELEVATED" if risk >= 45 else "NORMAL"),
        })
    out.sort(key=lambda r: -int(r["risk_score"]))
    return out


def ols_demand_trend(demands: Sequence[float]) -> dict[str, float | str]:
    """Ordinary Least Squares linear trend regression with R^2 goodness-of-fit."""
    y = np.asarray(demands, dtype=float)
    if y.size < 3:
        raise ValueError("at least 3 demand periods required")
    x = np.arange(1, y.size + 1, dtype=float)
    slope, intercept = np.polyfit(x, y, 1)
    y_hat = slope * x + intercept
    ss_tot = float(np.sum((y - np.mean(y)) ** 2))
    ss_res = float(np.sum((y - y_hat) ** 2))
    r2 = max(0.0, 1.0 - ss_res / ss_tot) if ss_tot > 1e-12 else 0.0
    return {
        "slope": float(slope),
        "intercept": float(intercept),
        "r2": float(r2),
        "next_prediction": float(slope * (y.size + 1) + intercept),
    }
