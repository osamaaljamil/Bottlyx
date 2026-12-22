from __future__ import annotations

import html
from pathlib import Path

from .ingest import IngestionSummary
from .oee_cost import StationOEEResult
from .rca_roi import ReasonParetoItem, RecoveryScenario, StationSPCDrift


def generate_html_report(
    summary: IngestionSummary,
    stations: list[StationOEEResult],
    pareto: list[ReasonParetoItem],
    scenarios: list[RecoveryScenario],
    spc_results: list[StationSPCDrift],
    *,
    micro_stop_threshold_sec: float = 120.0,
    convention: str = "tpm",
    shifts_per_month: int = 42,
    output_path: str | Path,
) -> Path:
    """Generate a self-contained, offline executive HTML diagnostic report."""
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)

    worst = min(stations, key=lambda r: r.oee)
    total_shift_loss = sum(r.total_loss_cost for r in stations)
    total_slow_min = sum(r.slow_cycle_min for r in stations)
    total_monthly_upside = sum(s.monthly_cash_recovered for s in scenarios)
    max_pareto = max((p.total_dollar_impact for p in pareto), default=1.0)

    station_rows = []
    for r in stations:
        oee_cls = "bad" if r.oee < 0.70 else ("warn" if r.oee < 0.85 else "good")
        station_rows.append(
            f"<tr>"
            f"<td><strong>{html.escape(r.station_id)}</strong></td>"
            f"<td class='num {oee_cls}'>{r.oee * 100:.1f}%</td>"
            f"<td class='num'>{r.availability * 100:.1f}%</td>"
            f"<td class='num'>{r.performance * 100:.1f}%</td>"
            f"<td class='num'>{r.quality * 100:.1f}%</td>"
            f"<td class='num'>{r.micro_stop_min:.2f}</td>"
            f"<td class='num'>{r.slow_cycle_min:.2f}</td>"
            f"<td class='num'>{r.major_breakdown_min:.2f}</td>"
            f"<td class='num'>{r.unlogged_gap_min:.2f}</td>"
            f"<td class='num'>${r.total_loss_cost:,.2f}</td>"
            f"<td class='num'>${r.true_downtime_cost_per_hr:,.2f}</td>"
            f"</tr>"
        )

    pareto_rows = []
    for p in pareto:
        bar_w = max(4.0, (p.total_dollar_impact / max_pareto) * 100.0)
        pareto_rows.append(
            f"<tr>"
            f"<td><strong>{html.escape(p.reason_code)}</strong></td>"
            f"<td><span class='pill'>{html.escape(p.loss_category)}</span></td>"
            f"<td class='num'>{p.event_count}</td>"
            f"<td class='num'>{p.total_minutes:.2f}</td>"
            f"<td class='num'>${p.total_dollar_impact:,.2f}</td>"
            f"<td class='num'>{p.share_pct:.1f}%</td>"
            f"<td class='num'>{p.cumulative_pct:.1f}%</td>"
            f"<td class='bar-cell'><div class='bar-track'><div class='bar-fill' style='width:{bar_w:.1f}%'></div></div></td>"
            f"</tr>"
        )

    roi_rows = []
    for s in scenarios:
        roi_rows.append(
            f"<tr>"
            f"<td><strong>{html.escape(s.action_name)}</strong></td>"
            f"<td>{html.escape(s.target_scope)}</td>"
            f"<td class='num'>{s.minutes_saved_per_shift:.1f} min</td>"
            f"<td class='num good'>+{s.oee_gain_points:.2f} pts</td>"
            f"<td class='num'>{s.monthly_hours_recovered:.1f} hr</td>"
            f"<td class='num good'>${s.monthly_cash_recovered:,.2f}</td>"
            f"</tr>"
        )

    spc_rows = []
    for sp in spc_results:
        st_cls = "bad" if sp.status == "DRIFT_OR_SPECIAL_CAUSE" else ("warn" if sp.status == "INSUFFICIENT_RUN_SAMPLES" else "good")
        spc_rows.append(
            f"<tr>"
            f"<td><strong>{html.escape(sp.station_id)}</strong></td>"
            f"<td class='num'>{sp.run_intervals}</td>"
            f"<td class='num'>{sp.mean_perf_ratio * 100:.1f}%</td>"
            f"<td class='num'>{sp.lcl * 100:.1f}% – {sp.ucl * 100:.1f}%</td>"
            f"<td class='num'>{sp.rule1_out_of_control_count}</td>"
            f"<td>{'Yes' if sp.rule2_shift_detected else 'No'}</td>"
            f"<td class='{st_cls}'>{html.escape(sp.status)}</td>"
            f"</tr>"
        )

    doc = f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>OEE & Downtime Diagnostic Report</title>
