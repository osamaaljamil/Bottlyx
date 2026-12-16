"""Pytest suite verifying SQL queries against pandas calculations and CSV totals."""
import pandas as pd
import pytest

from sqldemo import DEFAULT_CSV_PATH, build_database, run_all_queries


def test_event_tables_reconcile_exactly_to_csv():
    csv_df = pd.read_csv(DEFAULT_CSV_PATH)
    conn = build_database()
    try:
        dt_df = pd.read_sql_query(
            """
            SELECT
                station,
                SUM(CASE WHEN event_type = 'breakdown' THEN duration_min ELSE 0 END) AS breakdown_min,
                SUM(CASE WHEN event_type = 'changeover' THEN duration_min ELSE 0 END) AS changeover_min
            FROM downtime_events
            GROUP BY station
            """,
            conn,
        )
        def_df = pd.read_sql_query(
            "SELECT station, SUM(qty) AS defects FROM defect_events GROUP BY station",
            conn,
        )
    finally:
        conn.close()

    merged = (
        csv_df[["station", "breakdown_min", "changeover_min", "defects"]]
        .merge(dt_df, on="station", how="left", suffixes=("_csv", "_ev"))
        .merge(def_df, on="station", how="left", suffixes=("_csv", "_ev"))
        .fillna(0)
    )
    assert (merged["breakdown_min_csv"] == merged["breakdown_min_ev"]).all()
    assert (merged["changeover_min_csv"] == merged["changeover_min_ev"]).all()
    assert (merged["defects_csv"] == merged["defects_ev"]).all()


def test_query1_matches_pandas_groupby_exactly():
    csv_df = pd.read_csv(DEFAULT_CSV_PATH)
    csv_df["total_downtime_min"] = csv_df["breakdown_min"] + csv_df["changeover_min"]
    expected = (
        csv_df.loc[csv_df["total_downtime_min"] > 0]
        .groupby("downtime_reason", as_index=False)["total_downtime_min"]
        .sum()
        .sort_values(by=["total_downtime_min", "downtime_reason"], ascending=[False, True])
        .reset_index(drop=True)
    )
    expected["downtime_rank"] = expected["total_downtime_min"].rank(method="min", ascending=False).astype(int)

    conn = build_database()
    try:
        results = run_all_queries(conn)
    finally:
        conn.close()

    q1_df = results[0][2].reset_index(drop=True)
    pd.testing.assert_frame_equal(q1_df, expected, check_dtype=False)


def test_query2_top3_defects_per_line():
    conn = build_database()
    try:
        results = run_all_queries(conn)
    finally:
        conn.close()

    q2_df = results[1][2]
    assert len(q2_df) == 3
    assert list(q2_df["defect_rank"]) == [1, 2, 3]
    assert q2_df.iloc[0]["defect_type"] == "Oversize Bore"
    assert int(q2_df.iloc[0]["total_defects"]) == 5


def test_query3_mtbf_matches_pandas_within_0_01():
    conn = build_database()
    try:
        results = run_all_queries(conn)
        events_df = pd.read_sql_query(
            "SELECT station, event_start_min FROM downtime_events WHERE event_type = 'breakdown'",
            conn,
        )
    finally:
        conn.close()

    q3_df = results[2][2]
    events_df = events_df.sort_values(["station", "event_start_min"])
    events_df["tbf_min"] = events_df.groupby("station")["event_start_min"].diff()
    expected_mtbf = (
        events_df.dropna(subset=["tbf_min"])
        .groupby("station")["tbf_min"]
        .mean()
        .to_dict()
    )

    assert len(q3_df) == len(expected_mtbf)
    for row in q3_df.itertuples(index=False):
        assert row.mtbf_min == pytest.approx(expected_mtbf[row.station], abs=0.01)


def test_query4_above_average_downtime_stations():
    conn = build_database()
    try:
        results = run_all_queries(conn)
    finally:
        conn.close()

    q4_df = results[3][2]
    assert list(q4_df["station"]) == ["S1 Stamping Press", "S2 CNC Drilling"]
    assert list(q4_df["total_downtime_min"]) == [33, 32]
