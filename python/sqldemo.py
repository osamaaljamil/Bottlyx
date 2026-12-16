"""Load automotive_5station_sample.csv into SQLite, reconcile normalized event tables, and run SQL analyses."""
from __future__ import annotations

import sqlite3
from pathlib import Path

import pandas as pd


REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CSV_PATH = REPO_ROOT / "sample_data" / "automotive_5station_sample.csv"
DEFAULT_QUERIES_PATH = Path(__file__).resolve().parent / "queries.sql"


def load_queries(queries_path: Path = DEFAULT_QUERIES_PATH) -> list[tuple[str, str]]:
    """Parse semicolon-delimited SQL queries and their leading comment headers."""
    text = queries_path.read_text(encoding="utf-8")
    blocks = [b.strip() for b in text.split(";") if b.strip()]
    parsed: list[tuple[str, str]] = []
    for idx, block in enumerate(blocks, start=1):
        lines = block.splitlines()
        comments = [ln.lstrip("- ").strip() for ln in lines if ln.strip().startswith("--")]
        title = comments[0] if comments else f"Query {idx}"
        sql = "\n".join(ln for ln in lines if not ln.strip().startswith("--")).strip()
        if sql:
            parsed.append((title, sql))
    return parsed


def build_database(
    csv_path: Path = DEFAULT_CSV_PATH,
    db_path: str | Path = ":memory:",
) -> sqlite3.Connection:
    """Create SQLite schema, load CSV into station_summary, and populate reconciled event tables."""
    df = pd.read_csv(csv_path)
    expected_cols = [
        "station",
        "cycle_time_min",
        "breakdown_min",
        "changeover_min",
        "defects",
        "downtime_reason",
    ]
    if list(df.columns) != expected_cols:
        raise ValueError(f"unexpected CSV columns: {list(df.columns)}")

    conn = sqlite3.connect(str(db_path))
    cur = conn.cursor()

    # 1. Raw summary table preserving exact CSV column names
    df.to_sql("station_summary", conn, if_exists="replace", index=False)

    # 2. Normalized event tables reconciled to exact CSV totals
    cur.executescript(
        """
        DROP TABLE IF EXISTS defect_events;
        DROP TABLE IF EXISTS downtime_events;
        DROP TABLE IF EXISTS work_orders;

        CREATE TABLE work_orders (
            work_order_id INTEGER PRIMARY KEY,
            line_name TEXT NOT NULL,
            part_number TEXT NOT NULL,
            planned_units INTEGER NOT NULL,
            completed_units INTEGER NOT NULL
        );

        CREATE TABLE downtime_events (
            event_id INTEGER PRIMARY KEY AUTOINCREMENT,
            work_order_id INTEGER NOT NULL,
            station TEXT NOT NULL,
            event_type TEXT NOT NULL CHECK(event_type IN ('breakdown', 'changeover')),
            event_start_min REAL NOT NULL,
            duration_min REAL NOT NULL,
            downtime_reason TEXT NOT NULL,
            FOREIGN KEY (work_order_id) REFERENCES work_orders(work_order_id)
        );

        CREATE TABLE defect_events (
            defect_id INTEGER PRIMARY KEY AUTOINCREMENT,
            work_order_id INTEGER NOT NULL,
            station TEXT NOT NULL,
            defect_type TEXT NOT NULL,
            qty INTEGER NOT NULL,
            FOREIGN KEY (work_order_id) REFERENCES work_orders(work_order_id)
        );
        """
    )

    work_orders_rows = [
        (101, "Line A", "AUTO-BRK-01", 150, 140),
        (102, "Line A", "AUTO-BRK-02", 130, 120),
    ]
    cur.executemany(
        "INSERT INTO work_orders (work_order_id, line_name, part_number, planned_units, completed_units) VALUES (?, ?, ?, ?, ?)",
        work_orders_rows,
    )

    # Deterministic breakdown & changeover events reconciled 1-to-1 with CSV totals:
    # S1: breakdowns 6+7+5 = 18m, changeover 15m
    # S2: breakdowns 8+9+5 = 22m, changeover 10m
    # S3: breakdowns 2+3 = 5m, changeover 0m
    downtime_rows = [
        (101, "S1 Stamping Press", "breakdown", 45.0, 6.0, "Die Jam & Tooling Setup"),
        (101, "S1 Stamping Press", "breakdown", 185.0, 7.0, "Die Jam & Tooling Setup"),
        (102, "S1 Stamping Press", "breakdown", 355.0, 5.0, "Die Jam & Tooling Setup"),
        (102, "S1 Stamping Press", "changeover", 240.0, 15.0, "Die Jam & Tooling Setup"),
        (101, "S2 CNC Drilling", "breakdown", 60.0, 8.0, "Spindle Tool Breakage & Fixture Change"),
        (101, "S2 CNC Drilling", "breakdown", 190.0, 9.0, "Spindle Tool Breakage & Fixture Change"),
        (102, "S2 CNC Drilling", "breakdown", 330.0, 5.0, "Spindle Tool Breakage & Fixture Change"),
        (102, "S2 CNC Drilling", "changeover", 255.0, 10.0, "Spindle Tool Breakage & Fixture Change"),
        (101, "S3 Robotic Weld", "breakdown", 110.0, 2.0, "Weld Tip Fouling Fault"),
        (102, "S3 Robotic Weld", "breakdown", 310.0, 3.0, "Weld Tip Fouling Fault"),
    ]
    cur.executemany(
        """
        INSERT INTO downtime_events
            (work_order_id, station, event_type, event_start_min, duration_min, downtime_reason)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        downtime_rows,
    )

    # Deterministic defect events reconciled 1-to-1 with CSV defect counts (S1=3, S2=5, S3=2, S4=1, S5=3 -> 14 total)
    defect_rows = [
        (101, "S1 Stamping Press", "Edge Burr", 2),
        (102, "S1 Stamping Press", "Surface Scratch", 1),
        (101, "S2 CNC Drilling", "Oversize Bore", 3),
        (102, "S2 CNC Drilling", "Oversize Bore", 2),
        (101, "S3 Robotic Weld", "Weld Porosity", 2),
        (102, "S4 Deburr & Wash", "Edge Burr", 1),
        (101, "S5 Final QC & Pack", "Label Misalignment", 2),
        (102, "S5 Final QC & Pack", "Surface Scratch", 1),
    ]
    cur.executemany(
        "INSERT INTO defect_events (work_order_id, station, defect_type, qty) VALUES (?, ?, ?, ?)",
        defect_rows,
    )

    conn.commit()
    return conn


def run_all_queries(
    conn: sqlite3.Connection,
    queries_path: Path = DEFAULT_QUERIES_PATH,
) -> list[tuple[str, str, pd.DataFrame]]:
    """Execute all queries in queries.sql and return (title, sql, dataframe) tuples."""
    results: list[tuple[str, str, pd.DataFrame]] = []
    for title, sql in load_queries(queries_path):
        df = pd.read_sql_query(sql, conn)
        results.append((title, sql, df))
    return results


def main() -> None:
    conn = build_database()
    try:
        for title, sql, df in run_all_queries(conn):
            print("=" * 72)
            print(title)
            print("-" * 72)
            print(sql)
            print("-" * 72)
            print(df.to_string(index=False))
            print()
    finally:
        conn.close()


if __name__ == "__main__":
    main()
