from __future__ import annotations

import argparse
import json
from dataclasses import asdict

from .ingest import load_shift_log
from .oee_cost import compute_station_oee_and_cost
from .rca_roi import compute_reason_pareto, compute_recovery_scenarios, run_spc_cycle_drift_check
from .report import generate_html_report


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="oee-engine",
        description="Offline-first SME OEE, micro-stop vs. slow-cycle, Pareto, and ROI diagnostic CLI.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    analyze = sub.add_parser("analyze", help="Analyze a shop-floor shift event log CSV.")
    analyze.add_argument("csv_path", help="Path to shift log CSV matching shift_event_log_schema.json.")
    analyze.add_argument(
        "--micro-stop-sec",
        type=float,
        default=120.0,
        help="Threshold in seconds below which STOP events are classified as micro-stops (default: 120).",
    )
    analyze.add_argument(
        "--convention",
        choices=("tpm", "strict"),
        default="tpm",
        help="OEE convention: 'tpm' puts micro-stops in Performance; 'strict' puts micro-stops in Availability.",
    )
    analyze.add_argument(
        "--shifts-per-month",
        type=int,
        default=42,
        help="Monthly shifts used to project cash recovery ROI (default: 42).",
    )
    analyze.add_argument(
        "--html-out",
        default=None,
        help="Optional path to write a self-contained executive HTML diagnostic report.",
    )
    analyze.add_argument(
        "--json",
        action="store_true",
        dest="as_json",
        help="Emit machine-readable JSON output.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.command == "analyze":
        df, summary = load_shift_log(args.csv_path, micro_stop_threshold_sec=args.micro_stop_sec)
        results = compute_station_oee_and_cost(df, convention=args.convention)
        pareto = compute_reason_pareto(df)
        scenarios = compute_recovery_scenarios(results, pareto, shifts_per_month=args.shifts_per_month)
        spc_results = run_spc_cycle_drift_check(df)

        report_written = None
        if args.html_out:
            report_written = str(
                generate_html_report(
                    summary,
                    results,
                    pareto,
                    scenarios,
                    spc_results,
                    micro_stop_threshold_sec=args.micro_stop_sec,
                    convention=args.convention,
                    shifts_per_month=args.shifts_per_month,
                    output_path=args.html_out,
                )
            )

        if args.as_json:
            payload = {
                "ingestion": asdict(summary),
                "convention": args.convention,
                "micro_stop_threshold_sec": args.micro_stop_sec,
                "stations": [r.to_dict() for r in results],
                "reason_pareto": [p.to_dict() for p in pareto],
                "recovery_scenarios": [s.to_dict() for s in scenarios],
                "spc_drift": [sp.to_dict() for sp in spc_results],
                "html_report": report_written,
            }
            print(json.dumps(payload, indent=2))
            return 0

        print(f"Source: {summary.source_path} | Convention: {args.convention.upper()} | Micro-Stop Cutoff: < {args.micro_stop_sec:.0f}s")
        print(
            f"Rows: {summary.raw_row_count} raw -> {summary.normalized_row_count} audited | "
            f"Stations: {summary.station_count} | "
            f"Micro-Stops: {summary.micro_stop_count} ({summary.micro_stop_minutes:.2f} min) | "
            f"Unlogged Gaps: {summary.unlogged_gap_count} ({summary.unlogged_gap_minutes:.2f} min)"
        )
        print()
        header = (
            f"{'Station':<18} {'OEE%':>7} {'Avail%':>7} {'Perf%':>7} {'Qual%':>7} "
            f"{'Micro(m)':>9} {'Slow(m)':>8} {'Brkdn(m)':>9} {'Gap(m)':>7} {'Loss($)':>10} {'Cost/hr':>9}"
        )
        print(header)
        print("-" * len(header))
        for r in results:
            print(
                f"{r.station_id:<18} {r.oee * 100:>6.1f}% {r.availability * 100:>6.1f}% "
                f"{r.performance * 100:>6.1f}% {r.quality * 100:>6.1f}% "
                f"{r.micro_stop_min:>9.2f} {r.slow_cycle_min:>8.2f} {r.major_breakdown_min:>9.2f} "
                f"{r.unlogged_gap_min:>7.2f} {r.total_loss_cost:>10.2f} {r.true_downtime_cost_per_hr:>9.2f}"
            )

        worst_oee = min(results, key=lambda r: r.oee)
        highest_cost = max(results, key=lambda r: r.total_loss_cost)
        print()
        print(f"Primary OEE Bottleneck : {worst_oee.station_id} ({worst_oee.oee * 100:.1f}% OEE)")
        print(f"Highest Financial Bleed: {highest_cost.station_id} (${highest_cost.total_loss_cost:,.2f} shift loss)")

        if pareto:
            print()
            print("Top Dollar-Ranked Reason Codes (80/20 Pareto):")
            for p in pareto[:5]:
                print(
                    f"  - {p.reason_code:<24} [{p.loss_category:<15}] "
                    f"{p.event_count:>2}x | {p.total_minutes:>6.2f} min | ${p.total_dollar_impact:>8.2f} ({p.share_pct:>4.1f}%, cum {p.cumulative_pct:>5.1f}%)"
                )

        if scenarios:
            print()
            print(f"Actionable Monthly Recovery ROI ({args.shifts_per_month} shifts/mo):")
            for s in scenarios:
                print(
                    f"  - {s.action_name:<52} -> +{s.oee_gain_points:>4.2f} OEE pts | "
                    f"{s.monthly_hours_recovered:>5.1f} hr/mo | ${s.monthly_cash_recovered:>9,.2f}/mo"
                )

        if report_written:
            print()
            print(f"HTML Report written to: {report_written}")

        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
