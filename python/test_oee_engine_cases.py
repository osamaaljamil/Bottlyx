from pathlib import Path

from oee_engine.case_studies import (
    solve_all_five_industrial_cases,
    solve_all_industrial_cases,
)


def test_all_six_industrial_cases_verified() -> None:
    sample_dir = Path(__file__).resolve().parents[1] / "sample_data"
    cases = solve_all_industrial_cases(sample_dir)

    assert len(cases) == 6
    assert [c.case_number for c in cases] == [1, 2, 3, 4, 5, 6]
    assert "59.62% OEE" in cases[0].improved_metric
    assert "82.7% OEE" in cases[1].baseline_metric
    assert "30m micro-stops + 12m slow cycles" in cases[1].baseline_metric
    assert "87.66 min" in cases[2].baseline_metric
    assert "80.0%" in cases[3].improved_metric
    assert "-15% scrap" in cases[4].improved_metric
    assert "Top RPN 420" in cases[5].baseline_metric
    assert "-80.8% LT" in cases[5].improved_metric
    assert "+$326.8M NPV" in cases[5].improved_metric


def test_backward_compat_five_cases_wrapper() -> None:
    sample_dir = Path(__file__).resolve().parents[1] / "sample_data"
    assert len(solve_all_five_industrial_cases(sample_dir)) == 5


def test_problems_section_present_in_pwa_index() -> None:
    repo_root = Path(__file__).resolve().parents[1]
    html = (repo_root / "index.html").read_text(encoding="utf-8")
    js = (repo_root / "js" / "problems_cases.js").read_text(encoding="utf-8")

    assert 'id="tab-problems"' in html
    assert 'data-tab="problems"' in html
    assert 'id="btn-open-problems"' in html
    assert "Recent Problems (6)" in html
    for company in ("Ficosota", "Glen Dimplex", "Denim Trouser", "CNC Bar-Feeder", "Boeing 737 MAX"):
        assert company in js