<style>
  :root {{
    --bg: #0f1113;
    --surface: #171a1e;
    --border: #2a2f36;
    --text: #eceff1;
    --muted: #9aa3ad;
    --accent: #e5a93c;
    --good: #34c77b;
    --warn: #e5a93c;
    --bad: #ef5b5b;
  }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0; padding: 32px; background: var(--bg); color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    line-height: 1.5;
  }}
  .wrap {{ max-width: 1180px; margin: 0 auto; }}
  header {{ border-bottom: 1px solid var(--border); padding-bottom: 18px; margin-bottom: 24px; }}
  h1 {{ margin: 0 0 6px; font-size: 1.7rem; letter-spacing: -0.02em; }}
  .meta {{ color: var(--muted); font-size: 0.9rem; }}
  .kpi-grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-bottom: 28px; }}
  .kpi {{ background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 16px 18px; }}
  .kpi-label {{ color: var(--muted); font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.06em; }}
  .kpi-val {{ font-size: 1.55rem; font-weight: 700; margin-top: 6px; }}
  .kpi-sub {{ color: var(--muted); font-size: 0.82rem; margin-top: 4px; }}
  section {{ background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 20px; margin-bottom: 22px; overflow-x: auto; }}
  h2 {{ margin: 0 0 14px; font-size: 1.1rem; color: var(--accent); letter-spacing: 0.01em; }}
  table {{ width: 100%; border-collapse: collapse; font-size: 0.88rem; }}
  th, td {{ padding: 9px 10px; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; }}
  th {{ color: var(--muted); font-weight: 600; font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.04em; }}
  td.num, th.num {{ text-align: right; font-variant-numeric: tabular-nums; }}
  .good {{ color: var(--good); font-weight: 600; }}
  .warn {{ color: var(--warn); font-weight: 600; }}
  .bad {{ color: var(--bad); font-weight: 600; }}
  .pill {{ background: #232830; border: 1px solid var(--border); border-radius: 4px; padding: 2px 7px; font-size: 0.75rem; color: var(--muted); }}
  .bar-cell {{ width: 140px; }}
  .bar-track {{ width: 100%; height: 8px; background: #232830; border-radius: 4px; overflow: hidden; }}
  .bar-fill {{ height: 100%; background: var(--accent); }}
  footer {{ color: var(--muted); font-size: 0.8rem; margin-top: 16px; }}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>Shop-Floor OEE &amp; Downtime Diagnostic Report</h1>
    <div class="meta">
      Source: <code>{html.escape(summary.source_path)}</code> &middot;
      Convention: <strong>{html.escape(convention.upper())}</strong> &middot;
      Micro-Stop Cutoff: <strong>&lt; {micro_stop_threshold_sec:.0f}s</strong> &middot;
      Rows Audited: <strong>{summary.raw_row_count} &rarr; {summary.normalized_row_count}</strong>
    </div>
  </header>

  <div class="kpi-grid">
    <div class="kpi">
      <div class="kpi-label">Primary Bottleneck OEE</div>
      <div class="kpi-val {'bad' if worst.oee < 0.70 else 'warn'}">{worst.oee * 100:.1f}%</div>
      <div class="kpi-sub">{html.escape(worst.station_id)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Hidden Micro-Stops &amp; Slow Cycles</div>
      <div class="kpi-val">{summary.micro_stop_minutes:.1f}m / {total_slow_min:.1f}m</div>
      <div class="kpi-sub">{summary.micro_stop_count} micro-stops &middot; {summary.unlogged_gap_minutes:.1f}m unlogged gaps</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Total Shift Financial Bleed</div>
      <div class="kpi-val bad">${total_shift_loss:,.2f}</div>
      <div class="kpi-sub">Lost margin + idle labor + scrap + emergency parts</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Actionable Monthly Cash Upside</div>
      <div class="kpi-val good">${total_monthly_upside:,.2f}</div>
      <div class="kpi-sub">Projected across {shifts_per_month} shifts/month</div>
    </div>
  </div>

  <section>
    <h2>1. Station OEE Loss Tree &amp; Micro-Stop vs. Slow-Cycle Split</h2>
    <table>
      <thead>
        <tr>
          <th>Station</th><th class="num">OEE</th><th class="num">Avail</th><th class="num">Perf</th><th class="num">Qual</th>
          <th class="num">Micro (m)</th><th class="num">Slow (m)</th><th class="num">Brkdn (m)</th><th class="num">Gap (m)</th>
          <th class="num">Shift Loss</th><th class="num">Cost / Hr</th>
        </tr>
      </thead>
      <tbody>{''.join(station_rows)}</tbody>
    </table>
  </section>

  <section>
    <h2>2. Dollar-Ranked Reason-Code Pareto (80/20 Priority)</h2>
    <table>
      <thead>
        <tr>
          <th>Reason Code</th><th>Category</th><th class="num">Events</th><th class="num">Minutes</th>
          <th class="num">Dollar Impact</th><th class="num">Share</th><th class="num">Cum %</th><th>Impact</th>
        </tr>
      </thead>
      <tbody>{''.join(pareto_rows)}</tbody>
    </table>
  </section>

  <section>
    <h2>3. Actionable Recovery &amp; SMED Payback Scenarios ({shifts_per_month} Shifts/Month)</h2>
    <table>
      <thead>
        <tr>
          <th>Recommended Action</th><th>Lever</th><th class="num">Saved / Shift</th>
          <th class="num">OEE Gain</th><th class="num">Monthly Hrs</th><th class="num">Monthly Cash</th>
        </tr>
      </thead>
      <tbody>{''.join(roi_rows)}</tbody>
    </table>
  </section>

  <section>
    <h2>4. SPC Cycle-Performance Stability (Individuals X-mR + Nelson Rules 1 &amp; 2)</h2>
    <table>
      <thead>
        <tr>
          <th>Station</th><th class="num">Run Intervals</th><th class="num">Mean Perf</th>
          <th class="num">Control Limits</th><th class="num">Rule 1 OOC</th><th>Rule 2 Shift</th><th>Status</th>
        </tr>
      </thead>
      <tbody>{''.join(spc_rows)}</tbody>
    </table>
  </section>

  <footer>
    Generated offline by <code>oee-engine</code> (ISO 22400 / TPM loss accounting). Print cut-offs and reporting convention alongside any OEE comparison.
  </footer>
</div>
</body>
</html>
'''
    out.write_text(doc, encoding="utf-8")
    return out
