"""Pytest suite for python/reliability.py."""
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from scipy.stats import weibull_min

from reliability import (
    b_life,
    failure_regime,
    fit_weibull_2p,
    inherent_availability,
    mtbf,
    parallel_reliability,
    plot_weibull_probability,
    reliability,
    series_reliability,
)


def test_mtbf_and_b10_life_benchmark():
    beta, eta = 2.5, 1000.0
    assert mtbf(beta, eta) == pytest.approx(887.3, abs=0.1)
    assert b_life(0.90, beta, eta) == pytest.approx(406.5, abs=0.1)
    assert reliability(b_life(0.90, beta, eta), beta, eta) == pytest.approx(0.90, abs=1e-6)


def test_series_and_parallel_reliability():
    assert series_reliability([0.95, 0.90, 0.98]) == pytest.approx(0.8379, abs=1e-6)
    assert parallel_reliability([0.90, 0.90]) == pytest.approx(0.99, abs=1e-6)


def test_inherent_availability_benchmark():
    assert inherent_availability(200.0, 5.0) == pytest.approx(0.9756, abs=1e-4)


def test_weibull_fit_on_30_samples():
    rng = np.random.default_rng(42)
    true_beta = 2.5
    true_eta = 1000.0
    samples = weibull_min.rvs(true_beta, scale=true_eta, size=30, random_state=rng)

    fitted_beta, fitted_eta = fit_weibull_2p(samples)
    assert abs(fitted_beta - true_beta) / true_beta <= 0.25
    assert abs(fitted_eta - true_eta) / true_eta <= 0.25
    assert failure_regime(fitted_beta) == "wear-out"


def test_failure_regime_boundaries():
    assert failure_regime(0.75) == "infant mortality"
    assert failure_regime(1.0) == "random"
    assert failure_regime(1.04) == "random"
    assert failure_regime(2.2) == "wear-out"


def test_sample_ttf_csv_and_plot(tmp_path: Path):
    csv_path = Path(__file__).resolve().parent / "sample_ttf.csv"
    df = pd.read_csv(csv_path)
    assert len(df) == 30
    beta, eta = fit_weibull_2p(df["ttf_hours"].to_numpy())
    assert failure_regime(beta) == "wear-out"
    out_png = plot_weibull_probability(df["ttf_hours"].to_numpy(), beta, eta, tmp_path / "weibull.png")
    assert out_png.exists() and out_png.stat().st_size > 1000


def test_weibull_fit_rejects_constant_data():
    with pytest.raises(ValueError, match="distinct"):
        fit_weibull_2p([100.0, 100.0, 100.0])
