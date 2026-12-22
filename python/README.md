# Line Diagnostic — Python Analytics & Simulation Suite

Standalone Python modules for core Industrial Engineering formulas, Weibull reliability analysis, SimPy serial line simulation, and SQLite/SQL production analytics.

## Setup

From the repository root:

```bash
python -m venv .venv
```

Activate the virtual environment:

- **Linux / macOS:**
  ```bash
  source .venv/bin/activate
  ```
- **Windows (PowerShell):**
  ```powershell
  .\.venv\Scripts\Activate.ps1
  ```
- **Windows (cmd):**
  ```cmd
  .venv\Scripts\activate.bat
  ```

Install dependencies:

```bash
pip install -r python/requirements.txt
```

## Running Tests

Run the full `pytest` suite from the repository root:

```bash
pytest python
```

Or from inside `python/`:

```bash
cd python
pytest -v
```

## Raw Event-Log OEE & Downtime Cost CLI (`oee_engine`)

```bash
PYTHONPATH=python python3 -m oee_engine analyze sample_data/sample_shift_event_log.csv
```
