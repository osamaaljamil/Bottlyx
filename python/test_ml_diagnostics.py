"""Pytest suite for python/ml_diagnostics.py."""
import pytest

from ml_diagnostics import ols_demand_trend, score_station_risks


def test_station_risk_classifier_flags_bottleneck_highest():
    stations = [
        {"name": "S1 Stamping", "cycle_sec": 69, "breakdown_min": 18, "defects": 3},
        {"name": "S2 CNC Drilling", "cycle_sec": 93, "breakdown_min": 22, "defects": 5},
        {"name": "S3 Weld", "cycle_sec": 72, "breakdown_min": 5, "defects": 2},
        {"name": "S4 Deburr", "cycle_sec": 57, "breakdown_min": 0, "defects": 1},
    ]
    ranked = score_station_risks(stations, takt_sec=84.4)
    assert ranked[0]["station"] == "S2 CNC Drilling"
    assert ranked[0]["risk_score"] >= 70
    assert ranked[0]["is_anomaly"] is True


def test_ols_demand_trend_high_r2():
    res = ols_demand_trend([380, 395, 410, 405, 425, 440, 435, 455])
    assert res["slope"] > 9.0
    assert res["r2"] > 0.90
    assert res["next_prediction"] > 460.0
