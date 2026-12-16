"""Remaining quantitative IPE 30-Skill Roadmap modules (Skills 03, 04, 05, 11, 12, 18, 20, 25, 26, 28, 29, 30)."""
from __future__ import annotations

import math
from typing import Sequence

import numpy as np
from scipy.optimize import linprog


def solve_transportation_lp(
    supply: Sequence[float],
    demand: Sequence[float],
    cost_matrix: Sequence[Sequence[float]],
) -> dict[str, object]:
    """Skill 03: Minimum-cost transportation LP via scipy.optimize.linprog (HiGHS)."""
    m, n = len(supply), len(demand)
    c = np.asarray(cost_matrix, dtype=float).reshape(m * n)

    # Supply constraints: sum_j x_ij <= supply_i
    A_ub = np.zeros((m, m * n))
    for i in range(m):
        A_ub[i, i * n : (i + 1) * n] = 1.0
    b_ub = np.asarray(supply, dtype=float)

    # Demand constraints: sum_i x_ij == demand_j
    A_eq = np.zeros((n, m * n))
    for j in range(n):
        for i in range(m):
            A_eq[j, i * n + j] = 1.0
    b_eq = np.asarray(demand, dtype=float)

    res = linprog(c, A_ub=A_ub, b_ub=b_ub, A_eq=A_eq, b_eq=b_eq, bounds=(0, None), method="highs")
    if not res.success:
        raise ValueError(f"Transportation LP infeasible: {res.message}")
    return {"min_cost": float(res.fun), "shipments": res.x.reshape(m, n).tolist()}


def compute_sam(total_tmu: float, pfd_pct: float = 15.0, shift_hours: float = 8.0, line_eff_pct: float = 85.0) -> dict[str, float]:
    """Skill 05: GSD/MTM TMU conversion (1 TMU = 0.036 s) to SAM and shift target."""
    basic_min = (total_tmu * 0.036) / 60.0
    sam = basic_min * (1.0 + pfd_pct / 100.0)
    return {
        "basic_min": basic_min,
        "sam": sam,
        "hourly_target_100": 60.0 / sam,
        "shift_target_at_eff": ((shift_hours * 60.0) / sam) * (line_eff_pct / 100.0),
    }


def compute_capex_dcf(capex: float, annual_cf: float, years: int = 5, discount_rate: float = 0.12) -> dict[str, float | bool]:
    """Skill 18: CapEx DCF model computing NPV, IRR, and Simple Payback."""
    def _npv(r: float) -> float:
        return -capex + sum(annual_cf / ((1.0 + r) ** t) for t in range(1, years + 1))

    npv = _npv(discount_rate)
    lo, hi = -0.5, 5.0
    for _ in range(60):
        mid = (lo + hi) / 2.0
        if _npv(mid) > 0:
            lo = mid
        else:
            hi = mid
    irr_pct = ((lo + hi) / 2.0) * 100.0
    return {"npv": npv, "irr_pct": irr_pct, "simple_payback": capex / annual_cf, "approved": npv > 0}


def compute_johnsons_rule(jobs: Sequence[tuple[str, float, float]]) -> dict[str, object]:
    """Skill 25: Johnson's Rule optimal 2-machine flow-shop sequence and makespan."""
    rem = list(jobs)
    front: list[tuple[str, float, float]] = []
    back: list[tuple[str, float, float]] = []
    while rem:
        best_i = 0
        best_v = math.inf
        on_m1 = True
        for i, (_jid, m1, m2) in enumerate(rem):
            if m1 < best_v:
                best_v, best_i, on_m1 = m1, i, True
            if m2 < best_v:
                best_v, best_i, on_m1 = m2, i, False
        picked = rem.pop(best_i)
        if on_m1:
            front.append(picked)
        else:
            back.insert(0, picked)
    seq = front + back
    m1_end = 0.0
    m2_end = 0.0
    m2_idle = 0.0
    for _jid, m1, m2 in seq:
        m1_end += m1
        if m1_end > m2_end:
            m2_idle += m1_end - m2_end
            m2_end = m1_end
        m2_end += m2
    return {"sequence": [j[0] for j in seq], "makespan": m2_end, "m2_idle": m2_idle}


def compute_cost_variance_and_make_buy(
    units: int,
    std_qty_per_unit: float,
    std_price: float,
    actual_qty: float,
    actual_price: float,
    buy_price: float,
    in_house_fixed: float,
    in_house_var: float,
) -> dict[str, float]:
    """Skill 29: Direct Material Price/Usage Variances and Make-or-Buy break-even Q*."""
    sq = units * std_qty_per_unit
    mpv = actual_qty * (actual_price - std_price)
    muv = std_price * (actual_qty - sq)
    q_star = in_house_fixed / (buy_price - in_house_var)
    return {"mpv": mpv, "muv": muv, "break_even_qty": q_star}


def compute_niosh(load_kg: float, H: float, V: float, D: float, A: float, FM: float, CM: float = 1.0) -> dict[str, object]:
    """Skill 30: NIOSH Lifting Equation (RWL, Lifting Index, lowest multiplier)."""
    hm = min(1.0, 25.0 / H)
    vm = max(0.0, 1.0 - 0.003 * abs(V - 75.0))
    dm = min(1.0, 0.82 + 4.5 / max(25.0, D))
    am = max(0.0, 1.0 - 0.0032 * A)
    rwl = 23.0 * hm * vm * dm * am * FM * CM
    li = load_kg / rwl
    risk = "Safe" if li <= 1.0 else ("Elevated Risk" if li <= 3.0 else "High Injury Risk")
    mults = {"HM": hm, "VM": vm, "DM": dm, "AM": am, "FM": FM, "CM": CM}
    lowest = min(mults, key=mults.get)  # type: ignore[arg-type]
    return {"rwl": rwl, "li": li, "risk": risk, "lowest_multiplier": lowest}
