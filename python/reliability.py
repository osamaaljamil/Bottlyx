"""Weibull 2-parameter reliability analysis, system reliability, and probability plotting."""
from __future__ import annotations

import math
from pathlib import Path
from typing import Sequence

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from scipy.special import gamma
from scipy.stats import weibull_min


def fit_weibull_2p(data: Sequence[float]) -> tuple[float, float]:
    """Fit a 2-parameter Weibull distribution (floc=0) and return (beta, eta)."""
    arr = np.asarray(data, dtype=float)
    if arr.size < 2:
        raise ValueError("at least 2 failure time observations are required")
    if np.any(arr <= 0):
        raise ValueError("all failure times must be strictly positive")
    if float(np.ptp(arr)) == 0.0:
        raise ValueError("failure times must contain at least two distinct values")
    beta, _loc, eta = weibull_min.fit(arr, floc=0)
    return float(beta), float(eta)


def mtbf(beta: float, eta: float) -> float:
    """Mean Time Between Failures: eta * Gamma(1 + 1/beta)."""
    if beta <= 0 or eta <= 0:
        raise ValueError("beta and eta must be positive")
    return float(eta * gamma(1.0 + 1.0 / beta))


def reliability(t: float, beta: float, eta: float) -> float:
    """Reliability function R(t) = exp(-(t / eta) ** beta)."""
    if t < 0:
        raise ValueError("time t must be non-negative")
    if beta <= 0 or eta <= 0:
        raise ValueError("beta and eta must be positive")
    return float(math.exp(-((t / eta) ** beta)))


def b_life(target_r: float, beta: float, eta: float) -> float:
    """Time t at which reliability R(t) falls to target_r (e.g. target_r=0.90 for B10 life)."""
    if not (0.0 < target_r < 1.0):
        raise ValueError("target_r must satisfy 0 < target_r < 1")
    if beta <= 0 or eta <= 0:
        raise ValueError("beta and eta must be positive")
    return float(eta * ((-math.log(target_r)) ** (1.0 / beta)))


def failure_regime(beta: float) -> str:
    """Classify Weibull shape parameter beta into bathtub-curve failure regime."""
    if beta <= 0:
        raise ValueError("beta must be positive")
    if beta < 0.95:
        return "infant mortality"
    if beta <= 1.05:
        return "random"
    return "wear-out"


def series_reliability(reliabilities: Sequence[float]) -> float:
    """System reliability for independent components in series: prod(R_i)."""
    if not reliabilities:
        raise ValueError("reliabilities must not be empty")
    prod = 1.0
    for r in reliabilities:
        if not (0.0 <= r <= 1.0):
            raise ValueError("each reliability must be in [0, 1]")
        prod *= r
    return float(prod)


def parallel_reliability(reliabilities: Sequence[float]) -> float:
    """System reliability for independent redundant components in parallel: 1 - prod(1 - R_i)."""
    if not reliabilities:
        raise ValueError("reliabilities must not be empty")
    unrel = 1.0
    for r in reliabilities:
        if not (0.0 <= r <= 1.0):
            raise ValueError("each reliability must be in [0, 1]")
        unrel *= (1.0 - r)
    return float(1.0 - unrel)


def inherent_availability(mtbf_val: float, mttr_val: float) -> float:
    """Inherent availability A_i = MTBF / (MTBF + MTTR)."""
    if mtbf_val < 0 or mttr_val < 0 or (mtbf_val + mttr_val) <= 0:
        raise ValueError("mtbf_val and mttr_val must be non-negative with positive sum")
    return float(mtbf_val / (mtbf_val + mttr_val))


def plot_weibull_probability(
    data: Sequence[float],
    beta: float,
    eta: float,
    output_path: str | Path,
) -> Path:
    """Save a Weibull probability plot (ln(t) vs ln(-ln(1 - F(t)))) as a PNG."""
    arr = np.sort(np.asarray(data, dtype=float))
    n = arr.size
    # Benard's median rank approximation
    ranks = (np.arange(1, n + 1) - 0.3) / (n + 0.4)
    y_emp = np.log(-np.log(1.0 - ranks))
    x_emp = np.log(arr)

    x_line = np.linspace(x_emp.min() - 0.15, x_emp.max() + 0.15, 100)
    y_line = beta * (x_line - math.log(eta))

    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)

    fig, ax = plt.subplots(figsize=(7.5, 4.8), dpi=150)
    ax.scatter(x_emp, y_emp, color="#0f172a", s=28, label="Observed TTF (Median Ranks)", zorder=3)
    ax.plot(x_line, y_line, color="#e11d48", linewidth=2.0, label=f"Weibull Fit (β={beta:.2f}, η={eta:.1f} h)", zorder=2)
    ax.set_title("Weibull Probability Plot")
    ax.set_xlabel("ln(Time to Failure, hours)")
    ax.set_ylabel("ln(-ln(1 - F(t)))")
    ax.grid(True, linestyle="--", alpha=0.4)
    ax.legend(frameon=True)
    fig.tight_layout()
    fig.savefig(out)
    plt.close(fig)
    return out


def main() -> None:
    base_dir = Path(__file__).resolve().parent
    csv_path = base_dir / "sample_ttf.csv"
    df = pd.read_csv(csv_path)
    ttf = df["ttf_hours"].to_numpy(dtype=float)

    beta, eta = fit_weibull_2p(ttf)
    mtbf_h = mtbf(beta, eta)
    b10_h = b_life(0.90, beta, eta)
    regime = failure_regime(beta)
    r_500 = reliability(500.0, beta, eta)
    avail = inherent_availability(mtbf_h, mttr_val=5.0)
    plot_path = plot_weibull_probability(ttf, beta, eta, base_dir / "weibull_probability_plot.png")

    print("=== Weibull Reliability Report ===")
    print(f"Dataset       : {csv_path.name} (n={len(ttf)})")
    print(f"Shape (beta)  : {beta:.3f} -> Regime: {regime}")
    print(f"Scale (eta)   : {eta:.2f} h")
    print(f"MTBF          : {mtbf_h:.2f} h")
    print(f"B10 Life      : {b10_h:.2f} h")
    print(f"R(500 h)      : {r_500 * 100:.2f}%")
    print(f"Avail (MTTR=5): {avail * 100:.2f}%")
    print(f"Plot saved to : {plot_path}")


if __name__ == "__main__":
    main()
