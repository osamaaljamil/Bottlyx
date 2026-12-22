(function (global) {
  'use strict';

  var CalcV2 = global.LineDiagCalcV2 || global.LineDiagCalc || {};
  var Calc = global.LineDiagCalc || {};

  var boundMounts = typeof WeakSet === 'function' ? new WeakSet() : null;
  var lastCtx = null;

  // Live stopwatch runtime (kept in memory; laps & config live in state.stopwatch)
  var swRuntime = {
    running: false,
    startPerf: 0,
    elapsedBeforeMs: 0,
    rafId: null,
    intervalId: null
  };

  // Floorplan pointer drag state
  var fpDrag = {
    active: false,
    stationId: null,
    svgEl: null,
    scale: null
  };

  // Yamazumi drag-and-drop state
  var ymDrag = {
    taskId: null,
    fromStationIdx: null
  };

  function num(val, fallback) {
    var n = Number(val);
    return Number.isFinite(n) ? n : (fallback === undefined ? 0 : fallback);
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function isMountBound(el) {
    if (!el) return true;
    if (boundMounts) return boundMounts.has(el);
    return el.dataset.opsBound === '1';
  }

  function markMountBound(el) {
    if (!el) return;
    if (boundMounts) boundMounts.add(el);
    else el.dataset.opsBound = '1';
  }

  function esc(ctx, str) {
    if (ctx && typeof ctx.escapeHtml === 'function') return ctx.escapeHtml(str);
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isDark(ctx) {
    return !!(ctx && typeof ctx.isDarkTheme === 'function' && ctx.isDarkTheme());
  }

  function formatStopwatchMs(ms) {
    var safeMs = Math.max(0, Math.floor(ms));
    var totalDeci = Math.floor(safeMs / 100);
    var deci = totalDeci % 10;
    var totalSec = Math.floor(totalDeci / 10);
    var sec = totalSec % 60;
    var min = Math.floor(totalSec / 60);
    var mm = min < 10 ? '0' + min : String(min);
    var ss = sec < 10 ? '0' + sec : String(sec);
    return mm + ':' + ss + '.' + deci;
  }

  function getElapsedMs() {
    if (!swRuntime.running) return swRuntime.elapsedBeforeMs;
    var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    return swRuntime.elapsedBeforeMs + Math.max(0, now - swRuntime.startPerf);
  }

  // -------------------------------------------------------------------------
  // State Initialization & Shop-Floor Defaults
  // -------------------------------------------------------------------------
  function buildStationsFromRPW(tasks, taktSec) {
    if (typeof Calc.computeRPW !== 'function') return [];
    var rpw = Calc.computeRPW(tasks || [], taktSec || 40);
    if (!rpw || !rpw.valid) return [];
    return rpw.stations.map(function (st, idx) {
      return {
        index: idx + 1,
        tasks: st.tasks.map(function (t) {
          return {
            id: t.id,
            time: t.time,
            preds: Array.isArray(t.preds) ? t.preds.slice() : []
          };
        })
      };
    });
  }

  function ensureOpsState(state) {
    if (!state || typeof state !== 'object') return state;

    if (!state.stopwatch || typeof state.stopwatch !== 'object') {
      state.stopwatch = {
        elementName: 'Load & Clamp Part',
        stationName: 'S1 Press',
        category: 'VA',
        smedTag: 'Internal',
        manualSec: 18.5,
        exportBnMode: 'by-station',
        laps: [
          { id: 'lap-1', index: 1, elementName: 'Fetch Blank & Stage', stationName: 'S1 Press', durationSec: 14.2, category: 'NVA', smedTag: 'External' },
          { id: 'lap-2', index: 2, elementName: 'Load & Clamp Part', stationName: 'S1 Press', durationSec: 18.6, category: 'VA', smedTag: 'Internal' },
          { id: 'lap-3', index: 3, elementName: 'CNC Drill Cycle', stationName: 'S2 CNC', durationSec: 32.4, category: 'VA', smedTag: 'Internal' },
          { id: 'lap-4', index: 4, elementName: 'Wait Tool Index', stationName: 'S2 CNC', durationSec: 8.5, category: 'WAIT', smedTag: 'Internal' },
          { id: 'lap-5', index: 5, elementName: 'Gauge & Pack', stationName: 'S3 QC', durationSec: 16.0, category: 'VA', smedTag: 'External' }
        ]
      };
    } else {
      if (!Array.isArray(state.stopwatch.laps)) state.stopwatch.laps = [];
      if (!state.stopwatch.elementName) state.stopwatch.elementName = 'Load & Clamp Part';
      if (state.stopwatch.stationName == null) state.stopwatch.stationName = 'S1 Press';
      if (!state.stopwatch.category) state.stopwatch.category = 'VA';
      if (!state.stopwatch.smedTag) state.stopwatch.smedTag = 'Internal';
      if (state.stopwatch.manualSec == null) state.stopwatch.manualSec = 15;
      if (!state.stopwatch.exportBnMode) state.stopwatch.exportBnMode = 'by-station';
    }

    if (!state.yamazumi || typeof state.yamazumi !== 'object') {
      var initialStations = buildStationsFromRPW(state.rpwTasks, state.rpwTaktSec);
      state.yamazumi = {
        stations: initialStations,
        mixedModel: {
          taktSec: 45,
          models: [
            { name: 'Std', demand: 60 },
            { name: 'Pro', demand: 40 }
          ],
          tasks: [
            { id: 'M1', preds: [], timesByModel: { Std: 18, Pro: 24 } },
            { id: 'M2', preds: ['M1'], timesByModel: { Std: 14, Pro: 22 } },
            { id: 'M3', preds: ['M1'], timesByModel: { Std: 16, Pro: 18 } },
            { id: 'M4', preds: ['M2', 'M3'], timesByModel: { Std: 20, Pro: 28 } },
            { id: 'M5', preds: ['M4'], timesByModel: { Std: 12, Pro: 16 } }
          ]
        }
      };
    } else {
      if (!Array.isArray(state.yamazumi.stations)) {
        state.yamazumi.stations = buildStationsFromRPW(state.rpwTasks, state.rpwTaktSec);
      }
      if (!state.yamazumi.mixedModel || !Array.isArray(state.yamazumi.mixedModel.models) || !Array.isArray(state.yamazumi.mixedModel.tasks)) {
        state.yamazumi.mixedModel = {
          taktSec: 45,
          models: [{ name: 'Std', demand: 60 }, { name: 'Pro', demand: 40 }],
          tasks: [
            { id: 'M1', preds: [], timesByModel: { Std: 18, Pro: 24 } },
            { id: 'M2', preds: ['M1'], timesByModel: { Std: 14, Pro: 22 } },
            { id: 'M3', preds: ['M1'], timesByModel: { Std: 16, Pro: 18 } },
            { id: 'M4', preds: ['M2', 'M3'], timesByModel: { Std: 20, Pro: 28 } },
            { id: 'M5', preds: ['M4'], timesByModel: { Std: 12, Pro: 16 } }
          ]
        };
      }
    }

    if (!state.fjsp || typeof state.fjsp !== 'object') {
      state.fjsp = {
        rule: 'AUTO',
        machines: ['M1', 'M2', 'M3'],
        jobs: [
          {
            id: 'J1',
            family: 'A',
            due: 22,
            operations: [
              { opId: 'J1-Op1', family: 'A', eligibleMachines: [{ machine: 'M1', procTime: 6 }, { machine: 'M2', procTime: 8 }] },
              { opId: 'J1-Op2', family: 'A', eligibleMachines: [{ machine: 'M2', procTime: 5 }, { machine: 'M3', procTime: 7 }] }
            ]
          },
          {
            id: 'J2',
            family: 'B',
            due: 18,
            operations: [
              { opId: 'J2-Op1', family: 'B', eligibleMachines: [{ machine: 'M1', procTime: 5 }, { machine: 'M3', procTime: 6 }] },
              { opId: 'J2-Op2', family: 'B', eligibleMachines: [{ machine: 'M2', procTime: 7 }, { machine: 'M3', procTime: 5 }] }
            ]
          },
          {
            id: 'J3',
            family: 'A',
            due: 25,
            operations: [
              { opId: 'J3-Op1', family: 'A', eligibleMachines: [{ machine: 'M1', procTime: 4 }, { machine: 'M2', procTime: 6 }] },
              { opId: 'J3-Op2', family: 'A', eligibleMachines: [{ machine: 'M3', procTime: 6 }] }
            ]
          }
        ],
        setupMatrices: {
          M1: { __init__: { A: 1, B: 2 }, A: { A: 0, B: 4 }, B: { A: 3, B: 0 } },
          M2: { __init__: { A: 1, B: 1 }, A: { A: 0, B: 3 }, B: { A: 3, B: 0 } },
          M3: { __init__: { A: 0, B: 1 }, A: { A: 0, B: 2 }, B: { A: 2, B: 0 } }
        }
      };
    }

    if (!state.floorplan || typeof state.floorplan !== 'object') {
      state.floorplan = {
        walkSpeedMps: 1.2,
        forkliftSpeedMps: 2.0,
        costPerMeter: 0.25,
        baselineIdealDist: '',
        stations: [
          { id: 'S1', name: 'Receiving Dock', x: 3, y: 4 },
          { id: 'S2', name: 'Stamping Press', x: 11, y: 4 },
          { id: 'S3', name: 'CNC Cell', x: 19, y: 12 },
          { id: 'S4', name: 'Weld & Wash', x: 9, y: 14 },
          { id: 'S5', name: 'Final QC & Pack', x: 25, y: 6 }
        ],
        paths: [
          {
            id: 'P1',
            label: 'Operator Assembly Loop',
            flowType: 'operator',
            tripsPerShift: 45,
            distanceMetric: 'euclidean',
            waypoints: [{ stationId: 'S2' }, { stationId: 'S3' }, { stationId: 'S4' }, { stationId: 'S5' }]
          },
          {
            id: 'P2',
            label: 'WIP Tote Transfer',
            flowType: 'material',
            tripsPerShift: 30,
            distanceMetric: 'rectilinear',
            waypoints: [{ stationId: 'S2' }, { stationId: 'S4' }, { stationId: 'S3' }]
          },
          {
            id: 'P3',
            label: 'Forklift Pallet Supply',
            flowType: 'forklift',
            tripsPerShift: 18,
            distanceMetric: 'rectilinear',
            waypoints: [{ stationId: 'S1' }, { stationId: 'S2' }, { stationId: 'S5' }]
          }
        ]
      };
    }

    return state;
  }

  // -------------------------------------------------------------------------
  // 1. R1 — Gemba Stopwatch & Element-Lap Timer (#mount-stopwatch)
  // -------------------------------------------------------------------------
  function stopStopwatchLoop() {
    if (swRuntime.rafId != null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(swRuntime.rafId);
      swRuntime.rafId = null;
    }
    if (swRuntime.intervalId != null) {
      clearInterval(swRuntime.intervalId);
      swRuntime.intervalId = null;
    }
  }

  function tickStopwatchDisplay() {
    var disp = document.getElementById('sw-timer-display');
    if (disp) {
      disp.textContent = formatStopwatchMs(getElapsedMs());
    }
    if (swRuntime.running && typeof requestAnimationFrame === 'function') {
      swRuntime.rafId = requestAnimationFrame(tickStopwatchDisplay);
    }
  }

  function startStopwatchLoop() {
    stopStopwatchLoop();
    if (typeof requestAnimationFrame === 'function') {
      swRuntime.rafId = requestAnimationFrame(tickStopwatchDisplay);
    } else {
      swRuntime.intervalId = setInterval(tickStopwatchDisplay, 80);
    }
  }

  function ensureStopwatchShell(mount) {
    if (mount.dataset.opsShellReady === '1') return;
    mount.dataset.opsShellReady = '1';
    mount.innerHTML =
      '<div class="grid grid-cols-1 lg-grid-cols-12 gap-5">' +
      '  <div class="lg-col-span-5 space-y-5">' +
      '    <div class="card space-y-4">' +
      '      <div class="flex items-center justify-between gap-2">' +
      '        <div>' +
      '          <h2 class="section-heading">Gemba Digital Stopwatch</h2>' +
      '          <p class="mt-0-5 text-xs text-slate-500">Time shop-floor elements with VA/NVA/WAIT &amp; SMED tags, then export directly.</p>' +
      '        </div>' +
      '        <span id="sw-run-pill" class="pill-mono">READY</span>' +
      '      </div>' +
      '      <div class="card-dark" style="text-align:center;padding:1.1rem;">' +
      '        <div class="text-10 uppercase tracking-wider text-slate-400">Active Element Elapsed</div>' +
      '        <div id="sw-timer-display" class="font-mono tabular-nums text-white" style="font-size:2.4rem;font-weight:800;letter-spacing:0.04em;line-height:1.15;margin:0.35rem 0;">00:00.0</div>' +
      '        <div class="flex flex-wrap justify-center gap-2 mt-3">' +
      '          <button type="button" id="sw-btn-start" data-action="sw-start" class="btn btn-primary btn-sm">▶ Start</button>' +
      '          <button type="button" id="sw-btn-pause" data-action="sw-pause" class="btn btn-secondary btn-sm">⏸ Pause</button>' +
      '          <button type="button" id="sw-btn-lap" data-action="sw-split" class="btn btn-blue btn-sm">⏱ Split Lap</button>' +
      '          <button type="button" id="sw-btn-reset" data-action="sw-reset" class="btn btn-secondary btn-sm">↺ Reset</button>' +
      '        </div>' +
      '      </div>' +
      '      <div class="grid grid-cols-2 gap-3">' +
      '        <div>' +
      '          <label for="sw-el-name" class="field-label">Element Name</label>' +
      '          <input id="sw-el-name" data-sw-field="elementName" type="text" class="input-base" placeholder="Load &amp; Clamp" />' +
      '        </div>' +
      '        <div>' +
      '          <label for="sw-st-name" class="field-label">Station Name</label>' +
      '          <input id="sw-st-name" data-sw-field="stationName" type="text" class="input-base" placeholder="S1 Press" />' +
      '        </div>' +
      '        <div>' +
      '          <label for="sw-cat" class="field-label">Value Category</label>' +
      '          <select id="sw-cat" data-sw-field="category" class="input-base">' +
      '            <option value="VA">VA (Value-Add)</option>' +
      '            <option value="NVA">NVA (Waste / Motion)</option>' +
      '            <option value="WAIT">WAIT (Idle / Queue)</option>' +
      '          </select>' +
      '        </div>' +
      '        <div>' +
      '          <label for="sw-smed-tag" class="field-label">SMED Tag</label>' +
      '          <select id="sw-smed-tag" data-sw-field="smedTag" class="input-base">' +
      '            <option value="Internal">Internal (Stopped)</option>' +
      '            <option value="External">External (Running)</option>' +
      '          </select>' +
      '        </div>' +
      '      </div>' +
      '      <div class="subbox-slate">' +
      '        <div class="flex flex-wrap items-end gap-2">' +
      '          <div style="flex:1 1 8rem;">' +
      '            <label for="sw-manual-sec" class="field-label">Quick / Manual Lap (sec)</label>' +
      '            <input id="sw-manual-sec" data-sw-field="manualSec" type="number" min="0.1" step="0.1" class="input-base" />' +
      '          </div>' +
      '          <button type="button" data-action="sw-add-manual" class="btn btn-primary btn-sm">+ Add Manual Lap</button>' +
      '          <button type="button" data-action="sw-add-sim" class="btn btn-secondary btn-sm">+ Quick Sim Lap</button>' +
      '        </div>' +
      '      </div>' +
      '      <div class="subbox-emerald space-y-2">' +
      '        <div class="flex items-center justify-between gap-2">' +
      '          <span class="text-11 font-bold uppercase tracking-wider text-emerald-900">One-Click Downstream Exports</span>' +
      '          <select id="sw-export-bn-mode" data-sw-field="exportBnMode" class="input-sm">' +
      '            <option value="by-station">BN: Group by Station</option>' +
      '            <option value="sum-elements">BN: Sum Elements → 1 Stn</option>' +
      '          </select>' +
      '        </div>' +
      '        <div class="flex flex-wrap gap-2">' +
      '          <button type="button" data-action="sw-export-bn" class="btn btn-primary btn-sm">Export → Bottleneck</button>' +
      '          <button type="button" data-action="sw-export-rpw" class="btn btn-blue btn-sm">Export → RPW Balance</button>' +
      '          <button type="button" data-action="sw-export-smed" class="btn btn-secondary btn-sm">Export → SMED</button>' +
      '        </div>' +
      '      </div>' +
      '    </div>' +
      '    <div class="card-chart">' +
      '      <h3 class="sub-heading">VA / NVA / WAIT Time Composition (sec)</h3>' +
      '      <div class="chart-box" style="height:13.5rem;"><canvas id="chart-sw-breakdown"></canvas></div>' +
      '    </div>' +
      '  </div>' +
      '  <div class="lg-col-span-7 space-y-5">' +
      '    <div id="sw-kpis" class="grid grid-cols-2 sm-grid-cols-4 gap-3"></div>' +
      '    <div class="card">' +
      '      <div class="flex flex-wrap items-center justify-between gap-2">' +
      '        <div>' +
      '          <h3 class="section-heading">Recorded Element Laps</h3>' +
      '          <p class="mt-0-5 text-xs text-slate-500">Edit duration, category, or SMED tag inline; statistics update immediately.</p>' +
      '        </div>' +
      '        <button type="button" data-action="sw-clear-laps" class="btn btn-secondary btn-sm">Clear All Laps</button>' +
      '      </div>' +
      '      <div class="mt-3 table-scroll">' +
      '        <table class="data-table">' +
      '          <thead><tr><th>#</th><th>Element</th><th>Station</th><th>Sec</th><th>Category</th><th>SMED</th><th></th></tr></thead>' +
      '          <tbody id="sw-laps-tbody"></tbody>' +
      '        </table>' +
      '      </div>' +
      '    </div>' +
      '    <div class="card">' +
      '      <h3 class="sub-heading">Element Study Summary (Mean / Min / Max)</h3>' +
      '      <div class="mt-2 table-wrap">' +
      '        <table class="data-table">' +
      '          <thead><tr><th>Element</th><th>n</th><th>Mean (s)</th><th>Min (s)</th><th>Max (s)</th><th>Cat</th><th>Tag</th></tr></thead>' +
      '          <tbody id="sw-summary-tbody" class="font-mono"></tbody>' +
      '        </table>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '</div>';
  }

  function renderStopwatch(ctx) {
    var mount = document.getElementById('mount-stopwatch');
    if (!mount) return;
    var state = ctx.getState();
    ensureOpsState(state);
    ensureStopwatchShell(mount);

    var sw = state.stopwatch;
    var activeEl = document.activeElement;

    function syncField(id, val) {
      var el = document.getElementById(id);
      if (el && el !== activeEl) el.value = val;
    }

    syncField('sw-el-name', sw.elementName);
    syncField('sw-st-name', sw.stationName);
    syncField('sw-cat', sw.category);
    syncField('sw-smed-tag', sw.smedTag);
    syncField('sw-manual-sec', sw.manualSec);
    syncField('sw-export-bn-mode', sw.exportBnMode || 'by-station');

    var disp = document.getElementById('sw-timer-display');
    if (disp) disp.textContent = formatStopwatchMs(getElapsedMs());
    var runPill = document.getElementById('sw-run-pill');
    if (runPill) runPill.textContent = swRuntime.running ? 'RUNNING' : (swRuntime.elapsedBeforeMs > 0 ? 'PAUSED' : 'READY');

    var stats = CalcV2.computeLapStatistics(sw.laps);
    var kpisEl = document.getElementById('sw-kpis');
    if (kpisEl) {
      if (!stats.valid) {
        kpisEl.innerHTML =
          '<div class="card-compact"><div class="kpi-label">Lap Count</div><div class="kpi-value-sm">0</div><div class="kpi-sub">Record a lap</div></div>' +
          '<div class="card-compact"><div class="kpi-label">Mean / CV</div><div class="kpi-value-sm">—</div><div class="kpi-sub">σ / μ</div></div>' +
          '<div class="card-compact"><div class="kpi-label">VA / NVA / Wait</div><div class="kpi-value-sm">—</div><div class="kpi-sub">Time split</div></div>' +
          '<div class="card-dark"><div class="kpi-label text-slate-300">Int vs Ext</div><div class="kpi-value-sm text-white">—</div><div class="kpi-sub text-slate-300">SMED min</div></div>';
      } else {
        kpisEl.innerHTML =
          '<div class="card-compact"><div class="kpi-label">Lap Count</div><div class="kpi-value-sm tabular-nums">' + stats.lapCount + '</div><div class="kpi-sub font-mono">Total ' + stats.totalSec.toFixed(1) + 's</div></div>' +
          '<div class="card-compact"><div class="kpi-label">Mean / CV</div><div class="kpi-value-sm tabular-nums">' + stats.meanSec.toFixed(2) + 's</div><div class="kpi-sub font-mono">CV ' + (stats.cv * 100).toFixed(1) + '% · σ ' + stats.stdSec.toFixed(2) + 's</div></div>' +
          '<div class="card-compact"><div class="kpi-label">VA / NVA / Wait</div><div class="kpi-value-sm tabular-nums text-emerald-700">' + stats.vaPct.toFixed(0) + '% VA</div><div class="kpi-sub font-mono">NVA ' + stats.nvaPct.toFixed(0) + '% · Wait ' + stats.waitPct.toFixed(0) + '%</div></div>' +
          '<div class="card-dark"><div class="kpi-label text-slate-300">Int vs Ext Min</div><div class="kpi-value-sm tabular-nums text-white">' + stats.internalMin.toFixed(2) + 'm</div><div class="kpi-sub font-mono text-slate-300">Ext ' + stats.externalMin.toFixed(2) + 'm</div></div>';
      }
    }

    var tbody = document.getElementById('sw-laps-tbody');
    if (tbody && !(activeEl && tbody.contains(activeEl))) {
      if (!sw.laps.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-xs text-slate-500" style="text-align:center;padding:1rem;">No laps recorded yet. Click Start + Split Lap or Add Manual Lap.</td></tr>';
      } else {
        tbody.innerHTML = sw.laps.map(function (lap, idx) {
          var secVal = lap.durationMs != null ? (num(lap.durationMs, 0) / 1000) : num(lap.durationSec, 0);
          return '<tr>' +
            '<td class="font-mono">' + (idx + 1) + '</td>' +
            '<td><input type="text" class="input-sm w-32" data-sw-lap-field="elementName" data-idx="' + idx + '" value="' + esc(ctx, lap.elementName) + '" /></td>' +
            '<td><input type="text" class="input-sm w-24" data-sw-lap-field="stationName" data-idx="' + idx + '" value="' + esc(ctx, lap.stationName || '') + '" /></td>' +
            '<td><input type="number" min="0.1" step="0.1" class="input-sm w-16" data-sw-lap-field="durationSec" data-idx="' + idx + '" value="' + secVal.toFixed(2) + '" /></td>' +
            '<td><select class="input-sm" data-sw-lap-field="category" data-idx="' + idx + '">' +
              '<option value="VA"' + (lap.category === 'VA' ? ' selected' : '') + '>VA</option>' +
              '<option value="NVA"' + (lap.category === 'NVA' ? ' selected' : '') + '>NVA</option>' +
              '<option value="WAIT"' + (lap.category === 'WAIT' ? ' selected' : '') + '>WAIT</option>' +
            '</select></td>' +
            '<td><select class="input-sm" data-sw-lap-field="smedTag" data-idx="' + idx + '">' +
              '<option value="Internal"' + (lap.smedTag === 'Internal' ? ' selected' : '') + '>Internal</option>' +
              '<option value="External"' + (lap.smedTag === 'External' ? ' selected' : '') + '>External</option>' +
            '</select></td>' +
            '<td><button type="button" class="rpw-del-btn" data-action="sw-del-lap" data-idx="' + idx + '" title="Delete lap">×</button></td>' +
            '</tr>';
        }).join('');
      }
    }

    var sumTbody = document.getElementById('sw-summary-tbody');
    if (sumTbody) {
      if (!stats.valid || !stats.elementSummary.length) {
        sumTbody.innerHTML = '<tr><td colspan="7" class="text-xs text-slate-500">No element summary available.</td></tr>';
      } else {
        sumTbody.innerHTML = stats.elementSummary.map(function (el) {
          var badgeCls = el.category === 'VA' ? 'badge-ok' : (el.category === 'NVA' ? 'badge-high-amber' : 'badge-critical');
          return '<tr>' +
            '<td class="font-sans font-semibold">' + esc(ctx, el.elementName) + '</td>' +
            '<td>' + el.count + '</td>' +
            '<td>' + el.meanSec.toFixed(2) + '</td>' +
            '<td>' + el.minSec.toFixed(2) + '</td>' +
            '<td>' + el.maxSec.toFixed(2) + '</td>' +
            '<td><span class="badge ' + badgeCls + '">' + esc(ctx, el.category) + '</span></td>' +
            '<td>' + esc(ctx, el.smedTag) + '</td>' +
            '</tr>';
        }).join('');
      }
    }

    if (state.activeTab === 'stopwatch' && typeof ctx.renderChart === 'function') {
      ctx.renderChart('stopwatchBreakdown', 'chart-sw-breakdown', {
        type: 'bar',
        data: {
          labels: ['VA (Value-Add)', 'NVA (Motion/Waste)', 'WAIT (Delay)'],
          datasets: [{
            label: 'Total Seconds',
            data: stats.valid ? [Number(stats.vaSec.toFixed(2)), Number(stats.nvaSec.toFixed(2)), Number(stats.waitSec.toFixed(2))] : [0, 0, 0],
            backgroundColor: ['#10b981', '#f59e0b', '#e11d48'],
            borderRadius: 6
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: { y: { beginAtZero: true, title: { display: true, text: 'Seconds' } } }
        }
      });
    }
  }

  function bindStopwatchEvents(mount, ctx) {
    if (isMountBound(mount)) return;
    markMountBound(mount);

    mount.addEventListener('input', function (e) {
      var field = e.target && e.target.dataset && e.target.dataset.swField;
      if (!field) return;
      var state = ctx.getState();
      ensureOpsState(state);
      if (field === 'manualSec') {
        state.stopwatch.manualSec = Math.max(0.1, num(e.target.value, 15));
      } else {
        state.stopwatch[field] = e.target.value;
      }
      ctx.persistState();
    });

    mount.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.dataset) return;
      var state = ctx.getState();
      ensureOpsState(state);

      if (t.dataset.swField) {
        state.stopwatch[t.dataset.swField] = t.dataset.swField === 'manualSec'
          ? Math.max(0.1, num(t.value, 15))
          : t.value;
        ctx.persistState();
        renderStopwatch(ctx);
        return;
      }

      if (t.dataset.swLapField) {
        var idx = Number(t.dataset.idx);
        var lap = state.stopwatch.laps[idx];
        if (!lap) return;
        var f = t.dataset.swLapField;
        if (f === 'durationSec') {
          var sec = Math.max(0.1, num(t.value, 1));
          lap.durationSec = sec;
          delete lap.durationMs;
        } else {
          lap[f] = t.value;
        }
        ctx.persistState();
        renderStopwatch(ctx);
      }
    });

    mount.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      if (!btn) return;
      var action = btn.dataset.action;
      var state = ctx.getState();
      ensureOpsState(state);
      var sw = state.stopwatch;

      if (action === 'sw-start') {
        if (!swRuntime.running) {
          swRuntime.running = true;
          swRuntime.startPerf = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
          startStopwatchLoop();
          renderStopwatch(ctx);
        }
      } else if (action === 'sw-pause') {
        if (swRuntime.running) {
          swRuntime.elapsedBeforeMs = getElapsedMs();
          swRuntime.running = false;
          stopStopwatchLoop();
          renderStopwatch(ctx);
        }
      } else if (action === 'sw-reset') {
        swRuntime.running = false;
        swRuntime.elapsedBeforeMs = 0;
        swRuntime.startPerf = 0;
        stopStopwatchLoop();
        renderStopwatch(ctx);
      } else if (action === 'sw-split') {
        var ms = getElapsedMs();
        var sec = Math.max(0.1, Number((ms / 1000).toFixed(2)));
        sw.laps.push({
          id: 'lap-' + Date.now() + '-' + (sw.laps.length + 1),
          index: sw.laps.length + 1,
          elementName: (sw.elementName || '').trim() || ('Element ' + (sw.laps.length + 1)),
          stationName: (sw.stationName || '').trim(),
          durationMs: Math.max(100, Math.round(ms)),
          durationSec: sec,
          category: sw.category || 'VA',
          smedTag: sw.smedTag || 'Internal'
        });
        if (swRuntime.running) {
          swRuntime.elapsedBeforeMs = 0;
          swRuntime.startPerf = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        } else {
          swRuntime.elapsedBeforeMs = 0;
        }
        ctx.persistState();
        renderStopwatch(ctx);
        ctx.showToast('Lap #' + sw.laps.length + ' recorded (' + sec.toFixed(2) + 's).');
      } else if (action === 'sw-add-manual' || action === 'sw-add-sim') {
        var baseSec = Math.max(0.2, num(sw.manualSec, 15));
        var addedSec = action === 'sw-add-sim'
          ? Number(Math.max(0.5, baseSec * (0.85 + Math.random() * 0.3)).toFixed(2))
          : Number(baseSec.toFixed(2));
        sw.laps.push({
          id: 'lap-' + Date.now() + '-' + (sw.laps.length + 1),
          index: sw.laps.length + 1,
          elementName: (sw.elementName || '').trim() || ('Element ' + (sw.laps.length + 1)),
          stationName: (sw.stationName || '').trim(),
          durationSec: addedSec,
          category: sw.category || 'VA',
          smedTag: sw.smedTag || 'Internal'
        });
        ctx.persistState();
        renderStopwatch(ctx);
        ctx.showToast('Added lap "' + sw.laps[sw.laps.length - 1].elementName + '" (' + addedSec.toFixed(2) + 's).');
      } else if (action === 'sw-del-lap') {
        var dIdx = Number(btn.dataset.idx);
        if (Number.isFinite(dIdx) && dIdx >= 0 && dIdx < sw.laps.length) {
          sw.laps.splice(dIdx, 1);
          ctx.persistState();
          renderStopwatch(ctx);
        }
      } else if (action === 'sw-clear-laps') {
        sw.laps = [];
        ctx.persistState();
        renderStopwatch(ctx);
        ctx.showToast('Cleared stopwatch laps.');
      } else if (action === 'sw-export-bn') {
        var bnExp = CalcV2.exportLapsToBottleneck(sw.laps, { mode: sw.exportBnMode || 'by-station' });
        if (!bnExp.valid || !bnExp.stations.length) {
          ctx.showToast('Record at least one lap before exporting.');
          return;
        }
        state.bnStations = bnExp.stations.map(function (s) { return { name: s.name, cycleSec: s.cycleSec }; });
        ctx.persistState();
        ctx.renderAll();
        ctx.switchTab('bottleneck');
        ctx.showToast('Exported ' + bnExp.stations.length + ' station(s) to Bottleneck Finder.');
      } else if (action === 'sw-export-rpw') {
        var rpwExp = CalcV2.exportLapsToRPW(sw.laps, { sequentialPreds: true });
        if (!rpwExp.valid || !rpwExp.tasks.length) {
          ctx.showToast('Record at least one lap before exporting.');
          return;
        }
        state.rpwTasks = rpwExp.tasks.map(function (t) {
          return { id: t.id, name: t.name, time: t.time, preds: t.preds.slice(), category: t.category };
        });
        state.yamazumi.stations = buildStationsFromRPW(state.rpwTasks, state.rpwTaktSec);
        ctx.persistState();
        ctx.renderAll();
        ctx.switchTab('balancing');
        ctx.showToast('Exported ' + rpwExp.tasks.length + ' task(s) to Line Balancing & Yamazumi.');
      } else if (action === 'sw-export-smed') {
        var smedExp = CalcV2.exportLapsToSMED(sw.laps);
        if (!smedExp.valid || !smedExp.tasks.length) {
          ctx.showToast('Record at least one lap before exporting.');
          return;
        }
        if (!state.smed) state.smed = { changeoversPerDay: 4, workingDaysPerYear: 250, tasks: [], improvements: [] };
        state.smed.tasks = smedExp.tasks.map(function (t) {
          return { name: t.name, minutes: t.minutes, tag: t.tag };
        });
        ctx.persistState();
        ctx.renderAll();
        ctx.switchTab('smed');
        ctx.showToast('Exported ' + smedExp.tasks.length + ' element(s) to SMED Audit.');
      }
    });
  }

  // -------------------------------------------------------------------------
  // 2. R2 — Interactive Yamazumi DnD, Exact vs RPW & Mixed-Model (#mount-yamazumi-panel)
  // -------------------------------------------------------------------------
  function reconcileYamazumiStations(state) {
    ensureOpsState(state);
    var rpwTasks = Array.isArray(state.rpwTasks) ? state.rpwTasks : [];
    var taskById = {};
    rpwTasks.forEach(function (t) {
      if (t && t.id != null) {
        taskById[String(t.id).trim()] = {
          id: String(t.id).trim(),
          name: t.name,
          time: Math.max(0.0001, num(t.time, 1)),
          preds: Array.isArray(t.preds) ? t.preds.slice() : []
        };
      }
    });

    var stations = state.yamazumi.stations;
    if (!Array.isArray(stations) || stations.length === 0) {
      state.yamazumi.stations = buildStationsFromRPW(rpwTasks, state.rpwTaktSec);
      return;
    }

    var seen = {};
    var cleaned = [];
    for (var s = 0; s < stations.length; s++) {
      var st = stations[s] || {};
      var newTasks = [];
      var rawT = Array.isArray(st.tasks) ? st.tasks : [];
      for (var k = 0; k < rawT.length; k++) {
        var tid = rawT[k] && rawT[k].id != null ? String(rawT[k].id).trim() : '';
        if (tid && taskById[tid] && !seen[tid]) {
          seen[tid] = true;
          newTasks.push(clone(taskById[tid]));
        }
      }
      cleaned.push({ index: s + 1, tasks: newTasks });
    }

    // Place any newly added RPW tasks not yet on the board into the last station (or Station 1)
    var missingIds = Object.keys(taskById).filter(function (id) { return !seen[id]; });
    if (missingIds.length > 0) {
      if (cleaned.length === 0) cleaned.push({ index: 1, tasks: [] });
      missingIds.forEach(function (id) {
        cleaned[cleaned.length - 1].tasks.push(clone(taskById[id]));
      });
    }

    state.yamazumi.stations = cleaned;
  }

  function ensureYamazumiShell(mount) {
    if (mount.dataset.opsShellReady === '1') return;
    mount.dataset.opsShellReady = '1';
    mount.innerHTML =
      '<div class="space-y-5">' +
      '  <!-- Interactive Yamazumi Board -->' +
      '  <div class="card space-y-4">' +
      '    <div class="flex flex-wrap items-center justify-between gap-2">' +
      '      <div>' +
      '        <h2 class="section-heading">Interactive Yamazumi Stacked-Bar Board</h2>' +
      '        <p class="mt-0-5 text-xs text-slate-500">Drag task blocks across stations (or use ←/→) to rebalance cycle loads below Takt while checking precedence constraints.</p>' +
      '      </div>' +
      '      <div class="flex flex-wrap items-center gap-2">' +
      '        <button type="button" data-action="ym-add-station" class="btn btn-secondary btn-sm">+ New Station</button>' +
      '        <button type="button" data-action="ym-reset-rpw" class="btn btn-secondary btn-sm">Reset to RPW</button>' +
      '        <button type="button" data-action="ym-apply-exact" class="btn btn-primary btn-sm">Apply Exact Solution</button>' +
      '      </div>' +
      '    </div>' +
      '    <div id="ym-precedence-alert" class="hidden subbox-rose text-xs text-rose-950" role="alert"></div>' +
      '    <div id="ym-kpis" class="grid grid-cols-2 sm-grid-cols-4 gap-3"></div>' +
      '    <div id="yamazumi-board" class="flex flex-wrap gap-3" style="align-items:stretch;"></div>' +
      '  </div>' +
      '  <!-- Exact Branch-and-Bound vs RPW Comparison -->' +
      '  <div class="card space-y-3">' +
      '    <div class="flex flex-wrap items-center justify-between gap-2">' +
      '      <div>' +
      '        <h2 class="section-heading">Exact Branch-and-Bound vs. RPW Heuristic</h2>' +
      '        <p class="mt-0-5 text-xs text-slate-500">Deterministic SALBP-1 solver minimizing station count and Smoothness Index.</p>' +
      '      </div>' +
      '      <div class="flex flex-wrap items-center gap-2">' +
      '        <button type="button" data-action="ym-load-subopt-demo" class="btn btn-secondary btn-sm">Load RPW-Suboptimal Demo</button>' +
      '        <button type="button" data-action="ym-apply-exact" class="btn btn-blue btn-sm">Apply Exact Assignment</button>' +
      '      </div>' +
      '    </div>' +
      '    <div id="ym-exact-compare"></div>' +
      '  </div>' +
      '  <!-- Mixed-Model Line Balancing -->' +
      '  <div class="card space-y-4">' +
      '    <div class="flex flex-wrap items-center justify-between gap-2">' +
      '      <div>' +
      '        <h2 class="section-heading">Mixed-Model Line Balancing</h2>' +
      '        <p class="mt-0-5 text-xs text-slate-500">Balance shared stations across product variants using demand-weighted cycle times and inspect per-model peak loads.</p>' +
      '      </div>' +
      '      <div class="flex flex-wrap items-center gap-2">' +
      '        <div class="flex items-center gap-1">' +
      '          <label for="ym-mm-takt" class="field-label" style="margin:0;">Takt (s)</label>' +
      '          <input id="ym-mm-takt" data-ym-mm-field="taktSec" type="number" min="1" step="1" class="input-sm w-16" />' +
      '        </div>' +
      '        <button type="button" data-action="ym-mm-add-model" class="btn btn-secondary btn-sm">+ Model</button>' +
      '        <button type="button" data-action="ym-mm-add-task" class="btn btn-primary btn-sm">+ Task</button>' +
      '      </div>' +
      '    </div>' +
      '    <div class="grid grid-cols-1 lg-grid-cols-12 gap-4">' +
      '      <div class="lg-col-span-5 space-y-3">' +
      '        <div class="table-wrap">' +
      '          <table class="data-table">' +
      '            <thead><tr><th>Model</th><th>Demand / Shift</th><th>Share</th><th></th></tr></thead>' +
      '            <tbody id="ym-mm-models-tbody"></tbody>' +
      '          </table>' +
      '        </div>' +
      '        <div class="table-scroll">' +
      '          <table class="data-table">' +
      '            <thead id="ym-mm-tasks-thead"></thead>' +
      '            <tbody id="ym-mm-tasks-tbody"></tbody>' +
      '          </table>' +
      '        </div>' +
      '      </div>' +
      '      <div class="lg-col-span-7 space-y-3">' +
      '        <div id="ym-mm-kpis" class="grid grid-cols-2 sm-grid-cols-4 gap-3"></div>' +
      '        <div id="ym-mm-warning" class="hidden subbox-rose text-xs text-rose-950"></div>' +
      '        <div id="ym-mm-stations" class="space-y-2"></div>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '</div>';
  }

  function renderYamazumi(ctx) {
    var mount = document.getElementById('mount-yamazumi-panel');
    if (!mount) return;
    var state = ctx.getState();
    ensureOpsState(state);
    reconcileYamazumiStations(state);
    ensureYamazumiShell(mount);

    var takt = Math.max(1, num(state.rpwTaktSec, 40));
    var stations = state.yamazumi.stations;
    var evalRes = CalcV2.evaluateStationBalance(stations, takt);

    // Precedence alert
    var alertEl = document.getElementById('ym-precedence-alert');
    if (alertEl) {
      if (evalRes.valid && !evalRes.isPrecedenceValid) {
        alertEl.classList.remove('hidden');
        alertEl.innerHTML = '<strong>Precedence Violation(s) Detected:</strong> ' +
          evalRes.precedenceViolations.map(function (v) {
            return esc(ctx, v.taskId) + ' (Station ' + v.taskStation + ') requires ' + esc(ctx, v.predId) + ' (Station ' + v.predStation + ')';
          }).join(' · ');
      } else {
        alertEl.classList.add('hidden');
        alertEl.textContent = '';
      }
    }

    // Board KPIs
    var kpisEl = document.getElementById('ym-kpis');
    if (kpisEl) {
      if (evalRes.valid) {
        kpisEl.innerHTML =
          '<div class="card-compact"><div class="kpi-label">Active Stations</div><div class="kpi-value-sm tabular-nums">' + evalRes.nActual + ' / ' + evalRes.nMin + ' min</div><div class="kpi-sub font-mono">Total ' + evalRes.totalWork.toFixed(1) + 's</div></div>' +
          '<div class="card-compact"><div class="kpi-label">Balance Efficiency</div><div class="kpi-value-sm tabular-nums text-emerald-700">' + (evalRes.efficiency * 100).toFixed(1) + '%</div><div class="kpi-sub font-mono">Delay ' + (evalRes.balanceDelay * 100).toFixed(1) + '%</div></div>' +
          '<div class="card-compact"><div class="kpi-label">Smoothness Index</div><div class="kpi-value-sm tabular-nums">' + evalRes.smoothnessIndex.toFixed(2) + '</div><div class="kpi-sub font-mono">Takt ' + takt + 's</div></div>' +
          '<div class="card-compact"><div class="kpi-label">Precedence Check</div><div class="kpi-value-sm ' + (evalRes.isPrecedenceValid ? 'text-emerald-700' : 'text-rose-700') + '">' + (evalRes.isPrecedenceValid ? 'VALID' : evalRes.precedenceViolations.length + ' ERR') + '</div><div class="kpi-sub">DAG topological check</div></div>';
      } else {
        kpisEl.innerHTML = '<div class="col-span-2 text-xs text-slate-500">Add RPW tasks to evaluate station balance.</div>';
      }
    }

    // Yamazumi Stacked-Bar Columns
    var boardEl = document.getElementById('yamazumi-board');
    if (boardEl) {
      var maxStationLoad = stations.reduce(function (mx, st) {
        var ld = (st.tasks || []).reduce(function (s, t) { return s + num(t.time, 0); }, 0);
        return Math.max(mx, ld);
      }, takt);
      var chartHeightPx = 180;
      var scaleMax = Math.max(takt * 1.15, maxStationLoad * 1.05, 1);
      var taktFromBottomPx = Math.round((takt / scaleMax) * chartHeightPx);
      var palette = ['#2563eb', '#059669', '#d97706', '#7c3aed', '#0891b2', '#db2777'];
      var dark = isDark(ctx);

      var evalByIdx = {};
      if (evalRes.valid) {
        evalRes.stations.forEach(function (st) { evalByIdx[st.index] = st; });
      }

      boardEl.innerHTML = stations.map(function (st, sIdx) {
        var stNum = sIdx + 1;
        var tasks = st.tasks || [];
        var load = tasks.reduce(function (s, t) { return s + num(t.time, 0); }, 0);
        var idle = Math.max(0, takt - load);
        var overTakt = load > takt + 1e-9;
        var borderCol = overTakt ? '#e11d48' : (dark ? '#334155' : '#cbd5e1');
        var bgCol = overTakt ? 'rgba(225,29,72,0.06)' : (dark ? '#111827' : '#f8fafc');

        var blocksHtml = tasks.map(function (t, tIdx) {
          var blockH = Math.max(24, Math.round((num(t.time, 0) / scaleMax) * chartHeightPx));
          var col = palette[(sIdx + tIdx) % palette.length];
          var predsTxt = (t.preds && t.preds.length) ? (' ← ' + t.preds.join(',')) : '';
          return '<div class="ym-task-block" draggable="true" data-task-id="' + esc(ctx, t.id) + '" data-station-idx="' + sIdx + '" ' +
            'style="min-height:' + blockH + 'px;background:' + col + ';color:#fff;border-radius:0.35rem;padding:0.25rem 0.4rem;cursor:grab;display:flex;align-items:center;justify-content:space-between;gap:0.25rem;font-size:0.7rem;box-shadow:0 1px 2px rgba(0,0,0,0.16);">' +
            '<div class="truncate"><strong>' + esc(ctx, t.id) + '</strong> <span class="font-mono">' + Number(t.time).toFixed(1).replace(/\.0$/, '') + 's</span>' +
            (predsTxt ? '<span style="opacity:0.8;font-size:0.62rem;">' + esc(ctx, predsTxt) + '</span>' : '') + '</div>' +
            '<div class="flex shrink-0 gap-1">' +
            (sIdx > 0 ? '<button type="button" data-action="ym-move-left" data-task-id="' + esc(ctx, t.id) + '" data-station-idx="' + sIdx + '" title="Move left" style="background:rgba(255,255,255,0.22);border:none;color:#fff;border-radius:3px;padding:0 4px;cursor:pointer;font-size:0.68rem;">←</button>' : '') +
            (sIdx < stations.length - 1 ? '<button type="button" data-action="ym-move-right" data-task-id="' + esc(ctx, t.id) + '" data-station-idx="' + sIdx + '" title="Move right" style="background:rgba(255,255,255,0.22);border:none;color:#fff;border-radius:3px;padding:0 4px;cursor:pointer;font-size:0.68rem;">→</button>' : '') +
            '</div></div>';
        }).join('');

        return '<div class="ym-station-col" data-station-idx="' + sIdx + '" style="flex:1 1 11.5rem;min-width:11rem;max-width:16rem;border:1.5px solid ' + borderCol + ';background:' + bgCol + ';border-radius:0.5rem;padding:0.6rem;display:flex;flex-direction:column;justify-content:space-between;">' +
          '<div class="flex items-center justify-between gap-1" style="margin-bottom:0.45rem;">' +
          '  <strong class="text-xs">Station ' + stNum + '</strong>' +
          '  <div class="flex items-center gap-1">' +
          '    <span class="badge ' + (overTakt ? 'badge-critical' : (tasks.length ? 'badge-ok' : 'badge-moderate')) + '">' + (overTakt ? 'OVER TAKT' : (tasks.length ? 'OK' : 'EMPTY')) + '</span>' +
          (tasks.length === 0 && stations.length > 1 ? '<button type="button" class="rpw-del-btn" data-action="ym-del-station" data-station-idx="' + sIdx + '" title="Remove empty station">×</button>' : '') +
          '  </div>' +
          '</div>' +
          '<div style="position:relative;min-height:' + chartHeightPx + 'px;display:flex;flex-direction:column-reverse;gap:3px;padding:0.35rem;border-radius:0.375rem;border:1px dashed ' + (dark ? '#334155' : '#cbd5e1') + ';background:' + (dark ? 'rgba(15,23,42,0.45)' : 'rgba(255,255,255,0.75)') + ';">' +
          '  <div style="position:absolute;left:0;right:0;bottom:' + taktFromBottomPx + 'px;border-top:2px dashed #e11d48;pointer-events:none;z-index:2;"><span style="position:absolute;right:4px;top:-14px;font-size:9px;font-family:monospace;font-weight:700;color:#e11d48;">Takt ' + takt + 's</span></div>' +
          (tasks.length ? blocksHtml : '<div class="text-11 text-slate-400" style="margin:auto;text-align:center;">Drop tasks here</div>') +
          '</div>' +
          '<div class="flex justify-between font-mono text-11" style="margin-top:0.45rem;">' +
          '  <span>Load: <strong>' + load.toFixed(1).replace(/\.0$/, '') + 's</strong></span>' +
          '  <span class="' + (overTakt ? 'text-rose-700 font-bold' : 'text-slate-500') + '">' + (overTakt ? ('+' + (load - takt).toFixed(1) + 's') : ('Idle ' + idle.toFixed(1).replace(/\.0$/, '') + 's')) + '</span>' +
          '</div>' +
          '</div>';
      }).join('');
    }

    // Exact vs RPW Comparison
    var cmpEl = document.getElementById('ym-exact-compare');
    if (cmpEl) {
      var cmp = CalcV2.compareExactVsRPW(state.rpwTasks, takt);
      if (!cmp.valid) {
        cmpEl.innerHTML = '<div class="text-xs text-slate-500">Provide valid RPW tasks and Takt &gt; 0 to compare solvers.</div>';
      } else {
        var rpw = cmp.rpw;
        var ex = cmp.exact;
        cmpEl.innerHTML =
          '<div class="grid grid-cols-1 md-grid-cols-3 gap-3">' +
          '  <div class="subbox-slate text-xs space-y-1">' +
          '    <div class="font-bold uppercase text-11 text-slate-500">RPW Heuristic</div>' +
          '    <div class="font-mono">Stations: <strong>' + rpw.nActual + '</strong> (Min ' + rpw.nMin + ')</div>' +
          '    <div class="font-mono">Efficiency: <strong>' + (rpw.efficiency * 100).toFixed(2) + '%</strong></div>' +
          '    <div class="font-mono">Balance Delay: <strong>' + (rpw.balanceDelay * 100).toFixed(2) + '%</strong></div>' +
          '    <div class="font-mono">Smoothness (SI): <strong>' + rpw.smoothnessIndex.toFixed(2) + '</strong></div>' +
          '  </div>' +
          '  <div class="' + (cmp.exactImproved ? 'card-emerald' : 'subbox-blue') + ' text-xs space-y-1">' +
          '    <div class="flex items-center justify-between"><span class="font-bold uppercase text-11">Exact Branch &amp; Bound</span>' +
          '    <span class="badge ' + (ex.isExact ? 'badge-ok' : 'badge-high-amber') + '">' + (ex.isExact ? 'PROVEN OPTIMAL' : 'BUDGET CAP') + '</span></div>' +
          '    <div class="font-mono">Stations: <strong>' + ex.nActual + '</strong> (Min ' + ex.nMin + ')</div>' +
          '    <div class="font-mono">Efficiency: <strong>' + (ex.efficiency * 100).toFixed(2) + '%</strong></div>' +
          '    <div class="font-mono">Balance Delay: <strong>' + (ex.balanceDelay * 100).toFixed(2) + '%</strong></div>' +
          '    <div class="font-mono">Smoothness (SI): <strong>' + ex.smoothnessIndex.toFixed(2) + '</strong> · Nodes: ' + ex.nodesVisited + '</div>' +
          '  </div>' +
          '  <div class="subbox-slate text-xs space-y-1">' +
          '    <div class="font-bold uppercase text-11 text-slate-500">Solver Delta (Exact vs RPW)</div>' +
          '    <div class="font-mono">Stations Saved: <strong>' + cmp.stationDelta + '</strong></div>' +
          '    <div class="font-mono">Efficiency Gain: <strong class="' + (cmp.efficiencyGainPct > 0.01 ? 'text-emerald-700' : '') + '">' + (cmp.efficiencyGainPct >= 0 ? '+' : '') + cmp.efficiencyGainPct.toFixed(2) + '%</strong></div>' +
          '    <div class="font-mono">Delay Reduction: <strong>' + (cmp.delayReductionPct >= 0 ? '-' : '+') + Math.abs(cmp.delayReductionPct).toFixed(2) + '%</strong></div>' +
          '    <div class="font-mono">SI Improvement: <strong>' + cmp.smoothnessDelta.toFixed(2) + '</strong> · ' + (cmp.exactImproved ? '<span class="badge badge-ok">EXACT IMPROVED</span>' : '<span class="badge badge-moderate">TIED OPTIMAL</span>') + '</div>' +
          '  </div>' +
          '</div>';
      }
    }

    // Mixed-Model Balancing
    var mm = state.yamazumi.mixedModel;
    var mmTaktEl = document.getElementById('ym-mm-takt');
    if (mmTaktEl && mmTaktEl !== document.activeElement) mmTaktEl.value = mm.taktSec;

    var mmRes = CalcV2.computeMixedModelBalance(mm);
    var activeEl = document.activeElement;

    var mmModBody = document.getElementById('ym-mm-models-tbody');
    if (mmModBody && !(activeEl && mmModBody.contains(activeEl))) {
      var totalDem = mm.models.reduce(function (s, m) { return s + Math.max(0, num(m.demand, 0)); }, 0);
      mmModBody.innerHTML = mm.models.map(function (m, idx) {
        var share = totalDem > 0 ? ((Math.max(0, num(m.demand, 0)) / totalDem) * 100).toFixed(1) + '%' : '0%';
        return '<tr>' +
          '<td><input type="text" class="input-sm w-20" data-ym-mm-model="name" data-idx="' + idx + '" value="' + esc(ctx, m.name) + '" /></td>' +
          '<td><input type="number" min="0" step="5" class="input-sm w-20" data-ym-mm-model="demand" data-idx="' + idx + '" value="' + num(m.demand, 0) + '" /></td>' +
          '<td class="font-mono">' + share + '</td>' +
          '<td><button type="button" class="rpw-del-btn" data-action="ym-mm-del-model" data-idx="' + idx + '">×</button></td>' +
          '</tr>';
      }).join('');
    }

    var mmTasksThead = document.getElementById('ym-mm-tasks-thead');
    var mmTasksTbody = document.getElementById('ym-mm-tasks-tbody');
    if (mmTasksThead && mmTasksTbody && !(activeEl && mmTasksTbody.contains(activeEl))) {
      mmTasksThead.innerHTML = '<tr><th>Task</th><th>Preds</th>' +
        mm.models.map(function (m) { return '<th>' + esc(ctx, m.name) + ' (s)</th>'; }).join('') +
        '<th></th></tr>';
      mmTasksTbody.innerHTML = mm.tasks.map(function (t, idx) {
        return '<tr>' +
          '<td><input type="text" class="input-sm w-14" data-ym-mm-task="id" data-idx="' + idx + '" value="' + esc(ctx, t.id) + '" /></td>' +
          '<td><input type="text" class="input-sm w-16" data-ym-mm-task="preds" data-idx="' + idx + '" value="' + esc(ctx, (t.preds || []).join(',')) + '" /></td>' +
          mm.models.map(function (m) {
            var v = t.timesByModel && t.timesByModel[m.name] != null ? t.timesByModel[m.name] : 0;
            return '<td><input type="number" min="0" step="1" class="input-sm w-14" data-ym-mm-task-time="' + esc(ctx, m.name) + '" data-idx="' + idx + '" value="' + v + '" /></td>';
          }).join('') +
          '<td><button type="button" class="rpw-del-btn" data-action="ym-mm-del-task" data-idx="' + idx + '">×</button></td>' +
          '</tr>';
      }).join('');
    }

    var mmKpis = document.getElementById('ym-mm-kpis');
    var mmWarn = document.getElementById('ym-mm-warning');
    var mmStList = document.getElementById('ym-mm-stations');
    if (mmKpis && mmWarn && mmStList) {
      if (!mmRes.valid) {
        mmKpis.innerHTML = '<div class="col-span-2 text-xs text-slate-500">Enter valid models, demands (&gt;0), tasks, and takt (&gt;0).</div>';
        mmWarn.classList.add('hidden');
        mmStList.innerHTML = '';
      } else {
        var rpwW = mmRes.rpwWeighted;
        mmKpis.innerHTML =
          '<div class="card-compact"><div class="kpi-label">Weighted Eff (η)</div><div class="kpi-value-sm text-emerald-700">' + (rpwW.efficiency * 100).toFixed(1) + '%</div><div class="kpi-sub font-mono">' + rpwW.nActual + ' stations</div></div>' +
          '<div class="card-compact"><div class="kpi-label">Total Demand</div><div class="kpi-value-sm">' + mmRes.totalDemand + ' u</div><div class="kpi-sub font-mono">Takt ' + mmRes.taktSec + 's</div></div>' +
          '<div class="card-compact"><div class="kpi-label">Peak Model Load</div><div class="kpi-value-sm ' + (mmRes.hasModelOverload ? 'text-rose-700' : 'text-slate-900') + '">' + mmRes.peakModelLoad.toFixed(1) + 's</div><div class="kpi-sub">vs ' + mmRes.taktSec + 's Takt</div></div>' +
          '<div class="card-dark"><div class="kpi-label text-slate-300">Model Overload</div><div class="kpi-value-sm text-white">' + (mmRes.hasModelOverload ? 'ALERT' : 'NONE') + '</div><div class="kpi-sub text-slate-300">Per-model check</div></div>';

        if (mmRes.hasModelOverload) {
          var overloaded = mmRes.stations.filter(function (s) { return s.hasOverload; }).map(function (s) {
            return 'Station ' + s.index + ' (' + s.overTaktModels.join(', ') + ')';
          });
          mmWarn.classList.remove('hidden');
          mmWarn.textContent = 'Over-Takt Model Warning: Weighted load fits Takt, but specific variants exceed ' + mmRes.taktSec + 's on ' + overloaded.join('; ') + '.';
        } else {
          mmWarn.classList.add('hidden');
        }

        mmStList.innerHTML = mmRes.stations.map(function (st) {
          var modelBadges = mmRes.models.map(function (m) {
            var ld = st.modelLoads[m.name] || 0;
            var over = ld > mmRes.taktSec + 1e-9;
            return '<span class="badge ' + (over ? 'badge-critical' : 'badge-ok') + '">' + esc(ctx, m.name) + ': ' + ld.toFixed(1) + 's</span>';
          }).join(' ');
          return '<div class="rpw-station-row' + (st.hasOverload ? ' over-takt' : '') + '">' +
            '<div><strong>Station ' + st.index + ':</strong> ' + st.tasks.map(function (t) { return esc(ctx, t.id); }).join(' + ') +
            ' <span class="font-mono text-11 text-slate-500">(Wtd ' + st.load.toFixed(1) + 's)</span></div>' +
            '<div class="flex flex-wrap gap-1">' + modelBadges + '</div>' +
            '</div>';
        }).join('');
      }
    }
  }

  function moveYamazumiTask(state, taskId, fromIdx, toIdx) {
    var stations = state.yamazumi.stations;
    if (!stations[fromIdx] || !stations[toIdx] || fromIdx === toIdx) return false;
    var srcTasks = stations[fromIdx].tasks;
    var pos = -1;
    for (var i = 0; i < srcTasks.length; i++) {
      if (srcTasks[i].id === taskId) { pos = i; break; }
    }
    if (pos === -1) return false;
    var moved = srcTasks.splice(pos, 1)[0];
    stations[toIdx].tasks.push(moved);
    return true;
  }

  function bindYamazumiEvents(mount, ctx) {
    if (isMountBound(mount)) return;
    markMountBound(mount);

    // Drag and Drop on Yamazumi Board
    mount.addEventListener('dragstart', function (e) {
      var block = e.target.closest('.ym-task-block');
      if (!block) return;
      ymDrag.taskId = block.dataset.taskId;
      ymDrag.fromStationIdx = Number(block.dataset.stationIdx);
      block.style.opacity = '0.5';
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', ymDrag.taskId || '');
      }
    });

    mount.addEventListener('dragend', function (e) {
      var block = e.target.closest('.ym-task-block');
      if (block) block.style.opacity = '1';
      ymDrag.taskId = null;
      ymDrag.fromStationIdx = null;
    });

    mount.addEventListener('dragover', function (e) {
      var col = e.target.closest('.ym-station-col');
      if (!col) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    });

    mount.addEventListener('drop', function (e) {
      var col = e.target.closest('.ym-station-col');
      if (!col || !ymDrag.taskId) return;
      e.preventDefault();
      var toIdx = Number(col.dataset.stationIdx);
      var fromIdx = ymDrag.fromStationIdx;
      var state = ctx.getState();
      ensureOpsState(state);
      if (moveYamazumiTask(state, ymDrag.taskId, fromIdx, toIdx)) {
        ctx.persistState();
        renderYamazumi(ctx);
      }
      ymDrag.taskId = null;
      ymDrag.fromStationIdx = null;
    });

    mount.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.dataset) return;
      var state = ctx.getState();
      ensureOpsState(state);
      var mm = state.yamazumi.mixedModel;

      if (t.dataset.ymMmField === 'taktSec') {
        mm.taktSec = Math.max(1, num(t.value, 45));
        ctx.persistState();
        renderYamazumi(ctx);
      } else if (t.dataset.ymMmModel) {
        var mIdx = Number(t.dataset.idx);
        var model = mm.models[mIdx];
        if (!model) return;
        if (t.dataset.ymMmModel === 'name') {
          var oldName = model.name;
          var newName = String(t.value || '').trim() || oldName;
          if (newName !== oldName) {
            model.name = newName;
            mm.tasks.forEach(function (tk) {
              if (tk.timesByModel && Object.prototype.hasOwnProperty.call(tk.timesByModel, oldName)) {
                tk.timesByModel[newName] = tk.timesByModel[oldName];
                delete tk.timesByModel[oldName];
              }
            });
          }
        } else if (t.dataset.ymMmModel === 'demand') {
          model.demand = Math.max(0, num(t.value, 0));
        }
        ctx.persistState();
        renderYamazumi(ctx);
      } else if (t.dataset.ymMmTask) {
        var tIdx = Number(t.dataset.idx);
        var task = mm.tasks[tIdx];
        if (!task) return;
        if (t.dataset.ymMmTask === 'id') task.id = String(t.value || '').trim() || task.id;
        else if (t.dataset.ymMmTask === 'preds') {
          task.preds = String(t.value || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
        }
        ctx.persistState();
        renderYamazumi(ctx);
      } else if (t.dataset.ymMmTaskTime) {
        var ttIdx = Number(t.dataset.idx);
        var mName = t.dataset.ymMmTaskTime;
        var tk = mm.tasks[ttIdx];
        if (!tk) return;
        if (!tk.timesByModel) tk.timesByModel = {};
        tk.timesByModel[mName] = Math.max(0, num(t.value, 0));
        ctx.persistState();
        renderYamazumi(ctx);
      }
    });

    mount.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      if (!btn) return;
      var action = btn.dataset.action;
      var state = ctx.getState();
      ensureOpsState(state);

      if (action === 'ym-add-station') {
        state.yamazumi.stations.push({ index: state.yamazumi.stations.length + 1, tasks: [] });
        ctx.persistState();
        renderYamazumi(ctx);
      } else if (action === 'ym-del-station') {
        var dsIdx = Number(btn.dataset.stationIdx);
        if (state.yamazumi.stations[dsIdx] && state.yamazumi.stations[dsIdx].tasks.length === 0 && state.yamazumi.stations.length > 1) {
          state.yamazumi.stations.splice(dsIdx, 1);
          ctx.persistState();
          renderYamazumi(ctx);
        }
      } else if (action === 'ym-move-left' || action === 'ym-move-right') {
        var fromIdx = Number(btn.dataset.stationIdx);
        var toIdx = action === 'ym-move-left' ? fromIdx - 1 : fromIdx + 1;
        if (moveYamazumiTask(state, btn.dataset.taskId, fromIdx, toIdx)) {
          ctx.persistState();
          renderYamazumi(ctx);
        }
      } else if (action === 'ym-reset-rpw') {
        state.yamazumi.stations = buildStationsFromRPW(state.rpwTasks, state.rpwTaktSec);
        ctx.persistState();
        renderYamazumi(ctx);
        ctx.showToast('Yamazumi board reset to RPW assignment.');
      } else if (action === 'ym-apply-exact') {
        var exact = CalcV2.computeExactLineBalance(state.rpwTasks, state.rpwTaktSec);
        if (!exact.valid) {
          ctx.showToast('Provide valid RPW tasks and Takt > 0 first.');
          return;
        }
        state.yamazumi.stations = exact.stations.map(function (st, idx) {
          return {
            index: idx + 1,
            tasks: st.tasks.map(function (t) { return { id: t.id, time: t.time, preds: (t.preds || []).slice() }; })
          };
        });
        ctx.persistState();
        renderYamazumi(ctx);
        ctx.showToast('Applied Exact Branch-and-Bound solution (' + exact.nActual + ' stations).');
      } else if (action === 'ym-load-subopt-demo') {
        state.rpwTaktSec = 10;
        state.rpwTasks = [
          { id: 'T1', time: 4, preds: [] },
          { id: 'T2', time: 5, preds: ['T1'] },
          { id: 'T3', time: 6, preds: [] },
          { id: 'T4', time: 3, preds: [] },
          { id: 'T5', time: 2, preds: ['T2'] }
        ];
        state.yamazumi.stations = buildStationsFromRPW(state.rpwTasks, state.rpwTaktSec);
        ctx.persistState();
        ctx.renderAll();
        ctx.showToast('Loaded RPW-suboptimal benchmark (RPW: 3 stations vs Exact: 2 stations).');
      } else if (action === 'ym-mm-add-model') {
        var mm = state.yamazumi.mixedModel;
        var mName = 'M' + (mm.models.length + 1);
        mm.models.push({ name: mName, demand: 25 });
        mm.tasks.forEach(function (tk) {
          if (!tk.timesByModel) tk.timesByModel = {};
          tk.timesByModel[mName] = 15;
        });
        ctx.persistState();
        renderYamazumi(ctx);
      } else if (action === 'ym-mm-del-model') {
        var mm2 = state.yamazumi.mixedModel;
        var idx = Number(btn.dataset.idx);
        if (mm2.models.length > 1 && idx >= 0 && idx < mm2.models.length) {
          var removedName = mm2.models[idx].name;
          mm2.models.splice(idx, 1);
          mm2.tasks.forEach(function (tk) {
            if (tk.timesByModel) delete tk.timesByModel[removedName];
          });
          ctx.persistState();
          renderYamazumi(ctx);
        }
      } else if (action === 'ym-mm-add-task') {
        var mm3 = state.yamazumi.mixedModel;
        var timesByModel = {};
        mm3.models.forEach(function (m) { timesByModel[m.name] = 15; });
        mm3.tasks.push({ id: 'M' + (mm3.tasks.length + 1), preds: [], timesByModel: timesByModel });
        ctx.persistState();
        renderYamazumi(ctx);
      } else if (action === 'ym-mm-del-task') {
        var mm4 = state.yamazumi.mixedModel;
        var tidx = Number(btn.dataset.idx);
        if (mm4.tasks.length > 1 && tidx >= 0 && tidx < mm4.tasks.length) {
          mm4.tasks.splice(tidx, 1);
          ctx.persistState();
          renderYamazumi(ctx);
        }
      }
    });
  }

  // -------------------------------------------------------------------------
  // 3. R2 — Multi-Machine Job Shop (FJSP) & Setup-Matrix (#fjsp-panel)
  // -------------------------------------------------------------------------
  function formatEligibleMachines(elig) {
    return (elig || []).map(function (em) {
      return em.machine + ':' + em.procTime;
    }).join(', ');
  }

  function parseEligibleMachines(str) {
    var tokens = String(str || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    var out = [];
    for (var i = 0; i < tokens.length; i++) {
      var parts = tokens[i].split(':');
      if (parts.length >= 2) {
        var m = parts[0].trim();
        var pt = Number(parts[1].trim());
        if (m && Number.isFinite(pt) && pt >= 0) {
          out.push({ machine: m, procTime: pt });
        }
      }
    }
    return out;
  }

  function flattenSetupMatrix(setupMatrices) {
    var rows = [];
    var machines = Object.keys(setupMatrices || {});
    machines.forEach(function (m) {
      var mat = setupMatrices[m] || {};
      Object.keys(mat).forEach(function (fromFam) {
        var toMap = mat[fromFam] || {};
        Object.keys(toMap).forEach(function (toFam) {
          rows.push({
            machine: m,
            fromFamily: fromFam,
            toFamily: toFam,
            setupTime: num(toMap[toFam], 0)
          });
        });
      });
    });
    return rows;
  }

  function rebuildSetupMatrix(rows) {
    var out = {};
    rows.forEach(function (r) {
      var m = String(r.machine || '').trim();
      var fromFam = String(r.fromFamily || '').trim() || '__init__';
      var toFam = String(r.toFamily || '').trim();
      var st = Math.max(0, num(r.setupTime, 0));
      if (!m || !toFam) return;
      if (!out[m]) out[m] = {};
      if (!out[m][fromFam]) out[m][fromFam] = {};
      out[m][fromFam][toFam] = st;
    });
    return out;
  }

  function ensureFjspShell(mount) {
    if (mount.dataset.opsShellReady === '1') return;
    mount.dataset.opsShellReady = '1';
    mount.innerHTML =
      '<div class="card space-y-4">' +
      '  <div class="flex flex-wrap items-center justify-between gap-2">' +
      '    <div>' +
      '      <h2 class="section-heading">Multi-Machine Flexible Job Shop (FJSP) &amp; Setup-Matrix Scheduling</h2>' +
      '      <p class="mt-0-5 text-xs text-slate-500">Giffler-Thompson active scheduler with machine eligibility, intra-job routing precedence, and sequence-dependent changeover matrices.</p>' +
      '    </div>' +
      '    <div class="flex flex-wrap items-center gap-2">' +
      '      <label for="fjsp-rule" class="field-label" style="margin:0;">Dispatch Rule</label>' +
      '      <select id="fjsp-rule" data-fjsp-field="rule" class="input-sm">' +
      '        <option value="AUTO">AUTO (Best Makespan)</option>' +
      '        <option value="SPT">SPT (Shortest Proc)</option>' +
      '        <option value="EDD">EDD (Earliest Due)</option>' +
      '        <option value="MWR">MWR (Most Work Rem)</option>' +
      '        <option value="FIFO">FIFO (Arrival)</option>' +
      '      </select>' +
      '      <button type="button" data-action="fjsp-add-job" class="btn btn-primary btn-sm">+ Add Job</button>' +
      '    </div>' +
      '  </div>' +
      '  <div class="grid grid-cols-1 lg-grid-cols-12 gap-4">' +
      '    <div class="lg-col-span-5 space-y-4">' +
      '      <div>' +
      '        <label for="fjsp-machines" class="field-label">Machines (comma-separated)</label>' +
      '        <input id="fjsp-machines" data-fjsp-field="machines" type="text" class="input-base" placeholder="M1, M2, M3" />' +
      '      </div>' +
      '      <div>' +
      '        <div class="flex items-center justify-between">' +
      '          <span class="sub-heading">Jobs &amp; Operations Routing</span>' +
      '          <span class="text-10 font-mono text-slate-500">Format: M1:6, M2:8</span>' +
      '        </div>' +
      '        <div id="fjsp-jobs-list" class="mt-2 space-y-2"></div>' +
      '      </div>' +
      '      <div>' +
      '        <div class="flex items-center justify-between">' +
      '          <span class="sub-heading">Sequence-Dependent Setup Matrix</span>' +
      '          <button type="button" data-action="fjsp-add-setup" class="btn btn-secondary btn-sm">+ Setup Rule</button>' +
      '        </div>' +
      '        <div class="mt-2 table-scroll" style="max-height:14rem;">' +
      '          <table class="data-table">' +
      '            <thead><tr><th>Machine</th><th>From</th><th>To</th><th>Setup</th><th></th></tr></thead>' +
      '            <tbody id="fjsp-setup-tbody"></tbody>' +
      '          </table>' +
      '        </div>' +
      '      </div>' +
      '    </div>' +
      '    <div class="lg-col-span-7 space-y-4">' +
      '      <div id="fjsp-error" class="hidden subbox-rose text-xs text-rose-950"></div>' +
      '      <div id="fjsp-kpis" class="grid grid-cols-2 sm-grid-cols-4 gap-3"></div>' +
      '      <div class="subbox-slate">' +
      '        <div class="flex items-center justify-between mb-1"><span class="sub-heading">Interactive Machine Gantt Chart (Setup vs. Processing)</span><span class="text-10 font-mono text-slate-500">Dashed Amber = Setup · Solid = Proc</span></div>' +
      '        <div id="fjsp-gantt-svg" class="svg-map-wrap"></div>' +
      '      </div>' +
      '      <div class="grid grid-cols-1 md-grid-cols-2 gap-3">' +
      '        <div class="table-wrap">' +
      '          <div class="sub-heading" style="margin-bottom:0.4rem;">Dispatch Rule Comparison</div>' +
      '          <table class="data-table">' +
      '            <thead><tr><th>Rule</th><th>Makespan</th><th>Setup</th><th>Mean Flow</th><th>Tardy</th></tr></thead>' +
      '            <tbody id="fjsp-rules-tbody" class="font-mono"></tbody>' +
      '          </table>' +
      '        </div>' +
      '        <div class="table-wrap">' +
      '          <div class="sub-heading" style="margin-bottom:0.4rem;">Machine Utilization</div>' +
      '          <table class="data-table">' +
      '            <thead><tr><th>Machine</th><th>Busy</th><th>Setup</th><th>Util %</th><th>Busy %</th></tr></thead>' +
      '            <tbody id="fjsp-util-tbody" class="font-mono"></tbody>' +
      '          </table>' +
      '        </div>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '</div>';
  }

  function renderFjspGanttSvg(ctx, fjspRes) {
    var box = document.getElementById('fjsp-gantt-svg');
    if (!box) return;
    if (!fjspRes || !fjspRes.valid || !fjspRes.schedule.length) {
      box.innerHTML = '<div class="text-xs text-slate-500">No valid schedule to plot.</div>';
      return;
    }
    var state = ctx.getState();
    var machines = (state.fjsp && state.fjsp.machines) || [];
    var makespan = Math.max(1, fjspRes.makespan);
    var dark = isDark(ctx);

    var leftPad = 62;
    var rightPad = 24;
    var topPad = 20;
    var rowH = 38;
    var rowGap = 10;
    var w = 660;
    var plotW = w - leftPad - rightPad;
    var h = topPad + machines.length * (rowH + rowGap) + 28;

    var textCol = dark ? '#f1f5f9' : '#0f172a';
    var mutedCol = dark ? '#94a3b8' : '#64748b';
    var gridCol = dark ? '#1e293b' : '#e2e8f0';
    var laneBg = dark ? '#0f172a' : '#f8fafc';
    var jobPalette = ['#2563eb', '#059669', '#7c3aed', '#0891b2', '#db2777', '#ea580c'];
    var jobColorMap = {};
    var jobIdx = 0;
    fjspRes.schedule.forEach(function (it) {
      if (!jobColorMap[it.jobId]) {
        jobColorMap[it.jobId] = jobPalette[jobIdx % jobPalette.length];
        jobIdx += 1;
      }
    });

    var svg = ['<svg viewBox="0 0 ' + w + ' ' + h + '" xmlns="http://www.w3.org/2000/svg">'];

    // Time grid ticks
    var tickCount = 6;
    for (var tk = 0; tk <= tickCount; tk++) {
      var tVal = (makespan * tk) / tickCount;
      var tx = leftPad + (tVal / makespan) * plotW;
      svg.push('<line x1="' + tx.toFixed(1) + '" y1="' + topPad + '" x2="' + tx.toFixed(1) + '" y2="' + (h - 24) + '" stroke="' + gridCol + '" stroke-width="1"/>');
      svg.push('<text x="' + tx.toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle" font-family="monospace" font-size="9.5" fill="' + mutedCol + '">' + tVal.toFixed(1).replace(/\.0$/, '') + '</text>');
    }

    machines.forEach(function (m, mIdx) {
      var y = topPad + mIdx * (rowH + rowGap);
      svg.push('<rect x="' + leftPad + '" y="' + y + '" width="' + plotW + '" height="' + rowH + '" rx="5" fill="' + laneBg + '" stroke="' + gridCol + '"/>');
      svg.push('<text x="8" y="' + (y + 23) + '" font-family="monospace" font-size="11" font-weight="700" fill="' + textCol + '">' + esc(ctx, m) + '</text>');

      fjspRes.schedule.filter(function (s) { return s.machine === m; }).forEach(function (item) {
        if (item.setupTime > 0) {
          var sx = leftPad + (item.setupStart / makespan) * plotW;
          var sw = Math.max(2, ((item.setupEnd - item.setupStart) / makespan) * plotW);
          svg.push('<rect x="' + sx.toFixed(1) + '" y="' + (y + 5) + '" width="' + sw.toFixed(1) + '" height="' + (rowH - 10) + '" rx="3" fill="rgba(245,158,11,0.38)" stroke="#d97706" stroke-dasharray="3 2" stroke-width="1.2">' +
            '<title>' + esc(ctx, item.opId) + ' Setup (' + item.setupStart + '→' + item.setupEnd + ', ' + item.setupTime + ')</title></rect>');
          if (sw >= 18) {
            svg.push('<text x="' + (sx + sw / 2).toFixed(1) + '" y="' + (y + 22) + '" text-anchor="middle" font-family="monospace" font-size="8.5" font-weight="700" fill="#b45309">S:' + item.setupTime + '</text>');
          }
        }
        var px = leftPad + (item.procStart / makespan) * plotW;
        var pw = Math.max(3, ((item.procEnd - item.procStart) / makespan) * plotW);
        var jCol = jobColorMap[item.jobId] || '#2563eb';
        svg.push('<rect x="' + px.toFixed(1) + '" y="' + (y + 4) + '" width="' + pw.toFixed(1) + '" height="' + (rowH - 8) + '" rx="4" fill="' + jCol + '">' +
          '<title>' + esc(ctx, item.opId) + ' [' + esc(ctx, item.family) + '] ' + item.procStart + '→' + item.procEnd + ' (Proc ' + item.procTime + ')</title></rect>');
        if (pw >= 28) {
          svg.push('<text x="' + (px + pw / 2).toFixed(1) + '" y="' + (y + 22) + '" text-anchor="middle" font-family="monospace" font-size="9" font-weight="700" fill="#ffffff">' + esc(ctx, item.opId) + '</text>');
        }
      });
    });

    svg.push('</svg>');
    box.innerHTML = svg.join('');
  }

  function renderFJSP(ctx) {
    var mount = document.getElementById('fjsp-panel');
    if (!mount) return;
    var state = ctx.getState();
    ensureOpsState(state);
    ensureFjspShell(mount);

    var fjsp = state.fjsp;
    var activeEl = document.activeElement;

    var ruleEl = document.getElementById('fjsp-rule');
    if (ruleEl && ruleEl !== activeEl) ruleEl.value = fjsp.rule || 'AUTO';
    var machEl = document.getElementById('fjsp-machines');
    if (machEl && machEl !== activeEl) machEl.value = (fjsp.machines || []).join(', ');

    var jobsBox = document.getElementById('fjsp-jobs-list');
    if (jobsBox && !(activeEl && jobsBox.contains(activeEl))) {
      jobsBox.innerHTML = (fjsp.jobs || []).map(function (job, jIdx) {
        var opsHtml = (job.operations || []).map(function (op, oIdx) {
          return '<div class="flex flex-wrap items-center gap-1 mt-1">' +
            '<input type="text" class="input-sm w-20" data-fjsp-op="opId" data-jidx="' + jIdx + '" data-oidx="' + oIdx + '" value="' + esc(ctx, op.opId) + '" title="Op ID" />' +
            '<input type="text" class="input-sm w-14" data-fjsp-op="family" data-jidx="' + jIdx + '" data-oidx="' + oIdx + '" value="' + esc(ctx, op.family || job.family || '') + '" title="Family" />' +
            '<input type="text" class="input-sm flex-1" data-fjsp-op="eligible" data-jidx="' + jIdx + '" data-oidx="' + oIdx + '" value="' + esc(ctx, formatEligibleMachines(op.eligibleMachines)) + '" title="Machine:Time list" />' +
            '<button type="button" class="rpw-del-btn" data-action="fjsp-del-op" data-jidx="' + jIdx + '" data-oidx="' + oIdx + '" title="Remove operation">×</button>' +
            '</div>';
        }).join('');
        return '<div class="subbox-slate space-y-1">' +
          '<div class="flex flex-wrap items-center justify-between gap-1">' +
          '  <div class="flex items-center gap-1">' +
          '    <input type="text" class="input-sm w-14" data-fjsp-job="id" data-jidx="' + jIdx + '" value="' + esc(ctx, job.id) + '" title="Job ID" />' +
          '    <span class="text-10 text-slate-500">Fam</span><input type="text" class="input-sm w-14" data-fjsp-job="family" data-jidx="' + jIdx + '" value="' + esc(ctx, job.family || '') + '" />' +
          '    <span class="text-10 text-slate-500">Due</span><input type="number" min="0" step="1" class="input-sm w-14" data-fjsp-job="due" data-jidx="' + jIdx + '" value="' + (job.due != null ? job.due : '') + '" />' +
          '  </div>' +
          '  <div class="flex items-center gap-1">' +
          '    <button type="button" data-action="fjsp-add-op" data-jidx="' + jIdx + '" class="btn btn-secondary btn-sm">+ Op</button>' +
          '    <button type="button" class="rpw-del-btn" data-action="fjsp-del-job" data-jidx="' + jIdx + '" title="Delete job">×</button>' +
          '  </div>' +
          '</div>' +
          opsHtml +
          '</div>';
      }).join('');
    }

    var setupTbody = document.getElementById('fjsp-setup-tbody');
    if (setupTbody && !(activeEl && setupTbody.contains(activeEl))) {
      var sRows = flattenSetupMatrix(fjsp.setupMatrices);
      setupTbody.innerHTML = sRows.map(function (r, idx) {
        return '<tr>' +
          '<td><input type="text" class="input-sm w-14" data-fjsp-setup="machine" data-sidx="' + idx + '" value="' + esc(ctx, r.machine) + '" /></td>' +
          '<td><input type="text" class="input-sm w-16" data-fjsp-setup="fromFamily" data-sidx="' + idx + '" value="' + esc(ctx, r.fromFamily) + '" /></td>' +
          '<td><input type="text" class="input-sm w-14" data-fjsp-setup="toFamily" data-sidx="' + idx + '" value="' + esc(ctx, r.toFamily) + '" /></td>' +
          '<td><input type="number" min="0" step="0.5" class="input-sm w-14" data-fjsp-setup="setupTime" data-sidx="' + idx + '" value="' + r.setupTime + '" /></td>' +
          '<td><button type="button" class="rpw-del-btn" data-action="fjsp-del-setup" data-sidx="' + idx + '">×</button></td>' +
          '</tr>';
      }).join('');
    }

    var fjspRes = CalcV2.computeFJSP(fjsp);
    var errEl = document.getElementById('fjsp-error');
    var kpiEl = document.getElementById('fjsp-kpis');
    var rulesBody = document.getElementById('fjsp-rules-tbody');
    var utilBody = document.getElementById('fjsp-util-tbody');

    if (!fjspRes.valid) {
      if (errEl) {
        errEl.classList.remove('hidden');
        errEl.textContent = fjspRes.error || 'Invalid FJSP configuration.';
      }
      if (kpiEl) kpiEl.innerHTML = '';
      if (rulesBody) rulesBody.innerHTML = '';
      if (utilBody) utilBody.innerHTML = '';
      renderFjspGanttSvg(ctx, null);
      return;
    }

    if (errEl) errEl.classList.add('hidden');
    if (kpiEl) {
      kpiEl.innerHTML =
        '<div class="card-dark"><div class="kpi-label text-slate-300">Makespan (C_max)</div><div class="kpi-value-sm tabular-nums text-white">' + fjspRes.makespan.toFixed(1).replace(/\.0$/, '') + '</div><div class="kpi-sub font-mono text-slate-300">Proc ' + fjspRes.totalProcTime.toFixed(1) + '</div></div>' +
        '<div class="card-compact"><div class="kpi-label">Total Setup</div><div class="kpi-value-sm tabular-nums text-amber-700">' + fjspRes.totalSetupTime.toFixed(1).replace(/\.0$/, '') + '</div><div class="kpi-sub font-mono">Changeover time</div></div>' +
        '<div class="card-compact"><div class="kpi-label">Mean Flow Time</div><div class="kpi-value-sm tabular-nums">' + fjspRes.meanFlowTime.toFixed(2) + '</div><div class="kpi-sub font-mono">Avg Tardy ' + fjspRes.avgTardiness.toFixed(2) + '</div></div>' +
        '<div class="card-compact"><div class="kpi-label">Rule Selected</div><div class="kpi-value-sm text-emerald-700">' + esc(ctx, fjspRes.ruleUsed) + '</div><div class="kpi-sub font-mono">Tardy jobs: ' + fjspRes.tardyJobs + '</div></div>';
    }

    if (rulesBody) {
      rulesBody.innerHTML = fjspRes.comparison.map(function (c) {
        var isUsed = c.rule === fjspRes.ruleUsed;
        return '<tr' + (isUsed ? ' style="background:rgba(16,185,129,0.1);font-weight:700;"' : '') + '>' +
          '<td>' + esc(ctx, c.rule) + (isUsed ? ' ★' : '') + '</td>' +
          '<td>' + c.makespan.toFixed(1).replace(/\.0$/, '') + '</td>' +
          '<td>' + c.totalSetupTime.toFixed(1).replace(/\.0$/, '') + '</td>' +
          '<td>' + c.meanFlowTime.toFixed(2) + '</td>' +
          '<td>' + c.tardyJobs + '</td>' +
          '</tr>';
      }).join('');
    }

    if (utilBody) {
      utilBody.innerHTML = fjspRes.machineUtilization.map(function (u) {
        return '<tr>' +
          '<td><strong>' + esc(ctx, u.machine) + '</strong></td>' +
          '<td>' + u.busyTime.toFixed(1).replace(/\.0$/, '') + '</td>' +
          '<td>' + u.setupTime.toFixed(1).replace(/\.0$/, '') + '</td>' +
          '<td>' + u.utilPct.toFixed(1) + '%</td>' +
          '<td>' + u.busyUtilPct.toFixed(1) + '%</td>' +
          '</tr>';
      }).join('');
    }

    renderFjspGanttSvg(ctx, fjspRes);
  }

  function bindFjspEvents(mount, ctx) {
    if (isMountBound(mount)) return;
    markMountBound(mount);

    mount.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.dataset) return;
      var state = ctx.getState();
      ensureOpsState(state);
      var fjsp = state.fjsp;

      if (t.dataset.fjspField === 'rule') {
        fjsp.rule = t.value;
      } else if (t.dataset.fjspField === 'machines') {
        var list = String(t.value || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
        if (list.length) fjsp.machines = list;
      } else if (t.dataset.fjspJob) {
        var jIdx = Number(t.dataset.jidx);
        var job = fjsp.jobs[jIdx];
        if (!job) return;
        var jf = t.dataset.fjspJob;
        if (jf === 'due') {
          job.due = t.value === '' ? undefined : Math.max(0, num(t.value, 0));
        } else {
          job[jf] = String(t.value || '').trim();
        }
      } else if (t.dataset.fjspOp) {
        var ojIdx = Number(t.dataset.jidx);
        var oIdx = Number(t.dataset.oidx);
        var op = fjsp.jobs[ojIdx] && fjsp.jobs[ojIdx].operations[oIdx];
        if (!op) return;
        var of = t.dataset.fjspOp;
        if (of === 'eligible') {
          var parsed = parseEligibleMachines(t.value);
          if (parsed.length) op.eligibleMachines = parsed;
        } else {
          op[of] = String(t.value || '').trim();
        }
      } else if (t.dataset.fjspSetup) {
        var sIdx = Number(t.dataset.sidx);
        var rows = flattenSetupMatrix(fjsp.setupMatrices);
        if (!rows[sIdx]) return;
        var sf = t.dataset.fjspSetup;
        rows[sIdx][sf] = sf === 'setupTime' ? Math.max(0, num(t.value, 0)) : String(t.value || '').trim();
        fjsp.setupMatrices = rebuildSetupMatrix(rows);
      } else {
        return;
      }

      ctx.persistState();
      renderFJSP(ctx);
    });

    mount.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      if (!btn) return;
      var action = btn.dataset.action;
      var state = ctx.getState();
      ensureOpsState(state);
      var fjsp = state.fjsp;
      var firstM = fjsp.machines[0] || 'M1';

      if (action === 'fjsp-add-job') {
        var n = fjsp.jobs.length + 1;
        var jId = 'J' + n;
        fjsp.jobs.push({
          id: jId,
          family: 'A',
          due: 25,
          operations: [
            { opId: jId + '-Op1', family: 'A', eligibleMachines: [{ machine: firstM, procTime: 5 }] }
          ]
        });
      } else if (action === 'fjsp-del-job') {
        var dj = Number(btn.dataset.jidx);
        if (fjsp.jobs.length > 1 && dj >= 0 && dj < fjsp.jobs.length) {
          fjsp.jobs.splice(dj, 1);
        }
      } else if (action === 'fjsp-add-op') {
        var aj = Number(btn.dataset.jidx);
        var job = fjsp.jobs[aj];
        if (job) {
          var oNum = job.operations.length + 1;
          job.operations.push({
            opId: job.id + '-Op' + oNum,
            family: job.family || 'A',
            eligibleMachines: [{ machine: firstM, procTime: 4 }]
          });
        }
      } else if (action === 'fjsp-del-op') {
        var jx = Number(btn.dataset.jidx);
        var ox = Number(btn.dataset.oidx);
        var targetJob = fjsp.jobs[jx];
        if (targetJob && targetJob.operations.length > 1) {
          targetJob.operations.splice(ox, 1);
        }
      } else if (action === 'fjsp-add-setup') {
        var rows = flattenSetupMatrix(fjsp.setupMatrices);
        rows.push({ machine: firstM, fromFamily: 'A', toFamily: 'B', setupTime: 2 });
        fjsp.setupMatrices = rebuildSetupMatrix(rows);
      } else if (action === 'fjsp-del-setup') {
        var ds = Number(btn.dataset.sidx);
        var sRows = flattenSetupMatrix(fjsp.setupMatrices);
        if (ds >= 0 && ds < sRows.length) {
          sRows.splice(ds, 1);
          fjsp.setupMatrices = rebuildSetupMatrix(sRows);
        }
      } else {
        return;
      }

      ctx.persistState();
      renderFJSP(ctx);
    });
  }

  // -------------------------------------------------------------------------
  // 4. R5 — 2D Spatial Floorplan & Spaghetti Diagram (#mount-floorplan)
  // -------------------------------------------------------------------------
  function formatWaypoints(waypoints) {
    return (waypoints || []).map(function (wp) {
      if (wp.stationId) return wp.stationId;
      return num(wp.x, 0) + ',' + num(wp.y, 0);
    }).join(' -> ');
  }

  function parseWaypoints(str) {
    var parts = String(str || '').split(/->|;/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (parts.length <= 1 && str.indexOf(',') !== -1 && !/^\s*-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?\s*$/.test(str)) {
      parts = String(str || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    }
    var out = [];
    parts.forEach(function (tok) {
      var xyMatch = tok.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
      if (xyMatch) {
        out.push({ x: Number(xyMatch[1]), y: Number(xyMatch[2]) });
      } else {
        out.push({ stationId: tok });
      }
    });
    return out;
  }

  function computeFloorplanScale(stations) {
    var maxX = 28;
    var maxY = 18;
    (stations || []).forEach(function (st) {
      if (num(st.x, 0) + 4 > maxX) maxX = Math.ceil(num(st.x, 0) + 4);
      if (num(st.y, 0) + 4 > maxY) maxY = Math.ceil(num(st.y, 0) + 4);
    });
    var padL = 36;
    var padT = 20;
    var padR = 24;
    var padB = 30;
    var svgW = 680;
    var svgH = 380;
    return {
      maxX: maxX,
      maxY: maxY,
      padL: padL,
      padT: padT,
      svgW: svgW,
      svgH: svgH,
      plotW: svgW - padL - padR,
      plotH: svgH - padT - padB
    };
  }

  function ensureFloorplanShell(mount) {
    if (mount.dataset.opsShellReady === '1') return;
    mount.dataset.opsShellReady = '1';
    mount.innerHTML =
      '<div class="space-y-5">' +
      '  <div id="fp-kpis" class="grid grid-cols-2 sm-grid-cols-5 gap-3"></div>' +
      '  <div class="grid grid-cols-1 lg-grid-cols-12 gap-5">' +
      '    <div class="lg-col-span-7 space-y-4">' +
      '      <div class="card-chart">' +
      '        <div class="flex flex-wrap items-center justify-between gap-2">' +
      '          <div>' +
      '            <h2 class="section-heading">2D Shop-Floor Spatial Map &amp; Spaghetti Overlay</h2>' +
      '            <p class="mt-0-5 text-xs text-slate-500">Drag any workcenter node on the floorplan to test layout moves and cut travel waste.</p>' +
      '          </div>' +
      '          <div class="flex items-center gap-2 text-10 font-mono">' +
      '            <span style="color:#2563eb;">● Operator</span>' +
      '            <span style="color:#059669;">● Material</span>' +
      '            <span style="color:#d97706;">● Forklift</span>' +
      '          </div>' +
      '        </div>' +
      '        <div id="fp-svg-wrap" class="svg-map-wrap"></div>' +
      '      </div>' +
      '      <div id="fp-insights" class="subbox-emerald text-xs"></div>' +
      '      <div class="card">' +
      '        <h3 class="sub-heading">Path-by-Path Travel &amp; SLP Cost Breakdown</h3>' +
      '        <div class="mt-2 table-wrap">' +
      '          <table class="data-table">' +
      '            <thead><tr><th>Path</th><th>Type</th><th>Metric</th><th>Trip (m)</th><th>Trips</th><th>Shift (m)</th><th>Time (m)</th><th>Cost ($)</th></tr></thead>' +
      '            <tbody id="fp-results-tbody" class="font-mono"></tbody>' +
      '          </table>' +
      '        </div>' +
      '      </div>' +
      '    </div>' +
      '    <div class="lg-col-span-5 space-y-4">' +
      '      <div class="card space-y-3">' +
      '        <div class="flex items-center justify-between">' +
      '          <h3 class="section-heading">Travel &amp; SLP Parameters</h3>' +
      '          <span class="pill-mono">Meters / Shift</span>' +
      '        </div>' +
      '        <div class="grid grid-cols-2 sm-grid-cols-4 gap-2">' +
      '          <div><label for="fp-walk-speed" class="field-label">Walk (m/s)</label><input id="fp-walk-speed" data-fp-param="walkSpeedMps" type="number" min="0.1" step="0.1" class="input-base" /></div>' +
      '          <div><label for="fp-fork-speed" class="field-label">Forklift (m/s)</label><input id="fp-fork-speed" data-fp-param="forkliftSpeedMps" type="number" min="0.1" step="0.1" class="input-base" /></div>' +
      '          <div><label for="fp-cost-m" class="field-label">Cost ($/m)</label><input id="fp-cost-m" data-fp-param="costPerMeter" type="number" min="0" step="0.05" class="input-base" /></div>' +
      '          <div><label for="fp-ideal" class="field-label">Ideal (m)</label><input id="fp-ideal" data-fp-param="baselineIdealDist" type="number" min="0" step="10" placeholder="auto" class="input-base" /></div>' +
      '        </div>' +
      '      </div>' +
      '      <div class="card space-y-3">' +
      '        <div class="flex items-center justify-between">' +
      '          <h3 class="section-heading">Workcenters (X / Y in meters)</h3>' +
      '          <button type="button" data-action="fp-add-station" class="btn btn-primary btn-sm">+ Add Station</button>' +
      '        </div>' +
      '        <div class="table-scroll" style="max-height:14rem;">' +
      '          <table class="data-table">' +
      '            <thead><tr><th>ID</th><th>Name</th><th>X (m)</th><th>Y (m)</th><th></th></tr></thead>' +
      '            <tbody id="fp-stations-tbody"></tbody>' +
      '          </table>' +
      '        </div>' +
      '      </div>' +
      '      <div class="card space-y-3">' +
      '        <div class="flex items-center justify-between">' +
      '          <h3 class="section-heading">Flow Paths (Waypoints: S1 -&gt; S2)</h3>' +
      '          <button type="button" data-action="fp-add-path" class="btn btn-blue btn-sm">+ Add Path</button>' +
      '        </div>' +
      '        <div class="table-scroll" style="max-height:18rem;">' +
      '          <table class="data-table">' +
      '            <thead><tr><th>Label</th><th>Flow</th><th>Waypoints</th><th>Trips</th><th>Metric</th><th></th></tr></thead>' +
      '            <tbody id="fp-paths-tbody"></tbody>' +
      '          </table>' +
      '        </div>' +
      '      </div>' +
      '    </div>' +
      '  </div>' +
      '</div>';
  }

  function renderFloorplanSvg(ctx, fp, spRes, scale) {
    var wrap = document.getElementById('fp-svg-wrap');
    if (!wrap) return;
    var dark = isDark(ctx);
    var bg = dark ? '#0b1120' : '#f8fafc';
    var gridCol = dark ? '#1e293b' : '#e2e8f0';
    var axisCol = dark ? '#475569' : '#94a3b8';
    var textCol = dark ? '#f1f5f9' : '#0f172a';
    var mutedCol = dark ? '#94a3b8' : '#64748b';

    function toPxX(mx) { return scale.padL + (mx / scale.maxX) * scale.plotW; }
    function toPxY(my) { return scale.padT + scale.plotH - (my / scale.maxY) * scale.plotH; }

    var flowColors = {
      operator: '#2563eb',
      material: '#059669',
      forklift: '#d97706'
    };

    var svg = ['<svg id="fp-canvas-svg" viewBox="0 0 ' + scale.svgW + ' ' + scale.svgH + '" xmlns="http://www.w3.org/2000/svg" style="user-select:none;touch-action:none;">'];
    svg.push('<defs>');
    Object.keys(flowColors).forEach(function (ft) {
      svg.push('<marker id="fp-arrow-' + ft + '" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">' +
        '<polygon points="0 0, 7 3.5, 0 7" fill="' + flowColors[ft] + '"/></marker>');
    });
    svg.push('</defs>');

    svg.push('<rect x="' + scale.padL + '" y="' + scale.padT + '" width="' + scale.plotW + '" height="' + scale.plotH + '" rx="6" fill="' + bg + '" stroke="' + axisCol + '"/>');

    // Meter grid lines
    var stepX = scale.maxX <= 30 ? 5 : 10;
    for (var gx = 0; gx <= scale.maxX; gx += stepX) {
      var px = toPxX(gx);
      svg.push('<line x1="' + px.toFixed(1) + '" y1="' + scale.padT + '" x2="' + px.toFixed(1) + '" y2="' + (scale.padT + scale.plotH) + '" stroke="' + gridCol + '"/>');
      svg.push('<text x="' + px.toFixed(1) + '" y="' + (scale.padT + scale.plotH + 14) + '" text-anchor="middle" font-family="monospace" font-size="9" fill="' + mutedCol + '">' + gx + 'm</text>');
    }
    var stepY = scale.maxY <= 24 ? 4 : 5;
    for (var gy = 0; gy <= scale.maxY; gy += stepY) {
      var py = toPxY(gy);
      svg.push('<line x1="' + scale.padL + '" y1="' + py.toFixed(1) + '" x2="' + (scale.padL + scale.plotW) + '" y2="' + py.toFixed(1) + '" stroke="' + gridCol + '"/>');
      svg.push('<text x="' + (scale.padL - 6) + '" y="' + (py + 3).toFixed(1) + '" text-anchor="end" font-family="monospace" font-size="9" fill="' + mutedCol + '">' + gy + 'm</text>');
    }

    // Spaghetti flow paths
    if (spRes && spRes.valid) {
      spRes.pathResults.forEach(function (pr, pIdx) {
        var col = flowColors[pr.flowType] || '#2563eb';
        var sw = Math.min(4.5, Math.max(1.5, 1.3 + pr.tripsPerShift / 30));
        var offset = (pIdx % 3 - 1) * 2.5;
        pr.segments.forEach(function (seg) {
          var x1 = toPxX(seg.from.x) + offset;
          var y1 = toPxY(seg.from.y) + offset;
          var x2 = toPxX(seg.to.x) + offset;
          var y2 = toPxY(seg.to.y) + offset;
          var pts;
          if (pr.distanceMetric === 'rectilinear') {
            var midX = x2;
            var midY = y1;
            pts = x1.toFixed(1) + ',' + y1.toFixed(1) + ' ' + midX.toFixed(1) + ',' + midY.toFixed(1) + ' ' + x2.toFixed(1) + ',' + y2.toFixed(1);
          } else {
            pts = x1.toFixed(1) + ',' + y1.toFixed(1) + ' ' + x2.toFixed(1) + ',' + y2.toFixed(1);
          }
          svg.push('<polyline points="' + pts + '" fill="none" stroke="' + col + '" stroke-width="' + sw.toFixed(1) + '" stroke-opacity="0.82" marker-end="url(#fp-arrow-' + pr.flowType + ')">' +
            '<title>' + esc(ctx, pr.label) + ': ' + seg.distance.toFixed(1) + 'm (' + pr.tripsPerShift + ' trips)</title></polyline>');
        });
      });
    }

    // Workcenter nodes (draggable)
    (fp.stations || []).forEach(function (st) {
      var cx = toPxX(num(st.x, 0));
      var cy = toPxY(num(st.y, 0));
      var cardW = 74;
      var cardH = 34;
      var rx = cx - cardW / 2;
      var ry = cy - cardH / 2;
      var label = (st.name || st.id).length > 11 ? (st.name || st.id).slice(0, 10) + '…' : (st.name || st.id);
      svg.push('<g class="fp-station-node" data-station-id="' + esc(ctx, st.id) + '" style="cursor:grab;">');
      svg.push('<rect x="' + rx.toFixed(1) + '" y="' + ry.toFixed(1) + '" width="' + cardW + '" height="' + cardH + '" rx="6" fill="' + (dark ? '#111827' : '#ffffff') + '" stroke="#0f172a" stroke-width="1.5"/>');
      svg.push('<text x="' + cx.toFixed(1) + '" y="' + (cy - 2).toFixed(1) + '" text-anchor="middle" font-family="monospace" font-size="9.5" font-weight="800" fill="' + textCol + '">' + esc(ctx, st.id) + '</text>');
      svg.push('<text x="' + cx.toFixed(1) + '" y="' + (cy + 10).toFixed(1) + '" text-anchor="middle" font-size="8.5" fill="' + mutedCol + '">' + esc(ctx, label) + '</text>');
      svg.push('</g>');
    });

    svg.push('</svg>');
    wrap.innerHTML = svg.join('');
    fpDrag.scale = scale;
  }

  function renderFloorplan(ctx) {
    var mount = document.getElementById('mount-floorplan');
    if (!mount) return;
    var state = ctx.getState();
    ensureOpsState(state);
    ensureFloorplanShell(mount);

    var fp = state.floorplan;
    var activeEl = document.activeElement;

    function syncParam(id, val) {
      var el = document.getElementById(id);
      if (el && el !== activeEl) el.value = val;
    }
    syncParam('fp-walk-speed', fp.walkSpeedMps);
    syncParam('fp-fork-speed', fp.forkliftSpeedMps);
    syncParam('fp-cost-m', fp.costPerMeter);
    syncParam('fp-ideal', fp.baselineIdealDist === undefined ? '' : fp.baselineIdealDist);

    var stTbody = document.getElementById('fp-stations-tbody');
    if (stTbody && !(activeEl && stTbody.contains(activeEl))) {
      stTbody.innerHTML = (fp.stations || []).map(function (st, idx) {
        return '<tr>' +
          '<td><input type="text" class="input-sm w-14" data-fp-st="id" data-idx="' + idx + '" value="' + esc(ctx, st.id) + '" /></td>' +
          '<td><input type="text" class="input-sm w-24" data-fp-st="name" data-idx="' + idx + '" value="' + esc(ctx, st.name) + '" /></td>' +
          '<td><input type="number" min="0" step="0.5" class="input-sm w-14" data-fp-st="x" data-idx="' + idx + '" value="' + num(st.x, 0).toFixed(1) + '" /></td>' +
          '<td><input type="number" min="0" step="0.5" class="input-sm w-14" data-fp-st="y" data-idx="' + idx + '" value="' + num(st.y, 0).toFixed(1) + '" /></td>' +
          '<td><button type="button" class="rpw-del-btn" data-action="fp-del-station" data-idx="' + idx + '">×</button></td>' +
          '</tr>';
      }).join('');
    }

    var pTbody = document.getElementById('fp-paths-tbody');
    if (pTbody && !(activeEl && pTbody.contains(activeEl))) {
      pTbody.innerHTML = (fp.paths || []).map(function (p, idx) {
        return '<tr>' +
          '<td><input type="text" class="input-sm w-24" data-fp-path="label" data-idx="' + idx + '" value="' + esc(ctx, p.label || p.id) + '" /></td>' +
          '<td><select class="input-sm" data-fp-path="flowType" data-idx="' + idx + '">' +
            '<option value="operator"' + (p.flowType === 'operator' ? ' selected' : '') + '>Operator</option>' +
            '<option value="material"' + (p.flowType === 'material' ? ' selected' : '') + '>Material</option>' +
            '<option value="forklift"' + (p.flowType === 'forklift' ? ' selected' : '') + '>Forklift</option>' +
          '</select></td>' +
          '<td><input type="text" class="input-sm w-32" data-fp-path="waypoints" data-idx="' + idx + '" value="' + esc(ctx, formatWaypoints(p.waypoints)) + '" /></td>' +
          '<td><input type="number" min="0" step="1" class="input-sm w-14" data-fp-path="tripsPerShift" data-idx="' + idx + '" value="' + num(p.tripsPerShift, 0) + '" /></td>' +
          '<td><select class="input-sm" data-fp-path="distanceMetric" data-idx="' + idx + '">' +
            '<option value="euclidean"' + (p.distanceMetric === 'euclidean' ? ' selected' : '') + '>Euclid</option>' +
            '<option value="rectilinear"' + (p.distanceMetric === 'rectilinear' ? ' selected' : '') + '>Rect</option>' +
          '</select></td>' +
          '<td><button type="button" class="rpw-del-btn" data-action="fp-del-path" data-idx="' + idx + '">×</button></td>' +
          '</tr>';
      }).join('');
    }

    var spInput = {
      stations: fp.stations,
      paths: fp.paths,
      walkSpeedMps: num(fp.walkSpeedMps, 1.2),
      forkliftSpeedMps: num(fp.forkliftSpeedMps, 2.0),
      costPerMeter: num(fp.costPerMeter, 0.25)
    };
    if (fp.baselineIdealDist !== '' && fp.baselineIdealDist != null && Number.isFinite(Number(fp.baselineIdealDist))) {
      spInput.baselineIdealDist = Number(fp.baselineIdealDist);
    }

    var spRes = CalcV2.computeSpaghettiFlow(spInput);
    var scale = computeFloorplanScale(fp.stations);

    var kpisEl = document.getElementById('fp-kpis');
    var insEl = document.getElementById('fp-insights');
    var resBody = document.getElementById('fp-results-tbody');

    if (!spRes.valid) {
      if (kpisEl) kpisEl.innerHTML = '<div class="col-span-2 subbox-rose text-xs">' + esc(ctx, spRes.error || 'Add valid stations and flow paths.') + '</div>';
      if (insEl) insEl.textContent = 'Add stations and valid waypoint paths to evaluate SLP layout waste.';
      if (resBody) resBody.innerHTML = '';
      renderFloorplanSvg(ctx, fp, null, scale);
      return;
    }

    if (kpisEl) {
      kpisEl.innerHTML =
        '<div class="card-dark"><div class="kpi-label text-slate-300">Shift Distance</div><div class="kpi-value-sm tabular-nums text-white">' + Math.round(spRes.totalShiftDistance).toLocaleString() + ' m</div><div class="kpi-sub font-mono text-slate-300">Ideal ' + Math.round(spRes.idealMinDistance).toLocaleString() + ' m</div></div>' +
        '<div class="card-compact"><div class="kpi-label">Op / Mat / Fork</div><div class="kpi-value-sm tabular-nums">' + Math.round(spRes.operatorDistance) + ' m</div><div class="kpi-sub font-mono">Mat ' + Math.round(spRes.materialDistance) + ' · Fork ' + Math.round(spRes.forkliftDistance) + '</div></div>' +
        '<div class="card-compact"><div class="kpi-label">Travel Time</div><div class="kpi-value-sm tabular-nums text-blue-700">' + spRes.totalTravelMin.toFixed(1) + ' min</div><div class="kpi-sub font-mono">Per shift</div></div>' +
        '<div class="card-compact"><div class="kpi-label">Flow Waste %</div><div class="kpi-value-sm tabular-nums ' + (spRes.flowWastePct > 25 ? 'text-rose-700' : 'text-emerald-700') + '">' + spRes.flowWastePct.toFixed(1) + '%</div><div class="kpi-sub font-mono">' + Math.round(spRes.flowWasteDistance) + ' m excess</div></div>' +
        '<div class="card-compact"><div class="kpi-label">Flow Cost / Shift</div><div class="kpi-value-sm tabular-nums">$' + spRes.totalSlpScore.toFixed(2) + '</div><div class="kpi-sub font-mono">@ $' + spInput.costPerMeter.toFixed(2) + '/m</div></div>';
    }

    if (insEl) {
      var sortedPaths = spRes.pathResults.slice().sort(function (a, b) { return b.shiftDistance - a.shiftDistance; });
      var topPath = sortedPaths[0];
      insEl.innerHTML = '<strong>SLP Layout Diagnosis:</strong> Excess non-direct &amp; backtracking travel is <strong>' +
        spRes.flowWasteDistance.toFixed(1) + ' m/shift (' + spRes.flowWastePct.toFixed(1) + '%)</strong>. ' +
        (topPath ? ('Highest-volume flow is <strong>' + esc(ctx, topPath.label) + '</strong> (' + Math.round(topPath.shiftDistance) + ' m, ' + topPath.travelMin.toFixed(1) + ' min). ') : '') +
        'Co-locating coupled workcenters along a cellular U-line reduces both transport waste and WIP transfer latency.';
    }

    if (resBody) {
      resBody.innerHTML = spRes.pathResults.map(function (pr) {
        return '<tr>' +
          '<td class="font-sans font-semibold">' + esc(ctx, pr.label) + '</td>' +
          '<td>' + esc(ctx, pr.flowType) + '</td>' +
          '<td>' + esc(ctx, pr.distanceMetric) + '</td>' +
          '<td>' + pr.tripDistance.toFixed(1) + '</td>' +
          '<td>' + pr.tripsPerShift + '</td>' +
          '<td><strong>' + Math.round(pr.shiftDistance) + '</strong></td>' +
          '<td>' + pr.travelMin.toFixed(1) + '</td>' +
          '<td>$' + pr.slpCost.toFixed(2) + '</td>' +
          '</tr>';
      }).join('');
    }

    renderFloorplanSvg(ctx, fp, spRes, scale);
  }

  function bindFloorplanEvents(mount, ctx) {
    if (isMountBound(mount)) return;
    markMountBound(mount);

    // SVG pointer-drag repositioning
    mount.addEventListener('pointerdown', function (e) {
      var node = e.target.closest('.fp-station-node');
      if (!node) return;
      var svg = document.getElementById('fp-canvas-svg');
      if (!svg) return;
      fpDrag.active = true;
      fpDrag.stationId = node.dataset.stationId;
      fpDrag.svgEl = svg;
      if (node.setPointerCapture && e.pointerId != null) {
        try { node.setPointerCapture(e.pointerId); } catch (err) {}
      }
      e.preventDefault();
    });

    mount.addEventListener('pointermove', function (e) {
      if (!fpDrag.active || !fpDrag.svgEl || !fpDrag.scale) return;
      var rect = fpDrag.svgEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var sc = fpDrag.scale;
      var svgX = ((e.clientX - rect.left) / rect.width) * sc.svgW;
      var svgY = ((e.clientY - rect.top) / rect.height) * sc.svgH;

      var mx = ((svgX - sc.padL) / sc.plotW) * sc.maxX;
      var my = ((sc.padT + sc.plotH - svgY) / sc.plotH) * sc.maxY;
      mx = Math.max(0, Math.min(sc.maxX, Math.round(mx * 2) / 2));
      my = Math.max(0, Math.min(sc.maxY, Math.round(my * 2) / 2));

      var state = ctx.getState();
      ensureOpsState(state);
      var stations = state.floorplan.stations || [];
      for (var i = 0; i < stations.length; i++) {
        if (stations[i].id === fpDrag.stationId) {
          stations[i].x = mx;
          stations[i].y = my;
          break;
        }
      }
      renderFloorplan(ctx);
    });

    function finishFpDrag() {
      if (!fpDrag.active) return;
      fpDrag.active = false;
      fpDrag.stationId = null;
      fpDrag.svgEl = null;
      ctx.persistState();
      renderFloorplan(ctx);
    }

    mount.addEventListener('pointerup', finishFpDrag);
    mount.addEventListener('pointercancel', finishFpDrag);

    mount.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.dataset) return;
      var state = ctx.getState();
      ensureOpsState(state);
      var fp = state.floorplan;

      if (t.dataset.fpParam) {
        var pf = t.dataset.fpParam;
        if (pf === 'baselineIdealDist') {
          fp.baselineIdealDist = t.value === '' ? '' : Math.max(0, num(t.value, 0));
        } else {
          fp[pf] = Math.max(0, num(t.value, 1));
        }
      } else if (t.dataset.fpSt) {
        var sIdx = Number(t.dataset.idx);
        var st = fp.stations[sIdx];
        if (!st) return;
        var sf = t.dataset.fpSt;
        if (sf === 'x' || sf === 'y') st[sf] = Math.max(0, num(t.value, 0));
        else if (sf === 'id') {
          var oldId = st.id;
          var newId = String(t.value || '').trim() || oldId;
          st.id = newId;
          if (newId !== oldId) {
            fp.paths.forEach(function (p) {
              (p.waypoints || []).forEach(function (wp) {
                if (wp.stationId === oldId) wp.stationId = newId;
              });
            });
          }
        } else {
          st[sf] = String(t.value || '').trim();
        }
      } else if (t.dataset.fpPath) {
        var pIdx = Number(t.dataset.idx);
        var p = fp.paths[pIdx];
        if (!p) return;
        var pField = t.dataset.fpPath;
        if (pField === 'tripsPerShift') p.tripsPerShift = Math.max(0, num(t.value, 0));
        else if (pField === 'waypoints') p.waypoints = parseWaypoints(t.value);
        else p[pField] = t.value;
      } else {
        return;
      }

      ctx.persistState();
      renderFloorplan(ctx);
    });

    mount.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      if (!btn) return;
      var action = btn.dataset.action;
      var state = ctx.getState();
      ensureOpsState(state);
      var fp = state.floorplan;

      if (action === 'fp-add-station') {
        var n = fp.stations.length + 1;
        fp.stations.push({ id: 'S' + n, name: 'Workcenter ' + n, x: 5 + (n * 3) % 20, y: 5 + (n * 2) % 12 });
      } else if (action === 'fp-del-station') {
        var ds = Number(btn.dataset.idx);
        if (fp.stations.length > 1 && ds >= 0 && ds < fp.stations.length) {
          fp.stations.splice(ds, 1);
        }
      } else if (action === 'fp-add-path') {
        var s1 = fp.stations[0] ? fp.stations[0].id : 'S1';
        var s2 = fp.stations[1] ? fp.stations[1].id : s1;
        fp.paths.push({
          id: 'P' + (fp.paths.length + 1),
          label: 'Flow ' + (fp.paths.length + 1),
          flowType: 'operator',
          tripsPerShift: 20,
          distanceMetric: 'euclidean',
          waypoints: [{ stationId: s1 }, { stationId: s2 }]
        });
      } else if (action === 'fp-del-path') {
        var dp = Number(btn.dataset.idx);
        if (fp.paths.length > 1 && dp >= 0 && dp < fp.paths.length) {
          fp.paths.splice(dp, 1);
        }
      } else {
        return;
      }

      ctx.persistState();
      renderFloorplan(ctx);
    });
  }

  // -------------------------------------------------------------------------
  // Lifecycle: init(ctx) & render(ctx)
  // -------------------------------------------------------------------------
  function bindAllMounts(ctx) {
    var swMount = document.getElementById('mount-stopwatch');
    if (swMount) bindStopwatchEvents(swMount, ctx);

    var ymMount = document.getElementById('mount-yamazumi-panel');
    if (ymMount) bindYamazumiEvents(ymMount, ctx);

    var fjspMount = document.getElementById('fjsp-panel');
    if (fjspMount) bindFjspEvents(fjspMount, ctx);

    var fpMount = document.getElementById('mount-floorplan');
    if (fpMount) bindFloorplanEvents(fpMount, ctx);
  }

  function init(ctx) {
    if (!ctx) return;
    lastCtx = ctx;
    var state = ctx.getState();
    ensureOpsState(state);
    bindAllMounts(ctx);
    render(ctx);
  }

  function render(ctx) {
    var activeCtx = ctx || lastCtx;
    if (!activeCtx) return;
    lastCtx = activeCtx;

    var state = activeCtx.getState();
    ensureOpsState(state);
    bindAllMounts(activeCtx);

    var tab = state.activeTab;
    var swMount = document.getElementById('mount-stopwatch');
    var ymMount = document.getElementById('mount-yamazumi-panel');
    var fjspMount = document.getElementById('fjsp-panel');
    var fpMount = document.getElementById('mount-floorplan');

    if (swMount && (tab === 'stopwatch' || swMount.dataset.opsShellReady !== '1')) {
      renderStopwatch(activeCtx);
    }
    if (ymMount && (tab === 'balancing' || ymMount.dataset.opsShellReady !== '1')) {
      renderYamazumi(activeCtx);
    }
    if (fjspMount && (tab === 'workstudy' || fjspMount.dataset.opsShellReady !== '1')) {
      renderFJSP(activeCtx);
    }
    if (fpMount && (tab === 'floorplan' || fpMount.dataset.opsShellReady !== '1')) {
      renderFloorplan(activeCtx);
    }
  }

  global.LineDiagUIOps = {
    init: init,
    render: render,
    ensureOpsState: ensureOpsState
  };
})(typeof window !== 'undefined' ? window : globalThis);
