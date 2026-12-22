# Line Diagnostic — Offline Industrial Engineering PWA

[![CI](https://github.com/osamaaljamil/LINE_DIAG/actions/workflows/ci.yml/badge.svg)](https://github.com/osamaaljamil/LINE_DIAG/actions/workflows/ci.yml)

Installable, 100% offline-capable Progressive Web App (plain HTML/CSS/JS with locally vendored Chart.js and zero external frameworks, login, or backend) plus an accompanying Python Industrial Engineering & simulation suite (`python/`).

**Status:** Functionally implemented and tested against textbook cases. Not yet validated on live factory data.

---

## What It Does

### Recent High-Stakes Industrial Problems (`#1`–`#6`)
Top-level **Problems** board featuring 6 documented 2024–2026 industrial cases (**Ficosota**, **French Auto-Parts CNC Lathe**, **Glen Dimplex 575T Moulder**, **Denim Garment Sewing Line**, **High-Volume Multi-Shift Scrap Control**, and **Boeing 737 MAX Renton & Spirit Wichita**) with scenario breakdown, implemented IE method, one-line fix brief, and one-click loading into live PWA modules.

### Core Production Line Diagnostics
1. **Symptom Triage & Rule-Based Ranked Diagnosis (`js/rules.js`):** Five shop-floor entry points (*Output below target*, *Long lead time or high WIP*, *Frequent stops or breakdowns*, *Scrap or rework*, *Long changeovers*) routing to the right engineering module with prefilled parameters, plus ranked diagnostic findings with evidence, next action, anti-pattern, and estimated units/shift gain.
2. **OEE Loss Tree & Downtime Pareto:** Availability, Performance, Quality, OEE, Six Big Losses breakdown (with optional minor-stop / startup-reject splits), and CSV-backed Downtime Pareto chart reflecting live manual inputs.
3. **Bottleneck Finder:** Takt time, station utilization, pacing vs. overload vs. balanced-tie detection, shift capacity, capacity gap, Takt-line bar chart, and SVG flow diagram.
4. **Line Balancing (Helgeson-Birnie RPW):** Precedence task table, RPW rankings, station assignments, theoretical minimum stations, line efficiency, balance delay, smoothness index, and over-Takt warning banner.
5. **TOC Product Mix:** Ranks SKUs by Throughput per Bottleneck Minute (`(Price − Material) / BN Min`) vs. Unit-Margin plan, highlighting the Margin Trap.
6. **SMED Changeover Reduction:** Classifies `Internal` vs. `External` setup elements, applies Stage 2 task-time improvements, and calculates time/percent saved, annual capacity hours recovered, and EPQ lot-size reduction (`1 − √(T_new / T_old)`).
7. **Value Stream Math (VSM):** Current vs. future-state inventory days, lead time, Process Cycle Efficiency (PCE), FIFO lane reduction, and working-capital cash freed.
8. **Kanban Sizing & Little's Law:** Pull card sizing `N = ceil(D × L × (1 + a) / C)` and before/after WIP vs. Lead Time analysis (`L = WIP / TH`).

### Enterprise Operations & Offline Analytics
9. **Risk Control (FMEA & SPC):** FMEA RPN prioritization and Individuals SPC control limits, capability (`Cp`, `Cpk`), and normal-tail defect PPM.
10. **Forecast & Safety Stock:** Double exponential smoothing (Holt trend forecast, MAPE) and joint demand + lead-time uncertainty safety stock / ROP.
11. **Damage & Stress Test:** Financial cost-of-poor-quality + constraint bleed across base, stressed, and worst-case scenarios.
12. **ML Pattern & Anomalies (`js/ml_engine.js`):** Deterministic offline station logistic risk scoring with feature attribution, Nelson SPC run-rule detection, OLS demand regression (`R²`), and cosine similarity factory pattern matching.
13. **Operations Suite:** Johnson's Rule & SPT scheduling, GSD/TMU -> SAM, NIOSH lifting equation (`RWL` & `LI`), ISO 2859-1 AQL sampling, Gage R&R (`%GRR`, `ndc`), `2³` Factorial DOE, 8D problem solving, CapEx NPV/IRR DCF, MPV/MUV cost variances, Make-or-Buy break-even, ABC-XYZ inventory segmentation, Bullwhip & Square-Root risk pooling, and SLP rectilinear layout scoring.
14. **6 Multi-Industry Factory Datasets (`js/datasets.js` + `sample_data/*.csv`):** One-click switching across Automotive, RMG Garment Sewing, Pharma Blister Pack, Electronics SMT PCB, Food & Beverage Bottling, and Heavy Steel & CNC Cell.
15. **1-Page Print-to-PDF Report, Light/Dark Theme, CSV Import/Export & Limits:** Letter-portrait executive diagnostic summary (`1-Page PDF` / `Ctrl+P`) with embedded charts and explicit tool limits.

### Raw Shift Event-Log Diagnostics CLI (`python/oee_engine`)
Audits raw timestamped shop-floor event logs (`sample_data/shift_event_log_schema.json`) to detect **unlogged time gaps**, separate **micro-stops (`< 120s`)** from major breakdowns, compute **ISO 22400 OEE loss trees**, and calculate **true hourly downtime cost** (lost contribution margin + idle labor + emergency spare-parts premium):

```bash
pip install -r python/requirements.txt
pip install --no-build-isolation --no-deps -e .
oee-engine analyze sample_data/sample_shift_event_log.csv
```

Run the full automated Python test suite (66 tests):

```bash
pytest -v python
```

### Companion Python Suite (`python/`)
Includes standalone Industrial Engineering formula libraries, Weibull reliability analysis, SimPy serial line discrete-event simulation, SQLite production query demos, and `pytest` unit tests (see [python/README.md](./python/README.md)).

---

## How to Run Locally
Because Service Workers (`sw.js`) require HTTP(S), serve the project directory from a local static web server:

```bash
# Option A: Python 3
python -m http.server 8080

# Option B: Node.js
npx --yes http-server -p 8080
```

Open in your browser:
- **Main Application:** `http://127.0.0.1:8080/index.html`
- **Automated Test Suite:** `http://127.0.0.1:8080/tests.html`

To regenerate `sample_data/automotive_5station_sample.csv`:
```bash
python generate_dataset.py
```

To run the Python test suite (in an environment with Python 3 + dependencies):
```bash
pip install -r python/requirements.txt
pytest python
```

---

## How to Install as a PWA
1. Serve the folder locally (e.g., `http://127.0.0.1:8080/index.html`) or open the hosted HTTPS URL in Chrome or Microsoft Edge.
2. Wait briefly for `sw.js` (`line-diagnostic-v23`) to cache local assets, icons, and datasets.
3. Click the **Install** icon in the browser address bar (or **Menu → Apps / Install Line Diagnostic**).
4. Run completely offline with zero external network calls.

---

## How to Run `tests.html`
1. With a local HTTP server running, open `http://127.0.0.1:8080/tests.html` (or click **Test Suite** in the app header).
2. All `36` pure-JS validation cases execute automatically and display **PASS** or **FAIL** badges (and also run in the in-app **Validation Suite** tab).

---

## Benchmark Cases Covered
- **OEE (Skill 24):** `480`m shift, `30`m lunch, `45`m breakdown, `25`m changeover, `1.2`m ideal CT, `260` units, `14` defects → `A = 84.4%`, `P = 82.1%`, `Q = 94.6%`, `OEE = 65.6%` (+ Six Big Losses reconciliation).
- **Bottleneck Finder:** `27,000`s, `600` demand, CTs `38/42/52/40/36`s → `Takt = 45`s, `Station 3 = 52`s (`115.6%`), `Cap = 519`, `Gap = 81` (+ tie & within-Takt pacing edge cases).
- **RPW Line Balancing:** `A10, B20, C15, D25, E10, F5` (`Takt = 40`s) → `N_min = 3`, `70.8%` efficiency, `29.2%` delay, `SI = 26.93`; Skill 06 14-task benchmark (`83.3%`) and over-Takt warning.
- **TOC Product Mix:** `2,400` min/wk fractional benchmark (`B=150, C=100, A=50`, `$13,750` vs `$13,000` margin trap) and Skill 21 benchmark (`+$1,800` vs `-$1,800`).
- **Kanban & Little's Law:** `480/8h`, `L=4h`, `C=30`, `a=15%` → `10` cards; `TH=60/h`, `WIP=600` → `10`h, `WIP=240` → `4`h.
- **SMED Changeover:** `75`m total (10 tasks), first 4 External (`40.0%`), `Clamp 6->1` & `Trial 5->0`, `4/day × 250 days` → `19`m after conversion, `9`m after improvements, `66`m saved (`88.0%`), `1,100 h/yr`, `EPQ` lot-size cut `65.4%`.
- **Enterprise & Operations Benchmarks:** VSM 5-stage (`288,170s -> 158,570s`, `$630,000` cash freed), FMEA/SPC (`Cp=1.47, Cpk=1.40`), Holt forecast (`MAPE 1.97%`) & safety stock (`344u`), Damage Stress Test (`$5,191.67/shift` base), Bullwhip/Pooling, SAM/TMU, Gage R&R, `2³` DOE, CapEx DCF (`IRR 15.24%`), SLP layout, Johnson's Rule, ISO 2859-1 AQL, MPV/MUV & Make-or-Buy, NIOSH Lifting, `6` Factory Datasets, Offline ML Diagnostics, Symptom Triage routing, CSV error handling, and Industrial Problems Board `#1–#6` integrity (`36` total tests).
