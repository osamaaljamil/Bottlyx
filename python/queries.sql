-- Query 1: Downtime minutes by reason, ranked (computed directly from loaded CSV table station_summary).
SELECT
    downtime_reason,
    SUM(breakdown_min + changeover_min) AS total_downtime_min,
    RANK() OVER (ORDER BY SUM(breakdown_min + changeover_min) DESC) AS downtime_rank
FROM station_summary
WHERE (breakdown_min + changeover_min) > 0
GROUP BY downtime_reason
ORDER BY total_downtime_min DESC, downtime_reason ASC;

-- Query 2: Top 3 defect types per production line using ROW_NUMBER() inside a CTE.
WITH defect_totals AS (
    SELECT
        w.line_name,
        d.defect_type,
        SUM(d.qty) AS total_defects
    FROM defect_events AS d
    JOIN work_orders AS w ON w.work_order_id = d.work_order_id
    GROUP BY w.line_name, d.defect_type
),
ranked_defects AS (
    SELECT
        line_name,
        defect_type,
        total_defects,
        ROW_NUMBER() OVER (
            PARTITION BY line_name
            ORDER BY total_defects DESC, defect_type ASC
        ) AS rn
    FROM defect_totals
)
SELECT
    line_name,
    rn AS defect_rank,
    defect_type,
    total_defects
FROM ranked_defects
WHERE rn <= 3
ORDER BY line_name ASC, rn ASC;

-- Query 3: Time between failures per station using LAG(), aggregated into MTBF (minutes) per station.
WITH failure_gaps AS (
    SELECT
        station,
        event_start_min,
        event_start_min - LAG(event_start_min) OVER (
            PARTITION BY station
            ORDER BY event_start_min
        ) AS tbf_min
    FROM downtime_events
    WHERE event_type = 'breakdown'
)
SELECT
    station,
    COUNT(*) AS intervals_counted,
    ROUND(AVG(tbf_min), 4) AS mtbf_min
FROM failure_gaps
WHERE tbf_min IS NOT NULL
GROUP BY station
ORDER BY mtbf_min ASC, station ASC;

-- Query 4: Stations with above-average total downtime across the line using a HAVING clause.
SELECT
    station,
    SUM(breakdown_min + changeover_min) AS total_downtime_min
FROM station_summary
GROUP BY station
HAVING SUM(breakdown_min + changeover_min) > (
    SELECT AVG(breakdown_min + changeover_min)
    FROM station_summary
)
ORDER BY total_downtime_min DESC, station ASC;
