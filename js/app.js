(function () {
  'use strict';

  var Calc = window.LineDiagCalc;
  var Rules = window.LineDiagRules;

  var DEFAULT_CSV = [
    'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
    'S1 Stamping Press,1.15,18,15,3,Die Jam & Tooling Setup',
    'S2 CNC Drilling,1.55,22,10,5,Spindle Tool Breakage & Fixture Change',
    'S3 Robotic Weld,1.2,5,0,2,Weld Tip Fouling Fault',
    'S4 Deburr & Wash,0.95,0,0,1,None',
    'S5 Final QC & Pack,1.1,0,0,3,None'
  ].join('\n');

  var INDUSTRY_PRESETS = {
    automotive: {
      label: 'Automotive Parts Line (5 Stations)',
      bnAvailableSec: 27000,
      shiftDemand: 320,
      oee: { shiftMin: 480, plannedStopMin: 30, breakdownMin: 45, changeoverMin: 25, idealCycleMin: 1.2, totalUnits: 260, defects: 14 },
      csv: [
        'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
        'S1 Stamping Press,1.15,18,15,3,Die Jam & Tooling Setup',
        'S2 CNC Drilling,1.55,22,10,5,Spindle Tool Breakage & Fixture Change',
        'S3 Robotic Weld,1.20,5,0,2,Weld Tip Fouling Fault',
        'S4 Deburr & Wash,0.95,0,0,1,None',
        'S5 Final QC & Pack,1.10,0,0,3,None'
      ].join('\n')
    },
    rmg: {
      label: 'Garment Sewing RMG Line (8 Stations)',
      bnAvailableSec: 28800,
      shiftDemand: 720,
      oee: { shiftMin: 480, plannedStopMin: 30, breakdownMin: 34, changeoverMin: 28, idealCycleMin: 0.55, totalUnits: 640, defects: 26 },
      csv: [
        'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
        'S1 Cutting & Bundling,0.47,4,8,2,Marker Alignment',
        'S2 Collar Prep,0.57,5,4,3,Needle Breakage',
        'S3 Shoulder Join,0.52,3,2,2,Thread Tension Fault',
        'S4 Sleeve Attach,0.77,12,8,9,Folder Jam & Style Changeover',
        'S5 Side Seam Overlock,0.63,6,4,5,Looper Skip & Thread Break',
        'S6 Bottom Hemming,0.55,2,2,2,Trim Guide Drift',
        'S7 Button & Bartack,0.68,2,0,2,Feeder Misfeed',
        'S8 Final Press & QC,0.58,0,0,1,None'
      ].join('\n')
    },
    pharma: {
      label: 'Pharma Blister Packaging Line (7 Stations)',
      bnAvailableSec: 27000,
      shiftDemand: 900,
      oee: { shiftMin: 480, plannedStopMin: 30, breakdownMin: 38, changeoverMin: 42, idealCycleMin: 0.42, totalUnits: 810, defects: 18 },
      csv: [
        'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
        'S1 Thermoforming,0.37,8,12,3,PVC Roll Splice & Heating',
        'S2 Tablet Filling,0.42,6,8,4,Feeder Chute Jam',
        'S3 Vision Camera QC,0.32,2,0,1,Lens Recalibration',
        'S4 Foil Heat Sealing,0.57,14,14,6,Sealing Roller Temp Drift & Batch Clearance',
        'S5 Blister Die Cut,0.40,4,4,2,Punch Indexing Fault',
        'S6 Auto Cartoner,0.48,4,4,2,Carton Flap Jam',
        'S7 Checkweigh & Pack,0.43,0,0,0,None'
      ].join('\n')
    },
    smt: {
      label: 'Electronics SMT Assembly Line (6 Stations)',
      bnAvailableSec: 27000,
      shiftDemand: 560,
      oee: { shiftMin: 480, plannedStopMin: 30, breakdownMin: 30, changeoverMin: 35, idealCycleMin: 0.65, totalUnits: 495, defects: 11 },
      csv: [
        'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
        'S1 Solder Paste Print,0.53,5,10,2,Stencil Wipe & Paste Refill',
        'S2 3D SPI Inspect,0.40,2,0,1,False Call Reset',
        'S3 Pick & Place,0.90,15,18,4,Nozzle Vacuum Fault & Reel Splice',
        'S4 Reflow Oven,0.73,2,5,2,Thermal Profile Soak',
        'S5 AOI Optical Check,0.60,4,2,1,Lighting Calibration',
        'S6 ICT Test & Pack,0.63,2,0,1,Probe Pin Contact'
      ].join('\n')
    }
  };

  function createDefaultState() {
    var parsed = Calc.parseStationCsv(DEFAULT_CSV);
    return {
      activeTab: 'triage',
      activeScenario: 'automotive',
      selectedSymptom: null,
      triageAnswers: {},
      csvText: DEFAULT_CSV,
      csvStations: parsed.stations,
      oee: {
        shiftMin: 480,
        plannedStopMin: 30,
        breakdownMin: 45,
        changeoverMin: 25,
        idealCycleMin: 1.2,
        totalUnits: 260,
        defects: 14,
        minorStopsMin: '',
        reducedSpeedMin: '',
        startupRejects: '',
        productionRejects: ''
      },
      bnAvailableSec: 27000,
      shiftDemand: 600,
      bnStations: [
        { name: 'Station 1', cycleSec: 38 },
        { name: 'Station 2', cycleSec: 42 },
        { name: 'Station 3', cycleSec: 52 },
        { name: 'Station 4', cycleSec: 40 },
        { name: 'Station 5', cycleSec: 36 }
      ],
      rpwTaktSec: 40,
      rpwTasks: [
        { id: 'A', time: 10, preds: [] },
        { id: 'B', time: 20, preds: ['A'] },
        { id: 'C', time: 15, preds: ['A'] },
        { id: 'D', time: 25, preds: ['B', 'C'] },
        { id: 'E', time: 10, preds: ['D'] },
        { id: 'F', time: 5, preds: ['E'] }
      ],
      toc: {
        bottleneckCapMin: 2400,
        operatingExpense: 0,
        products: [
          { name: 'A', price: 100, materialCost: 40, bnMin: 17, demandCap: 80 },
          { name: 'B', price: 75, materialCost: 30, bnMin: 5, demandCap: 150 },
          { name: 'C', price: 60, materialCost: 20, bnMin: 8, demandCap: 100 }
        ]
      },
      kanban: {
        shiftDemand: 480,
        shiftHours: 8,
        leadTimeHours: 4,
        binSize: 30,
        safetyFactorPct: 15
      },
      littlesLaw: {
        throughput: 60,
        wipBefore: 600,
        wipAfter: 240
      },
      smed: {
        changeoversPerDay: 4,
        workingDaysPerYear: 250,
        tasks: [
          { name: 'Fetch die and tools', minutes: 12, tag: 'External' },
          { name: 'Pre-heat die', minutes: 24, tag: 'External' },
          { name: 'Stage bolts/clamps/material', minutes: 12, tag: 'External' },
          { name: 'Preset die height gauge', minutes: 8, tag: 'External' },
          { name: 'Remove old die', minutes: 3, tag: 'Internal' },
          { name: 'Clean bolster', minutes: 2, tag: 'Internal' },
          { name: 'Position new die', minutes: 2, tag: 'Internal' },
          { name: 'Clamp with bolts', minutes: 6, tag: 'Internal' },
          { name: 'Trial runs and adjustments', minutes: 5, tag: 'Internal' },
          { name: 'First-piece inspection', minutes: 1, tag: 'Internal' }
        ],
        improvements: [
          { taskName: 'Clamp with bolts', newMinutes: 1, note: 'Quick-release hydraulic clamps' },
          { taskName: 'Trial runs and adjustments', newMinutes: 0, note: 'Stop blocks & standardized settings' }
        ]
      },
      vsm: {
        dailyDemand: 400,
        availableSecPerDay: 28800,
        unitCost: 350,
        fifoStageIndex: 1,
        fifoHours: 4,
        stages: [
          { name: 'Cutting', vaCycleSec: 20, wipUnits: 800 },
          { name: 'Welding', vaCycleSec: 40, wipUnits: 2000 },
          { name: 'Machining', vaCycleSec: 35, wipUnits: 400 },
          { name: 'Painting', vaCycleSec: 30, wipUnits: 400 },
          { name: 'Assembly', vaCycleSec: 45, wipUnits: 400 }
        ]
      },
      fmea: [
        { station: 'S2 CNC Drilling', mode: 'Spindle Tool Breakage', severity: 9, occurrence: 6, detection: 5, action: 'Tool-life counter & vibration alarm' },
        { station: 'S1 Stamping Press', mode: 'Die Jam / Misfeed', severity: 8, occurrence: 5, detection: 4, action: 'Optical strip sensor & PM checklist' },
        { station: 'S3 Robotic Weld', mode: 'Weld Tip Fouling', severity: 7, occurrence: 4, detection: 5, action: 'Auto tip-dress every 150 cycles' },
        { station: 'S5 Final QC & Pack', mode: 'Label Misalignment', severity: 3, occurrence: 4, detection: 3, action: 'Vision barcode verifier' }
      ],
      spc: {
        lsl: 9.90,
        usl: 10.10,
        valuesText: '10.00, 10.02, 9.99, 10.01, 10.00, 10.03, 9.98, 10.01, 10.02, 9.99'
      },
      forecast: {
        demandsText: '380, 395, 410, 405, 425, 440, 435, 455',
        alpha: 0.3,
        beta: 0.2,
        horizon: 3
      },
      safetyStock: {
        avgDemand: 400,
        stdDemand: 30,
        avgLeadTime: 4,
        stdLeadTime: 0.5,
        serviceLevelPct: 95
      },
      damage: {
        marginPerUnit: 60,
        scrapCostPerUnit: 40,
        overheadPerHour: 250,
        shiftsPerYear: 500
      },
      workstudy: {
        totalTmu: 1200, pfdPct: 15, shiftHours: 8, lineEffPct: 85,
        loadKg: 18, H: 40, V: 75, D: 25, A: 45, FM: 0.75, CM: 1.0
      },
      qualityAdv: {
        lotSize: 4500, aqlMajor: 1.5, aqlMinor: 4.0,
        ev: 0.006, av: 0.004, pv: 0.095,
        d2: 'Stamped bracket flange distortion > 0.3 mm on S1 Press (Line A only).',
        d3: '100% go/no-go fixture gauge check before S2 CNC; quarantine suspect lot.',
        d5: 'Root cause: worn die guide pin. Poka-Yoke: optical strip-alignment sensor + PM pin replacement.'
      },
      financeSc: {
        capex: 3000000, annualCashFlow: 900000, years: 5, discountRatePct: 12,
        buyPrice: 450, inHouseFixed: 1200000, inHouseVar: 290,
        demandStd: 50, orderStd: 100, warehousesBefore: 4, warehousesAfter: 1, baseSafetyStock: 2000
      }
    };
  }

  var STORAGE_KEY = 'line_diagnostic_state_v18';
  var THEME_KEY = 'line_diagnostic_theme_v11';
  var TAB_TITLES = {
    problems: 'Problems — Recent Industrial Cases',
    triage: 'Triage & Diagnosis',
    oee: 'OEE Loss Tree',
    bottleneck: 'Bottleneck Finder',
    balancing: 'Line Balancing (RPW)',
    toc: 'TOC Product Mix',
    smed: 'SMED Changeover',
    vsm: 'Value Stream Math',
    kanban: 'Kanban Sizing',
    'littles-law': "Little's Law",
    risk: 'Risk Control (FMEA & SPC)',
    forecast: 'Forecast & Safety Stock',
    damage: 'Financial Damage & Stress Test',
    ml: 'ML Pattern Recognition & Anomalies',
    workstudy: 'Scheduling, SAM & NIOSH Ergonomics',
    'quality-adv': 'AQL Sampling, Gage R&R & 8D RCA',
    'finance-sc': 'CapEx DCF, Costing & ABC-XYZ',
    validation: 'Validation Suite',
    data: 'Data & CSV'
  };
  var KEY_TAB_ORDER = ['triage', 'oee', 'bottleneck', 'balancing', 'toc', 'smed', 'vsm', 'kanban', 'littles-law'];

  function loadInitialState() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        if (saved && saved.oee && saved.vsm && saved.fmea && saved.workstudy && saved.qualityAdv && saved.financeSc) {
          saved._modified = true;
          return saved;
        }
      }
    } catch (e) {}
    return createDefaultState();
  }

  function persistState() {
    state._modified = true;
    try {
      if (window.localStorage) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
    updateSavePill();
  }

  function applyFactoryScenario(key) {
    var ds = window.LineDiagDatasets && window.LineDiagDatasets[key];
    if (!ds) return false;
    var parsed = Calc.parseStationCsv(ds.csv);
    if (parsed.error || !parsed.stations.length) return false;
    state.activeScenario = key;
    state.csvText = ds.csv;
    state.csvStations = parsed.stations;
    state.bnAvailableSec = ds.bnAvailableSec;
    state.shiftDemand = ds.shiftDemand;
    state.bnStations = parsed.stations.map(function (s) { return { name: s.name, cycleSec: s.cycleSec }; });
    state.oee = Object.assign({}, state.oee, ds.oee);
    if (ds.toc) state.toc = JSON.parse(JSON.stringify(ds.toc));
    if (ds.vsm) state.vsm = JSON.parse(JSON.stringify(ds.vsm));
    if (ds.fmea) state.fmea = JSON.parse(JSON.stringify(ds.fmea));
    if (ds.spc) state.spc = Object.assign({}, ds.spc);
    if (ds.forecast) state.forecast = Object.assign({}, ds.forecast);
    if (ds.safetyStock) state.safetyStock = Object.assign({}, ds.safetyStock);
    if (ds.damage) state.damage = Object.assign({}, ds.damage);
    if (ds.rca) {
      state.qualityAdv.d2 = ds.rca.d2;
      state.qualityAdv.d3 = ds.rca.d3;
      state.qualityAdv.d5 = ds.rca.d5;
    }
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    persistState();
    renderAll();
    showToast('Loaded full scenario: ' + ds.label);
    return true;
  }

  function updateSavePill() {
    var pill = $('save-status-pill');
    if (!pill) return;
    if (state._modified) {
      pill.textContent = 'Modified · Saved';
      pill.classList.add('modified');
    } else {
      pill.textContent = 'Sample Data';
      pill.classList.remove('modified');
    }
  }

  function isDarkTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark';
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      if (window.localStorage) window.localStorage.setItem(THEME_KEY, theme);
    } catch (e) {}
    var lbl = $('theme-toggle-label');
    if (lbl) lbl.textContent = theme === 'dark' ? 'Light Mode' : 'Dark Mode';
    if (typeof window.Chart === 'function') {
      window.Chart.defaults.color = theme === 'dark' ? '#cbd5e1' : '#334155';
      window.Chart.defaults.borderColor = theme === 'dark' ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.1)';
    }
  }

  function closeSidebar() {
    var sb = $('app-sidebar');
    var bd = $('sidebar-backdrop');
    if (sb) sb.classList.remove('open');
    if (bd) bd.classList.add('hidden');
  }

  var state = loadInitialState();
  var charts = {};

  function $(id) {
    return document.getElementById(id);
  }

  function setInputVal(id, val, force) {
    var el = $(id);
    if (!el) return;
    if (!force && document.activeElement === el) return;
    el.value = val;
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.add('hidden'); }, 2800);
  }

  function renderChart(key, canvasId, config) {
    if (typeof window.Chart !== 'function') return;
    var canvas = $(canvasId);
    if (!canvas) return;
    try {
      if (charts[key]) {
        charts[key].destroy();
      }
      charts[key] = new window.Chart(canvas.getContext('2d'), config);
    } catch (err) {
      console.error('Chart render error (' + key + '):', err);
    }
  }

  function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll('.tab-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.tab === tabId);
    });
    document.querySelectorAll('.tab-panel').forEach(function (panel) {
      panel.classList.toggle('hidden', panel.id !== 'tab-' + tabId);
    });
    var titleEl = $('active-module-title');
    if (titleEl && TAB_TITLES[tabId]) titleEl.textContent = TAB_TITLES[tabId];
    closeSidebar();
    renderAll();
  }

  // -------------------------------------------------------------------------
  // Renderers
  // -------------------------------------------------------------------------
  function renderTopKpis(oeeRes, bnRes, rpwRes, tocRes) {
    $('kpi-oee').textContent = (oeeRes.OEE * 100).toFixed(1) + '%';
    $('kpi-oee-sub').textContent = 'A ' + (oeeRes.A * 100).toFixed(1) + '% · P ' + (oeeRes.P * 100).toFixed(1) + '% · Q ' + (oeeRes.Q * 100).toFixed(1) + '%';

    if (bnRes.valid && bnRes.bottleneck) {
      if (bnRes.isAllTied && !bnRes.isOverTakt) {
        $('kpi-bn').textContent = 'Balanced (' + bnRes.tiedCount + ' tied)';
        $('kpi-bn').className = 'kpi-value-sm truncate text-emerald-700';
      } else if (!bnRes.isOverTakt) {
        $('kpi-bn').textContent = bnRes.bottleneck.name + ' (Pacing)';
        $('kpi-bn').className = 'kpi-value-sm truncate text-amber-700';
      } else {
        $('kpi-bn').textContent = bnRes.bottleneck.name;
        $('kpi-bn').className = 'kpi-value-sm truncate text-rose-700';
      }
      $('kpi-bn-sub').textContent = bnRes.bottleneck.cycleSec + 's CT · ' + bnRes.bottleneck.utilPct.toFixed(1) + '% Util';
    }
    if (rpwRes.valid) {
      $('kpi-eff').textContent = (rpwRes.efficiency * 100).toFixed(1) + '%';
      $('kpi-eff-sub').textContent = 'Delay ' + (rpwRes.balanceDelay * 100).toFixed(1) + '% · ' + rpwRes.nActual + ' stations';
    }
    $('kpi-toc').textContent = '$' + Math.round(tocRes.trapDiff).toLocaleString();
    $('kpi-toc-sub').textContent = 'TOC $' + Math.round(tocRes.optimal.totalT).toLocaleString() + ' vs $' + Math.round(tocRes.marginTrap.totalT).toLocaleString();
  }

  var SYMPTOM_META = {
    output: {
      tint: 'tint-output',
      color: '#e11d48',
      icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 18 13.5 8.5 8.5 13.5 1 6"/><polyline points="17 18 23 18 23 12"/></svg>'
    },
    wip: {
      tint: 'tint-wip',
      color: '#d97706',
      icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>'
    },
    stops: {
      tint: 'tint-stops',
      color: '#ea580c',
      icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'
    },
    scrap: {
      tint: 'tint-scrap',
      color: '#9333ea',
      icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
    },
    changeover: {
      tint: 'tint-changeover',
      color: '#2563eb',
      icon: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>'
    }
  };

  function renderHeroDashboard(oeeRes, bnRes, findings) {
    var headline = $('hero-headline');
    var fixBtn = $('hero-fix-btn');
    var dot = $('hero-status-dot');
    var top = findings && findings[0];

    if (headline && fixBtn && dot) {
      if (top) {
        headline.textContent = top.title + ' — ' + top.gain + '.';
        fixBtn.dataset.targetTab = top.targetTab;
        fixBtn.textContent = 'Fix in ' + (TAB_TITLES[top.targetTab] || 'Module') + ' →';
        dot.className = 'status-dot ' + (top.severity === 'CRITICAL' ? 'critical' : (top.severity === 'HIGH' ? 'high' : 'moderate'));
      } else {
        headline.textContent = 'Line is operating within healthy targets across all modules.';
        fixBtn.dataset.targetTab = 'oee';
        fixBtn.textContent = 'Inspect OEE →';
        dot.className = 'status-dot moderate';
      }
    }

    // Animated OEE Radial Donut Gauge + A/P/Q mini bars
    var gaugeBox = $('hero-oee-gauge');
    if (gaugeBox) {
      var dark = isDarkTheme();
      var oeePct = Math.max(0, Math.min(100, oeeRes.OEE * 100));
      var r = 34;
      var circ = 2 * Math.PI * r;
      var offset = circ * (1 - oeePct / 100);
      var ringColor = oeePct >= 85 ? '#10b981' : (oeePct >= 65 ? '#f59e0b' : '#e11d48');
      var trackCol = dark ? '#1e293b' : '#e2e8f0';
      var textCol = dark ? '#f8fafc' : '#0f172a';
      var mutedCol = dark ? '#94a3b8' : '#64748b';

      var pillars = [
        { k: 'Avail', v: oeeRes.A * 100, c: oeeRes.A < 0.85 ? '#e11d48' : '#10b981' },
        { k: 'Perf', v: oeeRes.P * 100, c: oeeRes.P < 0.85 ? '#f59e0b' : '#10b981' },
        { k: 'Qual', v: oeeRes.Q * 100, c: oeeRes.Q < 0.95 ? '#9333ea' : '#10b981' }
      ];

      gaugeBox.innerHTML =
        '<svg width="84" height="84" viewBox="0 0 84 84" class="shrink-0">' +
        '<circle cx="42" cy="42" r="' + r + '" fill="none" stroke="' + trackCol + '" stroke-width="7"/>' +
        '<circle class="gauge-ring-progress" cx="42" cy="42" r="' + r + '" fill="none" stroke="' + ringColor + '" stroke-width="7" stroke-linecap="round" stroke-dasharray="' + circ.toFixed(1) + '" stroke-dashoffset="' + offset.toFixed(1) + '" transform="rotate(-90 42 42)"/>' +
        '<text x="42" y="40" text-anchor="middle" font-family="monospace" font-size="14" font-weight="800" fill="' + textCol + '">' + oeePct.toFixed(1) + '%</text>' +
        '<text x="42" y="53" text-anchor="middle" font-size="9" font-weight="700" fill="' + mutedCol + '">LINE OEE</text>' +
        '</svg>' +
        '<div class="flex-1 space-y-1-5">' +
        pillars.map(function (p) {
          var w = Math.max(4, Math.min(100, p.v));
          return '<div><div class="flex justify-between text-10 font-mono"><span>' + p.k + '</span><strong>' + p.v.toFixed(1) + '%</strong></div>' +
            '<div style="height:5px;border-radius:3px;background:' + trackCol + ';overflow:hidden;margin-top:2px;">' +
            '<div style="height:100%;width:' + w.toFixed(0) + '%;background:' + p.c + ';transition:width 0.5s ease;"></div></div></div>';
        }).join('') +
        '</div>';
    }

    // Animated Mini Production Line SVG on Main Dashboard
    var lineBox = $('hero-line-svg');
    if (lineBox && bnRes && bnRes.valid) {
      var dark2 = isDarkTheme();
      var sts = bnRes.stations;
      var cardW = 116;
      var gap = 30;
      var padX = 14;
      var w = Math.max(520, padX * 2 + sts.length * cardW + Math.max(0, sts.length - 1) * gap);
      var h = 92;
      var textCol2 = dark2 ? '#f1f5f9' : '#0f172a';
      var mutedCol2 = dark2 ? '#94a3b8' : '#64748b';

      var svg = ['<svg viewBox="0 0 ' + w + ' ' + h + '" xmlns="http://www.w3.org/2000/svg">'];
      sts.forEach(function (st, i) {
        var x = padX + i * (cardW + gap);
        var y = 14;
        var isBn = st.isBottleneck;
        var fill = isBn ? (dark2 ? 'rgba(225,29,72,0.18)' : 'rgba(225,29,72,0.08)') : (dark2 ? '#111827' : '#ffffff');
        var stroke = isBn ? '#e11d48' : (st.utilPct > 100 ? '#d97706' : (dark2 ? '#334155' : '#cbd5e1'));
        var lbl = st.name.length > 13 ? st.name.slice(0, 12) + '…' : st.name;

        if (isBn) {
          svg.push('<rect class="svg-pulse-beacon" x="' + (x - 3) + '" y="' + (y - 3) + '" width="' + (cardW + 6) + '" height="68" rx="10" fill="none" stroke="#e11d48" stroke-width="2"/>');
        }
        svg.push('<rect x="' + x + '" y="' + y + '" width="' + cardW + '" height="62" rx="8" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + (isBn ? 1.8 : 1.2) + '"/>');
        svg.push('<text x="' + (x + 10) + '" y="' + (y + 20) + '" font-size="10.5" font-weight="700" fill="' + textCol2 + '">' + escapeHtml(lbl) + '</text>');
        svg.push('<text x="' + (x + 10) + '" y="' + (y + 39) + '" font-family="monospace" font-size="11.5" font-weight="700" fill="' + (isBn ? '#e11d48' : '#10b981') + '">' + st.cycleSec + 's</text>');
        svg.push('<text x="' + (x + cardW - 10) + '" y="' + (y + 39) + '" text-anchor="end" font-family="monospace" font-size="10" fill="' + mutedCol2 + '">' + st.utilPct.toFixed(0) + '%</text>');
        svg.push('<text x="' + (x + 10) + '" y="' + (y + 54) + '" font-family="monospace" font-size="8.5" font-weight="700" fill="' + (isBn ? '#e11d48' : mutedCol2) + '">' + (isBn ? '● BOTTLENECK' : ('Takt ' + bnRes.taktSec.toFixed(0) + 's')) + '</text>');

        if (i < sts.length - 1) {
          var nextIsBn = sts[i + 1].isBottleneck;
          var ax1 = x + cardW + 3;
          var ax2 = x + cardW + gap - 5;
          var lineCol = nextIsBn ? '#e11d48' : '#10b981';
          svg.push('<line class="svg-flow-line" x1="' + ax1 + '" y1="45" x2="' + ax2 + '" y2="45" stroke="' + lineCol + '" stroke-width="2"/>');
          svg.push('<polygon points="' + ax2 + ',41 ' + (ax2 + 5) + ',45 ' + ax2 + ',49" fill="' + lineCol + '"/>');
          if (nextIsBn) {
            var mid = (ax1 + ax2) / 2;
            svg.push('<polygon points="' + mid + ',18 ' + (mid - 8) + ',32 ' + (mid + 8) + ',32" fill="rgba(245,158,11,0.22)" stroke="#d97706" stroke-width="1.3"/>');
            svg.push('<text x="' + mid + '" y="30" text-anchor="middle" font-size="8.5" font-weight="800" fill="#d97706">!</text>');
          }
        }
      });
      svg.push('</svg>');
      lineBox.innerHTML = svg.join('');
    }
  }

  function renderTriage(oeeRes, bnRes, rpwRes, tocRes) {
    var symBox = $('triage-symptoms');
    symBox.innerHTML = Rules.SYMPTOMS.map(function (s) {
      var meta = SYMPTOM_META[s.id] || { tint: '', color: '#64748b', icon: '' };
      var sel = state.selectedSymptom === s.id ? ' selected' : '';
      return '<button type="button" class="triage-choice ' + meta.tint + sel + '" data-symptom="' + s.id + '">' +
        '<div class="flex items-center gap-3">' +
        '<span class="triage-icon-badge" style="color:' + (sel ? '#34d399' : meta.color) + ';">' + meta.icon + '</span>' +
        '<div><div class="text-xs font-bold">' + escapeHtml(s.title) + '</div>' +
        '<div class="text-11 ' + (sel ? 'text-slate-300' : 'text-slate-500') + '">' + escapeHtml(s.subtitle) + '</div></div></div>' +
        '<span class="font-mono text-11">→</span></button>';
    }).join('');

    var qBox = $('triage-questions-box');
    var routeCard = $('triage-route-card');
    if (!state.selectedSymptom) {
      qBox.classList.add('hidden');
    } else {
      var sym = Rules.SYMPTOMS.find(function (s) { return s.id === state.selectedSymptom; });
      if (!sym) {
        state.selectedSymptom = null;
        qBox.classList.add('hidden');
        routeCard.classList.add('hidden');
        return;
      }
      qBox.classList.remove('hidden');
      $('triage-selected-title').textContent = sym.title;
      $('triage-method-path').textContent = '3 checks';

      $('triage-questions-list').innerHTML = sym.questions.map(function (q, idx) {
        var cur = state.triageAnswers[idx];
        return '<div class="triage-question-row"><span class="text-xs text-slate-800">' + escapeHtml(q) + '</span>' +
          '<div class="flex gap-1 shrink-0">' +
          '<button type="button" class="triage-ans' + (cur === 'yes' ? ' selected' : '') + '" data-qidx="' + idx + '" data-ans="yes">Yes</button>' +
          '<button type="button" class="triage-ans' + (cur === 'no' ? ' selected' : '') + '" data-qidx="' + idx + '" data-ans="no">No</button>' +
          '</div></div>';
      }).join('');

      var route = Rules.resolveTriageRoute(state.selectedSymptom, state.triageAnswers, {
        state: state,
        oeeRes: oeeRes,
        bnRes: bnRes
      });
      if (route && Object.keys(state.triageAnswers).length > 0) {
        routeCard.classList.remove('hidden');
        $('triage-method-name').textContent = route.methodName;
        $('triage-route-text').textContent = route.reason;
        $('triage-prefill-note').textContent = route.prefillNote;
        $('triage-go-btn').dataset.targetTab = route.targetTab;
      } else {
        routeCard.classList.add('hidden');
      }
    }

    var findings = Rules.generateDiagnosisFindings({
      oeeInput: state.oee,
      oeeRes: oeeRes,
      bnRes: bnRes,
      rpwRes: rpwRes,
      tocRes: tocRes,
      shiftDemand: state.shiftDemand,
      rpwTaktSec: state.rpwTaktSec
    });

    renderHeroDashboard(oeeRes, bnRes, findings);

    $('diagnosis-list').innerHTML = findings.map(function (f, idx) {
      var isCrit = f.severity === 'CRITICAL';
      var isHigh = f.severity === 'HIGH';
      var badgeCls = isCrit ? 'badge-critical' : (isHigh ? 'badge-high-amber' : 'badge-moderate');
      var cardTint = isCrit ? 'sev-critical' : (isHigh ? 'sev-high' : 'sev-moderate');
      var dotCls = isCrit ? 'critical' : (isHigh ? 'high' : 'moderate');
      return '<article class="finding-card ' + cardTint + '">' +
        '<div class="flex flex-wrap items-center justify-between gap-2">' +
        '<div class="flex items-center gap-2"><span class="status-dot ' + dotCls + '"></span>' +
        '<span class="pill-dark">#' + (idx + 1) + '</span>' +
        '<span class="badge ' + badgeCls + '">' + escapeHtml(f.severity) + '</span>' +
        '<h3 class="text-sm font-bold text-slate-900">' + escapeHtml(f.title) + '</h3></div>' +
        '<button type="button" class="link-blue" data-jump-tab="' + f.targetTab + '">Fix in module →</button></div>' +
        '<div class="mt-2 grid grid-cols-1 sm-grid-cols-2 gap-2 text-xs">' +
        '<div class="finding-cell"><strong>Evidence:</strong> ' + escapeHtml(f.evidence) + '</div>' +
        '<div class="finding-cell"><strong>What&#39;s happening:</strong> ' + escapeHtml(f.whatsHappening) + '</div>' +
        '<div class="finding-cell"><strong>Do next:</strong> ' + escapeHtml(f.doNext) + '</div>' +
        '<div class="finding-cell-gain"><strong>Estimated gain:</strong> ' + escapeHtml(f.gain) + '<br/><span class="text-11 text-slate-600"><strong>Avoid:</strong> ' + escapeHtml(f.doNot) + '</span></div>' +
        '</div></article>';
    }).join('');
  }

  function renderOEE(oeeRes) {
    setInputVal('oee-shift', state.oee.shiftMin);
    setInputVal('oee-planned-stop', state.oee.plannedStopMin);
    setInputVal('oee-breakdown', state.oee.breakdownMin);
    if ($('oee-breakdown-range')) setInputVal('oee-breakdown-range', Math.min(180, state.oee.breakdownMin));
    setInputVal('oee-changeover', state.oee.changeoverMin);
    setInputVal('oee-ideal-ct', state.oee.idealCycleMin);
    setInputVal('oee-total-units', state.oee.totalUnits);
    setInputVal('oee-defects', state.oee.defects);
    setInputVal('oee-minor-stops', state.oee.minorStopsMin);
    setInputVal('oee-reduced-speed', state.oee.reducedSpeedMin);
    setInputVal('oee-startup-rejects', state.oee.startupRejects);
    setInputVal('oee-production-rejects', state.oee.productionRejects);

    $('oee-val-a').textContent = (oeeRes.A * 100).toFixed(1) + '%';
    $('oee-val-p').textContent = (oeeRes.P * 100).toFixed(1) + '%';
    $('oee-val-q').textContent = (oeeRes.Q * 100).toFixed(1) + '%';
    $('oee-val-total').textContent = (oeeRes.OEE * 100).toFixed(1) + '%';

    $('oee-math-a').textContent = 'Planned = ' + state.oee.shiftMin + ' - ' + state.oee.plannedStopMin + ' = ' + oeeRes.plannedTime + 'm\nRun = ' + oeeRes.plannedTime + ' - (' + state.oee.breakdownMin + ' + ' + state.oee.changeoverMin + ') = ' + oeeRes.runTime + 'm\nA = ' + oeeRes.runTime + ' / ' + oeeRes.plannedTime + ' = ' + (oeeRes.A * 100).toFixed(2) + '%';
    $('oee-math-p').textContent = 'NetRun = ' + state.oee.idealCycleMin + ' × ' + state.oee.totalUnits + ' = ' + oeeRes.netRunTime.toFixed(1) + 'm\nP = ' + oeeRes.netRunTime.toFixed(1) + ' / ' + oeeRes.runTime + ' = ' + (oeeRes.P * 100).toFixed(2) + '%';
    $('oee-math-q').textContent = 'Good = ' + state.oee.totalUnits + ' - ' + state.oee.defects + ' = ' + oeeRes.goodUnits + '\nQ = ' + oeeRes.goodUnits + ' / ' + state.oee.totalUnits + ' = ' + (oeeRes.Q * 100).toFixed(2) + '%';
    $('oee-math-total').textContent = 'OEE = A × P × Q\n= ' + oeeRes.A.toFixed(4) + ' × ' + oeeRes.P.toFixed(4) + ' × ' + oeeRes.Q.toFixed(4) + '\n= ' + (oeeRes.OEE * 100).toFixed(2) + '%';

    $('oee-recovery-note').textContent = 'Cutting breakdowns by 50% recovers ' + oeeRes.recovery.recoveredMin.toFixed(1) + ' min -> OEE rises to ' + (oeeRes.recovery.newOEE * 100).toFixed(1) + '% (+' + oeeRes.recovery.extraGoodUnits.toFixed(1) + ' good units/shift).';
    $('oee-math-recovery').textContent = 'Recovered = 0.5 × ' + state.oee.breakdownMin + ' = ' + oeeRes.recovery.recoveredMin.toFixed(1) + 'm\nNew A = ' + (oeeRes.recovery.newA * 100).toFixed(2) + '% -> New OEE = ' + (oeeRes.recovery.newOEE * 100).toFixed(2) + '%';

    var six = oeeRes.sixBigLosses;
    var tiles = [
      ['1. Breakdowns', six.breakdownsMin],
      ['2. Changeovers', six.changeoversMin],
      ['3. Minor Stops', six.minorStopsMin],
      ['4. Reduced Speed', six.reducedSpeedMin],
      ['5. Prod Rejects', six.productionRejectsMin],
      ['6. Startup Rejects', six.startupRejectsMin]
    ];
    $('oee-six-losses-grid').innerHTML = tiles.map(function (t) {
      return '<div class="loss-tile"><div class="loss-tile-label">' + t[0] + '</div><div class="loss-tile-val">' + t[1].toFixed(1) + ' m</div></div>';
    }).join('');
    $('oee-math-six-losses').textContent = 'Fully Productive = ' + oeeRes.fullyProdTime.toFixed(1) + 'm | Planned = ' + oeeRes.plannedTime.toFixed(1) + 'm | Total Loss = ' + (oeeRes.plannedTime - oeeRes.fullyProdTime).toFixed(1) + 'm';

    var pareto = Calc.computeDowntimePareto(state.csvStations, state.oee);
    $('oee-math-pareto').textContent = pareto.items.map(function (it, idx) {
      return (idx + 1) + '. ' + it.reason + ': ' + it.minutes.toFixed(1) + 'm (' + it.pct.toFixed(1) + '%, cum ' + it.cumPct.toFixed(1) + '%)';
    }).join('\n') || 'No active downtime reasons.';

    if (state.activeTab === 'oee') {
      renderChart('oeeTree', 'chart-oee-tree', {
        type: 'bar',
        data: {
          labels: ['Planned Time', 'Run Time (A)', 'Net Run (P)', 'Fully Productive (OEE)'],
          datasets: [{
            label: 'Minutes per Shift',
            data: [oeeRes.plannedTime, oeeRes.runTime, oeeRes.netRunTime, oeeRes.fullyProdTime],
            backgroundColor: ['#475569', '#2563eb', '#d97706', '#10b981'],
            borderRadius: 6
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 480, easing: 'easeOutQuart' },
          plugins: { legend: { display: false } },
          scales: { x: { beginAtZero: true, title: { display: true, text: 'Minutes' } } }
        }
      });

      renderChart('oeePareto', 'chart-oee-pareto', {
        type: 'bar',
        data: {
          labels: pareto.items.map(function (it) { return it.reason.length > 22 ? it.reason.slice(0, 21) + '…' : it.reason; }),
          datasets: [
            {
              label: 'Downtime (min)',
              data: pareto.items.map(function (it) { return it.minutes; }),
              backgroundColor: 'rgba(225, 29, 72, 0.82)',
              borderRadius: 6,
              yAxisID: 'y'
            },
            {
              type: 'line',
              label: 'Cumulative %',
              data: pareto.items.map(function (it) { return Number(it.cumPct.toFixed(1)); }),
              borderColor: '#f59e0b',
              backgroundColor: '#f59e0b',
              tension: 0.25,
              borderWidth: 2.5,
              pointRadius: 4,
              yAxisID: 'y1'
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 480, easing: 'easeOutQuart' },
          scales: {
            y: { beginAtZero: true, title: { display: true, text: 'Minutes' } },
            y1: { beginAtZero: true, max: 100, position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'Cum %' } }
          }
        }
      });
    }
  }

  function renderBottleneckSvg(bnRes) {
    var box = $('bn-svg-flow');
    if (!box || !bnRes || !bnRes.valid) return;
    var dark = isDarkTheme();
    var stList = bnRes.stations;
    var cardW = 132;
    var gap = 28;
    var padX = 16;
    var w = Math.max(560, padX * 2 + stList.length * cardW + Math.max(0, stList.length - 1) * gap);
    var h = 104;
    var textCol = dark ? '#f1f5f9' : '#0f172a';
    var mutedCol = dark ? '#94a3b8' : '#64748b';
    var baseFill = dark ? '#1e293b' : '#f8fafc';
    var baseStroke = dark ? '#334155' : '#cbd5e1';

    var parts = ['<svg viewBox="0 0 ' + w + ' ' + h + '" xmlns="http://www.w3.org/2000/svg">'];
    stList.forEach(function (st, i) {
      var x = padX + i * (cardW + gap);
      var y = 12;
      var isCrisis = st.isOverTakt && st.isAtMax;
      var isPacing = !st.isOverTakt && st.isAtMax && !bnRes.isAllTied;
      var fill = isCrisis ? (dark ? 'rgba(225,29,72,0.22)' : '#fff1f2') : (isPacing ? (dark ? 'rgba(245,158,11,0.16)' : '#fffbeb') : baseFill);
      var stroke = isCrisis ? '#e11d48' : (isPacing ? '#d97706' : (st.isOverTakt ? '#d97706' : baseStroke));
      var barW = Math.min(100, Math.max(8, st.utilPct)) * 1.08;
      var barCol = isCrisis ? '#e11d48' : (isPacing || st.isOverTakt ? '#f59e0b' : '#10b981');
      var label = st.name.length > 15 ? st.name.slice(0, 14) + '…' : st.name;

      parts.push('<rect x="' + x + '" y="' + y + '" width="' + cardW + '" height="78" rx="8" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + (st.isBottleneck ? 2 : 1.2) + '"/>');
      parts.push('<text x="' + (x + 10) + '" y="' + (y + 20) + '" font-size="11" font-weight="700" fill="' + textCol + '">' + escapeHtml(label) + '</text>');
      parts.push('<text x="' + (x + 10) + '" y="' + (y + 39) + '" font-family="monospace" font-size="12" font-weight="700" fill="' + (st.isBottleneck ? '#e11d48' : textCol) + '">' + st.cycleSec + 's CT</text>');
      parts.push('<text x="' + (x + cardW - 10) + '" y="' + (y + 39) + '" text-anchor="end" font-family="monospace" font-size="10" fill="' + mutedCol + '">' + st.utilPct.toFixed(0) + '%</text>');
      parts.push('<rect x="' + (x + 10) + '" y="' + (y + 52) + '" width="112" height="7" rx="3.5" fill="' + (dark ? '#0f172a' : '#e2e8f0') + '"/>');
      parts.push('<rect x="' + (x + 10) + '" y="' + (y + 52) + '" width="' + Math.min(112, barW).toFixed(1) + '" height="7" rx="3.5" fill="' + barCol + '"/>');
      parts.push('<text x="' + (x + 10) + '" y="' + (y + 71) + '" font-family="monospace" font-size="9.5" fill="' + mutedCol + '">' + (isCrisis ? 'BOTTLENECK' : (isPacing ? 'PACING · ' + st.capacity + ' u' : ('Cap ' + st.capacity + ' u'))) + '</text>');

      if (i < stList.length - 1) {
        var ax1 = x + cardW + 4;
        var ax2 = x + cardW + gap - 6;
        parts.push('<line class="svg-flow-line" x1="' + ax1 + '" y1="51" x2="' + ax2 + '" y2="51" stroke="' + (st.isBottleneck ? '#e11d48' : '#10b981') + '" stroke-width="2"/>');
        parts.push('<polygon points="' + ax2 + ',47 ' + (ax2 + 6) + ',51 ' + ax2 + ',55" fill="' + mutedCol + '"/>');
      }
    });
    parts.push('</svg>');
    box.innerHTML = parts.join('');
  }

  function renderVsmSvg(vsm) {
    var box = $('vsm-svg-map');
    if (!box || !vsm || !vsm.valid) return;
    var dark = isDarkTheme();
    var stages = vsm.stages;
    var fut = vsm.futureState;
    var stepW = 148;
    var padX = 16;
    var w = Math.max(620, padX * 2 + stages.length * stepW);
    var h = 148;
    var textCol = dark ? '#f1f5f9' : '#0f172a';
    var mutedCol = dark ? '#94a3b8' : '#64748b';
    var boxFill = dark ? '#1e293b' : '#f8fafc';
    var boxStroke = dark ? '#334155' : '#cbd5e1';

    var parts = ['<svg viewBox="0 0 ' + w + ' ' + h + '" xmlns="http://www.w3.org/2000/svg">'];
    var timeline = [];
    stages.forEach(function (st, i) {
      var x = padX + i * stepW;
      var isTarget = i === fut.targetStageIndex;
      var triCol = isTarget ? '#10b981' : '#f59e0b';
      var triFill = isTarget ? 'rgba(16,185,129,0.2)' : 'rgba(245,158,11,0.16)';

      // Inventory Triangle (upstream WIP)
      var tx = x + 22;
      parts.push('<polygon points="' + tx + ',18 ' + (tx - 16) + ',46 ' + (tx + 16) + ',46" fill="' + triFill + '" stroke="' + triCol + '" stroke-width="1.6"/>');
      parts.push('<text x="' + tx + '" y="41" text-anchor="middle" font-family="monospace" font-size="10" font-weight="700" fill="' + triCol + '">I</text>');
      parts.push('<text x="' + tx + '" y="59" text-anchor="middle" font-family="monospace" font-size="9.5" font-weight="700" fill="' + (isTarget ? '#10b981' : textCol) + '">' + st.wipUnits + 'u</text>');
      parts.push('<text x="' + tx + '" y="71" text-anchor="middle" font-family="monospace" font-size="9" fill="' + mutedCol + '">' + (isTarget ? ('→' + fut.laneUnits.toFixed(0) + 'u FIFO') : (st.daysOfSupply.toFixed(1) + 'd')) + '</text>');

      // Process Box
      var bx = x + 52;
      var bw = 88;
      var lbl = st.name.length > 11 ? st.name.slice(0, 10) + '…' : st.name;
      parts.push('<rect x="' + bx + '" y="16" width="' + bw + '" height="54" rx="6" fill="' + boxFill + '" stroke="' + (isTarget ? '#10b981' : boxStroke) + '" stroke-width="' + (isTarget ? 1.8 : 1.2) + '"/>');
      parts.push('<text x="' + (bx + bw / 2) + '" y="36" text-anchor="middle" font-size="10.5" font-weight="700" fill="' + textCol + '">' + escapeHtml(lbl) + '</text>');
      parts.push('<text x="' + (bx + bw / 2) + '" y="55" text-anchor="middle" font-family="monospace" font-size="10" fill="#10b981">VA ' + st.vaCycleSec + 's</text>');

      // Sawtooth timeline segment (high = wait days, low = VA seconds)
      timeline.push((x + 4) + ',102 ' + (bx) + ',102 ' + (bx) + ',124 ' + (bx + bw) + ',124 ' + (bx + bw) + ',102');
      parts.push('<text x="' + (x + 26) + '" y="97" text-anchor="middle" font-family="monospace" font-size="9" fill="' + mutedCol + '">' + st.daysOfSupply.toFixed(1) + 'd</text>');
      parts.push('<text x="' + (bx + bw / 2) + '" y="138" text-anchor="middle" font-family="monospace" font-size="9" fill="#10b981">' + st.vaCycleSec + 's</text>');
    });
    parts.push('<polyline points="' + timeline.join(' ') + '" fill="none" stroke="' + (dark ? '#64748b' : '#475569') + '" stroke-width="1.6"/>');
    parts.push('</svg>');
    box.innerHTML = parts.join('');
    var badge = $('vsm-svg-badge');
    if (badge) badge.textContent = 'PCE ' + vsm.currentPcePct.toFixed(4) + '% → ' + fut.futurePcePct.toFixed(4) + '%';
  }

  function renderBottleneck(bnRes) {
    setInputVal('bn-available-sec', state.bnAvailableSec);
    setInputVal('bn-demand', state.shiftDemand);
    if ($('bn-demand-range')) setInputVal('bn-demand-range', Math.min(1000, Math.max(100, state.shiftDemand)));

    $('bn-station-tbody').innerHTML = bnRes.stations.map(function (st, idx) {
      var isCrisis = st.isOverTakt && st.isAtMax;
      var rowCls = isCrisis ? ' class="row-bottleneck"' : '';
      var badgeCls = st.status === 'BOTTLENECK' ? 'badge-bn' : (st.status === 'OVER TAKT' || st.status === 'PACING' || st.status === 'PACING (TIE)' ? 'badge-over-takt' : 'badge-ok');
      var badge = '<span class="badge ' + badgeCls + '">' + escapeHtml(st.status) + '</span>';
      return '<tr' + rowCls + '><td><input type="text" class="input-sm w-32 bn-st-name" data-idx="' + idx + '" value="' + escapeHtml(st.name) + '" /></td>' +
        '<td><input type="number" min="1" step="1" class="input-sm w-16 bn-st-ct" data-idx="' + idx + '" value="' + st.cycleSec + '" /></td>' +
        '<td class="font-mono">' + st.utilPct.toFixed(1) + '%</td>' +
        '<td class="font-mono">' + st.capacity + '</td>' +
        '<td>' + badge + '</td>' +
        '<td><button type="button" class="rpw-del-btn bn-st-del" data-idx="' + idx + '" title="Remove">×</button></td></tr>';
    }).join('');

    if (bnRes.valid && bnRes.bottleneck) {
      $('bn-val-takt').textContent = bnRes.taktSec.toFixed(1) + ' s';
      $('bn-val-takt-sub').textContent = state.bnAvailableSec + ' / ' + state.shiftDemand;
      if (bnRes.isAllTied && !bnRes.isOverTakt) {
        $('bn-val-station').textContent = 'Balanced (' + bnRes.tiedCount + '-way tie)';
        $('bn-val-station').className = 'kpi-value-sm truncate text-emerald-700';
      } else if (!bnRes.isOverTakt) {
        $('bn-val-station').textContent = bnRes.bottleneck.name + ' (Pacing)';
        $('bn-val-station').className = 'kpi-value-sm truncate text-amber-700';
      } else {
        $('bn-val-station').textContent = bnRes.bottleneck.name;
        $('bn-val-station').className = 'kpi-value-sm truncate text-rose-700';
      }
      $('bn-val-station-ct').textContent = bnRes.bottleneck.cycleSec + ' s/unit';
      $('bn-val-util').textContent = bnRes.bottleneck.utilPct.toFixed(1) + '%';
      $('bn-val-cap').textContent = bnRes.shiftCapacity + ' u';
      $('bn-val-gap').textContent = bnRes.capacityGap > 0 ? ('Gap: -' + bnRes.capacityGap + ' u') : ('Surplus: +' + Math.abs(bnRes.capacityGap) + ' u');
      $('bn-math-panel').textContent =
        'Takt = ' + state.bnAvailableSec + ' / ' + state.shiftDemand + ' = ' + bnRes.taktSec.toFixed(2) + ' s/unit\n' +
        'Bottleneck = ' + bnRes.bottleneck.name + ' (' + bnRes.bottleneck.cycleSec + ' s) -> Util = ' + bnRes.bottleneck.utilPct.toFixed(2) + '%\n' +
        'Shift Capacity = floor(' + state.bnAvailableSec + ' / ' + bnRes.bottleneck.cycleSec + ') = ' + bnRes.shiftCapacity + ' units\n' +
        'Capacity Gap = ' + state.shiftDemand + ' - ' + bnRes.shiftCapacity + ' = ' + bnRes.capacityGap + ' units';

      renderBottleneckSvg(bnRes);
      if (state.activeTab === 'bottleneck') {
        renderChart('bn', 'chart-bn', {
          type: 'bar',
          data: {
            labels: bnRes.stations.map(function (s) { return s.name; }),
            datasets: [
              { label: 'Cycle Time (s)', data: bnRes.stations.map(function (s) { return s.cycleSec; }), backgroundColor: bnRes.stations.map(function (s) { return (s.isOverTakt && s.isAtMax) ? '#e11d48' : (s.isOverTakt ? '#f59e0b' : (s.isAtMax && !bnRes.isAllTied ? '#d97706' : '#10b981')); }) },
              { type: 'line', label: 'Takt (' + bnRes.taktSec.toFixed(1) + 's)', data: bnRes.stations.map(function () { return bnRes.taktSec; }), borderColor: '#059669', borderDash: [6, 4], pointRadius: 0 }
            ]
          },
          options: { responsive: true, maintainAspectRatio: false }
        });
      }
    }
  }

  function renderRPW(rpwRes) {
    setInputVal('rpw-takt', state.rpwTaktSec);
    var rpwMap = {};
    (rpwRes.rpwList || []).forEach(function (t) { rpwMap[t.id] = t.rpw; });

    $('rpw-tasks-tbody').innerHTML = state.rpwTasks.map(function (t, idx) {
      return '<tr><td><input type="text" class="input-sm w-14 rpw-id" data-idx="' + idx + '" value="' + escapeHtml(t.id) + '" /></td>' +
        '<td><input type="number" min="1" class="input-sm w-16 rpw-time" data-idx="' + idx + '" value="' + t.time + '" /></td>' +
        '<td><input type="text" class="input-sm w-24 rpw-preds" data-idx="' + idx + '" value="' + escapeHtml(t.preds.join(',')) + '" /></td>' +
        '<td class="font-mono font-bold">' + (rpwMap[t.id] || 0) + '</td>' +
        '<td><button type="button" class="rpw-del-btn rpw-del" data-idx="' + idx + '">×</button></td></tr>';
    }).join('');

    var warn = $('rpw-warning-banner');
    if (rpwRes.hasOverTaktTasks) {
      warn.classList.remove('hidden');
      warn.textContent = 'Warning: Task(s) exceed Takt (' + state.rpwTaktSec + 's): ' + rpwRes.overTaktTasks.map(function (t) { return t.id + ' (' + t.time + 's)'; }).join(', ');
    } else {
      warn.classList.add('hidden');
    }

    if (rpwRes.valid) {
      $('rpw-val-n').textContent = rpwRes.nActual + ' / ' + rpwRes.nMin;
      $('rpw-val-eff').textContent = (rpwRes.efficiency * 100).toFixed(1) + '%';
      $('rpw-val-delay').textContent = (rpwRes.balanceDelay * 100).toFixed(1) + '%';
      $('rpw-val-si').textContent = rpwRes.smoothnessIndex.toFixed(2);
      $('rpw-stations-list').innerHTML = rpwRes.stations.map(function (s) {
        return '<div class="rpw-station-row' + (s.overTakt ? ' over-takt' : '') + '"><strong>Station ' + s.index + ':</strong> ' +
          s.tasks.map(function (t) { return t.id + ' (' + t.time + 's)'; }).join(' + ') +
          '<span class="font-mono font-bold">' + s.load + 's / ' + state.rpwTaktSec + 's</span></div>';
      }).join('');
      $('rpw-math-panel').textContent =
        'Total Work = ' + rpwRes.totalWork + 's | N_min = ceil(' + rpwRes.totalWork + '/' + state.rpwTaktSec + ') = ' + rpwRes.nMin + ' | Actual = ' + rpwRes.nActual + '\n' +
        'Efficiency = ' + (rpwRes.efficiency * 100).toFixed(2) + '% | Balance Delay = ' + (rpwRes.balanceDelay * 100).toFixed(2) + '% | SI = ' + rpwRes.smoothnessIndex.toFixed(2);

      if (state.activeTab === 'balancing') {
        renderChart('rpw', 'chart-rpw', {
          type: 'bar',
          data: {
            labels: rpwRes.stations.map(function (s) { return 'S' + s.index; }),
            datasets: [
              { label: 'Load (s)', data: rpwRes.stations.map(function (s) { return s.load; }), backgroundColor: '#2563eb' },
              { type: 'line', label: 'Takt (' + state.rpwTaktSec + 's)', data: rpwRes.stations.map(function () { return state.rpwTaktSec; }), borderColor: '#e11d48', borderDash: [5, 4], pointRadius: 0 }
            ]
          },
          options: { responsive: true, maintainAspectRatio: false }
        });
      }
    }
  }

  function renderTOC(tocRes) {
    setInputVal('toc-cap', state.toc.bottleneckCapMin);
    setInputVal('toc-oe', state.toc.operatingExpense);
    $('toc-products-tbody').innerHTML = tocRes.enriched.map(function (p, idx) {
      return '<tr><td><input type="text" class="input-sm w-16 toc-name" data-idx="' + idx + '" value="' + escapeHtml(p.name) + '" /></td>' +
        '<td><input type="number" class="input-sm w-16 toc-price" data-idx="' + idx + '" value="' + p.price + '" /></td>' +
        '<td><input type="number" class="input-sm w-16 toc-mat" data-idx="' + idx + '" value="' + p.materialCost + '" /></td>' +
        '<td><input type="number" min="0.1" step="0.5" class="input-sm w-14 toc-bn" data-idx="' + idx + '" value="' + p.bnMin + '" /></td>' +
        '<td><input type="number" min="0" class="input-sm w-16 toc-dem" data-idx="' + idx + '" value="' + p.demandCap + '" /></td>' +
        '<td class="font-mono font-bold">$' + p.tPerMin.toFixed(2) + '</td>' +
        '<td><button type="button" class="rpw-del-btn toc-del" data-idx="' + idx + '">×</button></td></tr>';
    }).join('');

    $('toc-opt-t').textContent = '$' + tocRes.optimal.totalT.toLocaleString(undefined, { maximumFractionDigits: 2 });
    $('toc-opt-profit').textContent = 'Net Profit: $' + tocRes.optimal.netProfit.toLocaleString(undefined, { maximumFractionDigits: 2 });
    $('toc-opt-plan').textContent = tocRes.optimal.plan.map(function (p) { return p.name + ': ' + Number(p.qty.toFixed(2)); }).join(' · ');

    $('toc-trap-t').textContent = '$' + tocRes.marginTrap.totalT.toLocaleString(undefined, { maximumFractionDigits: 2 });
    $('toc-trap-profit').textContent = 'Net Profit: $' + tocRes.marginTrap.netProfit.toLocaleString(undefined, { maximumFractionDigits: 2 });
    $('toc-trap-plan').textContent = tocRes.marginTrap.plan.map(function (p) { return p.name + ': ' + Number(p.qty.toFixed(2)); }).join(' · ');

    $('toc-trap-alert').textContent = tocRes.plansDiffer
      ? 'Margin Trap Detected: Unit-margin ordering sacrifices $' + tocRes.trapDiff.toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' in weekly throughput.'
      : 'No Margin Trap: Both rankings produce the same optimal plan.';

    $('toc-math-panel').textContent = tocRes.enriched.map(function (p) {
      return p.name + ': T = $' + p.price + ' - $' + p.materialCost + ' = $' + p.unitT + ' | T/min = $' + p.tPerMin.toFixed(2) + ' (Rank #' + p.tRank + ')';
    }).join('\n');

    if (state.activeTab === 'toc') {
      renderChart('toc', 'chart-toc', {
        type: 'bar',
        data: {
          labels: tocRes.enriched.map(function (p) { return p.name; }),
          datasets: [
            { label: 'Unit Margin ($/u)', data: tocRes.enriched.map(function (p) { return p.unitT; }), backgroundColor: 'rgba(148, 163, 184, 0.75)', borderRadius: 6, yAxisID: 'y' },
            { label: 'T / Bottleneck Min ($/min)', data: tocRes.enriched.map(function (p) { return Number(p.tPerMin.toFixed(2)); }), backgroundColor: '#10b981', borderRadius: 6, yAxisID: 'y1' }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 480, easing: 'easeOutQuart' },
          scales: {
            y: { beginAtZero: true, title: { display: true, text: 'Unit Margin ($)' } },
            y1: { beginAtZero: true, position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: '$/Bottleneck Min' } }
          }
        }
      });
    }
  }

  function renderKanban() {
    setInputVal('kb-shift-demand', state.kanban.shiftDemand);
    setInputVal('kb-shift-hours', state.kanban.shiftHours);
    setInputVal('kb-lead-time', state.kanban.leadTimeHours);
    setInputVal('kb-bin-size', state.kanban.binSize);
    setInputVal('kb-safety-pct', state.kanban.safetyFactorPct);
    if ($('kb-safety-range')) setInputVal('kb-safety-range', Math.min(50, state.kanban.safetyFactorPct));

    var kb = Calc.computeKanban(state.kanban);
    if (!kb.valid) return;
    $('kb-derived-rate').textContent = kb.demandPerHour.toFixed(2) + ' units/hour';
    $('kb-val-cards').textContent = kb.cards + ' cards';
    $('kb-val-dph').textContent = kb.demandPerHour.toFixed(1);
    $('kb-val-raw').textContent = kb.rawCards.toFixed(2);
    $('kb-val-max-wip').textContent = kb.maxWipUnits.toFixed(0) + ' u';
    $('kb-math-panel').textContent =
      'D = ' + state.kanban.shiftDemand + ' / ' + state.kanban.shiftHours + ' = ' + kb.demandPerHour.toFixed(2) + ' u/h\n' +
      'N = ceil(' + kb.demandPerHour.toFixed(2) + ' × ' + kb.leadTimeHours + ' × (1 + ' + kb.safetyFactor.toFixed(2) + ') / ' + kb.binSize + ') = ceil(' + kb.rawCards.toFixed(2) + ') = ' + kb.cards + ' cards';

    if (state.activeTab === 'kanban') {
      renderChart('kb', 'chart-kb', {
        type: 'bar',
        data: {
          labels: ['Lead-Time Demand', 'Safety Buffer', 'Authorized Max WIP'],
          datasets: [{ label: 'Units', data: [kb.leadTimeDemandUnits, kb.safetyBufferUnits, kb.maxWipUnits], backgroundColor: ['#2563eb', '#d97706', '#059669'] }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
      });
    }
  }

  function renderLittlesLaw() {
    setInputVal('ll-throughput', state.littlesLaw.throughput);
    setInputVal('ll-wip-before', state.littlesLaw.wipBefore);
    setInputVal('ll-wip-after', state.littlesLaw.wipAfter);

    var bef = Calc.computeLittlesLaw({ throughput: state.littlesLaw.throughput, wip: state.littlesLaw.wipBefore });
    var aft = Calc.computeLittlesLaw({ throughput: state.littlesLaw.throughput, wip: state.littlesLaw.wipAfter });
    if (!bef.valid || !aft.valid) return;

    var deltaLt = aft.leadTime - bef.leadTime;
    var deltaPct = bef.leadTime > 0 ? (deltaLt / bef.leadTime) * 100 : 0;
    var deltaWip = state.littlesLaw.wipAfter - state.littlesLaw.wipBefore;

    $('ll-val-before-lt').textContent = bef.leadTime.toFixed(2) + ' h';
    $('ll-val-before-wip').textContent = 'WIP: ' + state.littlesLaw.wipBefore + ' u';
    $('ll-val-after-lt').textContent = aft.leadTime.toFixed(2) + ' h';
    $('ll-val-after-wip').textContent = 'WIP: ' + state.littlesLaw.wipAfter + ' u';
    $('ll-val-delta-lt').textContent = (deltaLt >= 0 ? '+' : '') + deltaLt.toFixed(2) + ' h';
    $('ll-val-delta-pct').textContent = (deltaPct >= 0 ? '+' : '') + deltaPct.toFixed(1) + '%';
    $('ll-val-delta-wip').textContent = (deltaWip >= 0 ? '+' : '') + deltaWip + ' u';
    $('ll-summary-note').textContent = 'At ' + state.littlesLaw.throughput + ' u/h, moving WIP from ' + state.littlesLaw.wipBefore + ' to ' + state.littlesLaw.wipAfter + ' changes lead time by ' + deltaLt.toFixed(2) + ' h (' + deltaPct.toFixed(1) + '%).';
    $('ll-math-panel').textContent =
      'Before: L = ' + state.littlesLaw.wipBefore + ' / ' + state.littlesLaw.throughput + ' = ' + bef.leadTime.toFixed(2) + ' h\n' +
      'After:  L = ' + state.littlesLaw.wipAfter + ' / ' + state.littlesLaw.throughput + ' = ' + aft.leadTime.toFixed(2) + ' h';

    if (state.activeTab === 'littles-law') {
      renderChart('ll', 'chart-ll', {
        type: 'bar',
        data: {
          labels: ['Before', 'After'],
          datasets: [{ label: 'Lead Time (hours)', data: [bef.leadTime, aft.leadTime], backgroundColor: ['#0f172a', '#059669'] }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
      });
    }
  }

  function renderSMED() {
    setInputVal('smed-per-day', state.smed.changeoversPerDay);
    setInputVal('smed-days-yr', state.smed.workingDaysPerYear);
    var res = Calc.computeSMED(state.smed);

    $('smed-tasks-tbody').innerHTML = res.taskBreakdown.map(function (t, idx) {
      return '<tr><td class="font-mono">' + (idx + 1) + '</td>' +
        '<td><input type="text" class="input-sm w-44 smed-t-name" data-idx="' + idx + '" value="' + escapeHtml(t.name) + '" /></td>' +
        '<td><input type="number" min="0" step="0.5" class="input-sm w-14 smed-t-min" data-idx="' + idx + '" value="' + t.beforeMin + '" /></td>' +
        '<td><select class="input-sm smed-t-tag" data-idx="' + idx + '"><option value="Internal"' + (t.tag === 'Internal' ? ' selected' : '') + '>Internal</option><option value="External"' + (t.tag === 'External' ? ' selected' : '') + '>External</option></select></td>' +
        '<td class="font-mono font-bold">' + t.netInternalMin + '</td>' +
        '<td><button type="button" class="rpw-del-btn smed-t-del" data-idx="' + idx + '">×</button></td></tr>';
    }).join('');

    $('smed-improvements-tbody').innerHTML = state.smed.improvements.map(function (imp, idx) {
      return '<tr><td><input type="text" class="input-sm w-40 smed-i-name" data-idx="' + idx + '" value="' + escapeHtml(imp.taskName) + '" /></td>' +
        '<td><input type="number" min="0" step="0.5" class="input-sm w-14 smed-i-min" data-idx="' + idx + '" value="' + imp.newMinutes + '" /></td>' +
        '<td><input type="text" class="input-sm w-40 smed-i-note" data-idx="' + idx + '" value="' + escapeHtml(imp.note || '') + '" /></td>' +
        '<td><button type="button" class="rpw-del-btn smed-i-del" data-idx="' + idx + '">×</button></td></tr>';
    }).join('');

    $('smed-val-before').textContent = res.totalBeforeMin + ' m';
    $('smed-sub-before').textContent = res.totalTasks + ' tasks';
    $('smed-val-ext').textContent = res.externalCount + '/' + res.totalTasks;
    $('smed-sub-ext').textContent = res.externalPct.toFixed(1) + '% external';
    $('smed-val-conv').textContent = res.afterConversionMin + ' m';
    $('smed-val-after').textContent = res.afterImprovementsMin + ' m';
    $('smed-val-saved-min').textContent = res.minutesSaved + ' m';
    $('smed-val-saved-pct').textContent = res.percentSaved.toFixed(1) + '%';
    $('smed-val-hours').textContent = res.hoursRecoveredPerYear.toFixed(0) + ' h';
    $('smed-sub-hours').textContent = state.smed.changeoversPerDay + '/d × ' + state.smed.workingDaysPerYear + 'd';
    $('smed-val-epq').textContent = res.epqReductionPct.toFixed(1) + '%';
    $('smed-math-panel').textContent =
      'Before = ' + res.totalBeforeMin + 'm | After Externalizing = ' + res.afterConversionMin + 'm | After Improvements = ' + res.afterImprovementsMin + 'm\n' +
      'Saved = ' + res.minutesSaved + 'm (' + res.percentSaved.toFixed(1) + '%) -> (' + res.minutesSaved + ' × ' + state.smed.changeoversPerDay + ' × ' + state.smed.workingDaysPerYear + ') / 60 = ' + res.hoursRecoveredPerYear.toFixed(1) + ' h/yr\n' +
      'EPQ Lot Reduction = (1 - sqrt(' + res.afterImprovementsMin + ' / ' + res.totalBeforeMin + ')) × 100 = ' + res.epqReductionPct.toFixed(2) + '%';

    if (state.activeTab === 'smed') {
      renderChart('smed', 'chart-smed', {
        type: 'bar',
        data: {
          labels: ['Before SMED', 'After Externalize', 'After Improvements'],
          datasets: [{ label: 'Internal Stoppage (min)', data: [res.totalBeforeMin, res.afterConversionMin, res.afterImprovementsMin], backgroundColor: ['#0f172a', '#d97706', '#059669'] }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
      });
    }
  }

  // -------------------------------------------------------------------------
  // STEP 8: Value Stream Math (VSM) Renderer
  // -------------------------------------------------------------------------
  function renderVSM() {
    setInputVal('vsm-demand', state.vsm.dailyDemand);
    setInputVal('vsm-avail-sec', state.vsm.availableSecPerDay);
    setInputVal('vsm-unit-cost', state.vsm.unitCost);
    setInputVal('vsm-fifo-hours', state.vsm.fifoHours);
    if ($('vsm-fifo-hours-range')) setInputVal('vsm-fifo-hours-range', Math.min(16, Math.max(0.5, state.vsm.fifoHours)));

    var vsm = Calc.computeVSM(state.vsm);

    // Populate FIFO stage selector
    var sel = $('vsm-fifo-stage');
    sel.innerHTML = state.vsm.stages.map(function (st, idx) {
      return '<option value="' + idx + '"' + (idx === state.vsm.fifoStageIndex ? ' selected' : '') + '>' + escapeHtml(st.name) + ' (' + st.wipUnits + ' u)</option>';
    }).join('');

    $('vsm-stages-tbody').innerHTML = state.vsm.stages.map(function (st, idx) {
      var days = vsm.valid && vsm.stages[idx] ? vsm.stages[idx].daysOfSupply.toFixed(2) : '—';
      return '<tr>' +
        '<td><input type="text" class="input-sm w-24 vsm-st-name" data-idx="' + idx + '" value="' + escapeHtml(st.name) + '" /></td>' +
        '<td><input type="number" min="0" step="1" class="input-sm w-16 vsm-st-va" data-idx="' + idx + '" value="' + st.vaCycleSec + '" /></td>' +
        '<td><input type="number" min="0" step="10" class="input-sm w-20 vsm-st-wip" data-idx="' + idx + '" value="' + st.wipUnits + '" /></td>' +
        '<td class="font-mono font-bold">' + days + ' d</td>' +
        '<td><button type="button" class="rpw-del-btn vsm-st-del" data-idx="' + idx + '" title="Remove stage">×</button></td>' +
        '</tr>';
    }).join('');

    if (!vsm.valid) return;
    var fut = vsm.futureState;

    $('vsm-cur-days').textContent = vsm.totalInventoryDays.toFixed(1) + ' d';
    $('vsm-cur-lt').textContent = Math.round(vsm.currentLeadTimeSec).toLocaleString() + ' s';
    $('vsm-cur-va').textContent = 'VA: ' + vsm.totalVaSec + ' s';
    $('vsm-cur-pce').textContent = vsm.currentPcePct.toFixed(4) + '%';

    $('vsm-fut-lane').textContent = Number(fut.laneUnits.toFixed(1)).toLocaleString() + ' u';
    $('vsm-fut-lane-sub').textContent = fut.targetStageName + ' (' + fut.fifoHours + 'h FIFO)';
    $('vsm-fut-units-freed').textContent = Number(fut.unitsFreed.toFixed(1)).toLocaleString() + ' units freed';
    $('vsm-fut-cash-freed').textContent = '$' + Math.round(fut.cashFreed).toLocaleString();
    $('vsm-fut-lt').textContent = Math.round(fut.futureLeadTimeSec).toLocaleString() + ' s';
    $('vsm-fut-lt-delta').textContent = 'Saved ' + Math.round(vsm.currentLeadTimeSec - fut.futureLeadTimeSec).toLocaleString() + ' s';
    $('vsm-fut-pce').textContent = fut.futurePcePct.toFixed(4) + '%';
    $('vsm-fut-pce-gain').textContent = '+' + (fut.futurePcePct - vsm.currentPcePct).toFixed(4) + ' pts';

    var stageLines = vsm.stages.map(function (s) {
      return '  ' + s.name + ': ' + s.wipUnits + ' / ' + vsm.dailyDemand + ' = ' + s.daysOfSupply.toFixed(2) + ' days (VA ' + s.vaCycleSec + ' s)';
    }).join('\n');

    $('vsm-math-panel').textContent =
      'Days of Supply per Stage (WIP / Daily Demand):\n' + stageLines + '\n' +
      'Total Inventory Days = ' + vsm.totalInventoryDays.toFixed(2) + ' d | Total VA = ' + vsm.totalVaSec + ' s\n' +
      'Current Lead Time = (' + vsm.totalInventoryDays.toFixed(2) + ' × ' + vsm.availableSecPerDay + ') + ' + vsm.totalVaSec + ' = ' + vsm.currentLeadTimeSec.toLocaleString() + ' s\n' +
      'Current PCE = (' + vsm.totalVaSec + ' / ' + vsm.currentLeadTimeSec + ') × 100 = ' + vsm.currentPcePct.toFixed(4) + '%\n\n' +
      'Future-State FIFO Lane (' + fut.targetStageName + ', N = ' + fut.fifoHours + ' h):\n' +
      '  lane_units = (' + fut.fifoHours + ' / (' + vsm.availableSecPerDay + ' / 3600)) × ' + vsm.dailyDemand + ' = ' + fut.laneUnits.toFixed(1) + ' units\n' +
      '  units_freed = ' + fut.originalWipUnits + ' - ' + fut.laneUnits.toFixed(1) + ' = ' + fut.unitsFreed.toFixed(1) + ' units\n' +
      '  cash_freed = ' + fut.unitsFreed.toFixed(1) + ' × $' + vsm.unitCost + ' = $' + Math.round(fut.cashFreed).toLocaleString() + '\n' +
      '  Future Lead Time = (' + fut.futureTotalInventoryDays.toFixed(2) + ' × ' + vsm.availableSecPerDay + ') + ' + vsm.totalVaSec + ' = ' + fut.futureLeadTimeSec.toLocaleString() + ' s\n' +
      '  Future PCE = (' + vsm.totalVaSec + ' / ' + fut.futureLeadTimeSec + ') × 100 = ' + fut.futurePcePct.toFixed(4) + '%';

    renderVsmSvg(vsm);
    if (state.activeTab === 'vsm') {
      var palette = ['#0f172a', '#e11d48', '#2563eb', '#d97706', '#059669', '#7c3aed', '#0891b2'];
      var datasets = vsm.stages.map(function (s, idx) {
        return {
          label: s.name,
          data: [s.daysOfSupply, fut.stages[idx].daysOfSupply],
          backgroundColor: palette[idx % palette.length]
        };
      });
      renderChart('vsm', 'chart-vsm', {
        type: 'bar',
        data: {
          labels: ['Current State (' + vsm.totalInventoryDays.toFixed(1) + ' d)', 'Future State (' + fut.futureTotalInventoryDays.toFixed(1) + ' d)'],
          datasets: datasets
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            x: { stacked: true },
            y: { stacked: true, title: { display: true, text: 'Inventory Days of Supply' } }
          }
        }
      });
    }
  }

  function renderRisk() {
    var fmeaRes = Calc.computeFMEA(state.fmea);
    $('fmea-tbody').innerHTML = fmeaRes.rows.map(function (r, idx) {
      var pCls = r.priority === 'HIGH' ? 'badge-critical' : (r.priority === 'MEDIUM' ? 'badge-high-amber' : 'badge-ok');
      return '<tr' + (r.priority === 'HIGH' ? ' class="row-bottleneck"' : '') + '>' +
        '<td><input type="text" class="input-sm w-24 fmea-st" data-idx="' + idx + '" value="' + escapeHtml(r.station) + '" /></td>' +
        '<td><input type="text" class="input-sm w-32 fmea-mode" data-idx="' + idx + '" value="' + escapeHtml(r.mode) + '" /></td>' +
        '<td><input type="number" min="1" max="10" class="input-sm w-14 fmea-s" data-idx="' + idx + '" value="' + r.severity + '" /></td>' +
        '<td><input type="number" min="1" max="10" class="input-sm w-14 fmea-o" data-idx="' + idx + '" value="' + r.occurrence + '" /></td>' +
        '<td><input type="number" min="1" max="10" class="input-sm w-14 fmea-d" data-idx="' + idx + '" value="' + r.detection + '" /></td>' +
        '<td class="font-mono font-bold">' + r.rpn + '</td>' +
        '<td><span class="badge ' + pCls + '">' + r.priority + '</span></td>' +
        '<td><button type="button" class="rpw-del-btn fmea-del" data-idx="' + idx + '">×</button></td></tr>';
    }).join('');

    setInputVal('spc-lsl', state.spc.lsl);
    setInputVal('spc-usl', state.spc.usl);
    setInputVal('spc-values', state.spc.valuesText);
    var spcRes = Calc.computeSPC({ lsl: state.spc.lsl, usl: state.spc.usl, values: state.spc.valuesText });

    $('risk-val-rpn').textContent = fmeaRes.maxRpn;
    $('risk-val-high').textContent = fmeaRes.highCount + ' HIGH priority';

    if (spcRes.valid) {
      $('spc-val-cp').textContent = spcRes.cp.toFixed(2);
      $('spc-val-cpk').textContent = spcRes.cpk.toFixed(2);
      $('spc-val-verdict').textContent = spcRes.verdict + ' · ' + Math.round(spcRes.ppmDefects).toLocaleString() + ' PPM';
      $('spc-val-ooc').textContent = spcRes.outOfControl.length + ' pts';
      $('risk-math-panel').textContent =
        'Top FMEA Mode: ' + (fmeaRes.ranked[0] ? (fmeaRes.ranked[0].mode + ' (RPN = ' + fmeaRes.ranked[0].severity + '×' + fmeaRes.ranked[0].occurrence + '×' + fmeaRes.ranked[0].detection + ' = ' + fmeaRes.ranked[0].rpn + ', ' + fmeaRes.ranked[0].priority + ')') : 'None') + '\n' +
        'SPC Mean = ' + spcRes.mean.toFixed(4) + ' | MRbar = ' + spcRes.mrBar.toFixed(4) + ' | sigma_within = MRbar / 1.128 = ' + spcRes.sigmaWithin.toFixed(4) + '\n' +
        'UCL = ' + spcRes.ucl.toFixed(4) + ' | LCL = ' + spcRes.lcl.toFixed(4) + ' | Cp = ' + spcRes.cp.toFixed(3) + ' | Cpk = ' + spcRes.cpk.toFixed(3) + ' (' + spcRes.verdict + ')';

      if (state.activeTab === 'risk') {
        var labels = spcRes.values.map(function (_, i) { return '#' + (i + 1); });
        renderChart('spc', 'chart-spc', {
          type: 'line',
          data: {
            labels: labels,
            datasets: [
              { label: 'Measurement', data: spcRes.values, borderColor: '#2563eb', backgroundColor: '#2563eb', tension: 0.15, pointRadius: 4 },
              { label: 'UCL (' + spcRes.ucl.toFixed(3) + ')', data: labels.map(function () { return spcRes.ucl; }), borderColor: '#e11d48', borderDash: [6, 4], pointRadius: 0 },
              { label: 'CL (' + spcRes.mean.toFixed(3) + ')', data: labels.map(function () { return spcRes.mean; }), borderColor: '#10b981', borderDash: [3, 3], pointRadius: 0 },
              { label: 'LCL (' + spcRes.lcl.toFixed(3) + ')', data: labels.map(function () { return spcRes.lcl; }), borderColor: '#e11d48', borderDash: [6, 4], pointRadius: 0 }
            ]
          },
          options: { responsive: true, maintainAspectRatio: false, animation: { duration: 420 } }
        });
      }
    }
  }

  function renderForecast() {
    setInputVal('fc-demands', state.forecast.demandsText);
    setInputVal('fc-alpha', state.forecast.alpha);
    setInputVal('fc-beta', state.forecast.beta);
    setInputVal('fc-horizon', state.forecast.horizon);

    setInputVal('ss-avg-d', state.safetyStock.avgDemand);
    setInputVal('ss-std-d', state.safetyStock.stdDemand);
    setInputVal('ss-avg-l', state.safetyStock.avgLeadTime);
    setInputVal('ss-std-l', state.safetyStock.stdLeadTime);
    setInputVal('ss-service', String(state.safetyStock.serviceLevelPct));

    var fc = Calc.computeForecast({
      demands: state.forecast.demandsText,
      alpha: state.forecast.alpha,
      beta: state.forecast.beta,
      horizon: state.forecast.horizon
    });
    var ss = Calc.computeSafetyStock(state.safetyStock);

    if (fc.valid) {
      $('fc-val-next').textContent = fc.future[0].toFixed(1) + ' u';
      $('fc-val-trend').textContent = 'Trend: ' + (fc.trend >= 0 ? '+' : '') + fc.trend.toFixed(1) + '/per';
      $('fc-val-mape').textContent = fc.mapePct.toFixed(2) + '%';
      $('fc-val-ts').textContent = 'TS: ' + fc.trackingSignal.toFixed(2) + (fc.biasAlert ? ' (BIAS!)' : ' (OK)');
    }
    if (ss.valid) {
      $('ss-val-ss').textContent = ss.safetyStock.toLocaleString() + ' u';
      $('ss-val-z').textContent = ss.serviceLevelPct + '% CSL (z=' + ss.z.toFixed(2) + ')';
      $('ss-val-rop').textContent = ss.rop.toLocaleString() + ' u';
      $('ss-val-cycle').textContent = 'Cycle ' + ss.cycleDemand.toLocaleString() + ' + SS ' + ss.safetyStock;
    }

    $('fc-math-panel').textContent =
      (fc.valid ? ('Holt Forecast (α=' + fc.alpha + ', β=' + fc.beta + '): Level=' + fc.level.toFixed(2) + ', Trend=' + fc.trend.toFixed(2) + '\nFuture [' + fc.future.map(function (v) { return v.toFixed(1); }).join(', ') + '] | MAD=' + fc.mad.toFixed(2) + ', MAPE=' + fc.mapePct.toFixed(2) + '%, Tracking Signal=' + fc.trackingSignal.toFixed(2) + '\n\n') : '') +
      'Safety Stock: σ_DLT = sqrt(' + ss.avgLeadTime + '×' + ss.stdDemand + '² + ' + ss.avgDemand + '²×' + ss.stdLeadTime + '²) = ' + ss.combinedStd.toFixed(2) + '\n' +
      'SS = ceil(' + ss.z + ' × ' + ss.combinedStd.toFixed(2) + ') = ' + ss.safetyStock + ' u | ROP = ' + ss.cycleDemand + ' + ' + ss.safetyStock + ' = ' + ss.rop + ' u';

    if (state.activeTab === 'forecast' && fc.valid) {
      var n = fc.demands.length;
      var labels = fc.demands.map(function (_, i) { return 'P' + (i + 1); }).concat(fc.future.map(function (_, j) { return 'F+' + (j + 1); }));
      var actualSeries = fc.demands.concat(fc.future.map(function () { return null; }));
      var forecastSeries = fc.fitted.concat(fc.future);
      renderChart('forecast', 'chart-forecast', {
        type: 'line',
        data: {
          labels: labels,
          datasets: [
            { label: 'Actual Demand', data: actualSeries, borderColor: '#2563eb', backgroundColor: '#2563eb', tension: 0.2, pointRadius: 4 },
            { label: 'Holt Forecast', data: forecastSeries, borderColor: '#10b981', backgroundColor: '#10b981', borderDash: [5, 4], tension: 0.2, pointRadius: 3 }
          ]
        },
        options: { responsive: true, maintainAspectRatio: false, animation: { duration: 420 } }
      });
    }
  }

  function renderDamage() {
    setInputVal('dmg-margin', state.damage.marginPerUnit);
    setInputVal('dmg-scrap', state.damage.scrapCostPerUnit);
    setInputVal('dmg-overhead', state.damage.overheadPerHour);
    setInputVal('dmg-shifts', state.damage.shiftsPerYear);

    var dmg = Calc.computeDamageControl({
      oeeInput: state.oee,
      bnAvailableSec: state.bnAvailableSec,
      shiftDemand: state.shiftDemand,
      bnStations: state.bnStations,
      marginPerUnit: state.damage.marginPerUnit,
      scrapCostPerUnit: state.damage.scrapCostPerUnit,
      overheadPerHour: state.damage.overheadPerHour,
      shiftsPerYear: state.damage.shiftsPerYear
    });

    $('dmg-base-shift').textContent = '$' + Math.round(dmg.base.totalShiftLoss).toLocaleString();
    $('dmg-base-yr').textContent = '$' + Math.round(dmg.base.annualizedExposure).toLocaleString() + '/yr';
    $('dmg-stress-shift').textContent = '$' + Math.round(dmg.stress.totalShiftLoss).toLocaleString();
    $('dmg-stress-yr').textContent = '$' + Math.round(dmg.stress.annualizedExposure).toLocaleString() + '/yr';
    $('dmg-worst-shift').textContent = '$' + Math.round(dmg.worst.totalShiftLoss).toLocaleString();
    $('dmg-worst-yr').textContent = '$' + Math.round(dmg.worst.annualizedExposure).toLocaleString() + '/yr';

    $('dmg-matrix-tbody').innerHTML = dmg.scenarios.map(function (sc) {
      return '<tr><td>' + escapeHtml(sc.label) + '</td><td>' + sc.demand + '</td><td>' + sc.bottleneckUtilPct.toFixed(1) + '%</td><td>' + sc.capacityGap + '</td><td>' + sc.oeePct.toFixed(1) + '%</td><td>$' + Math.round(sc.totalShiftLoss).toLocaleString() + '</td><td>$' + Math.round(sc.annualizedExposure).toLocaleString() + '</td></tr>';
    }).join('');

    $('dmg-math-panel').textContent =
      'Base Case Shift Financial Bleed:\n' +
      '  Downtime Overhead Burn = (' + (state.oee.breakdownMin + state.oee.changeoverMin) + 'm / 60) × $' + state.damage.overheadPerHour + '/hr = $' + dmg.base.downtimeBurn.toFixed(2) + '\n' +
      '  Lost Contribution Margin = (' + (state.oee.breakdownMin + state.oee.changeoverMin) + 'm / ' + state.oee.idealCycleMin + 'm) × $' + state.damage.marginPerUnit + ' = $' + dmg.base.lostMarginFromDowntime.toFixed(2) + '\n' +
      '  COPQ Scrap Loss = ' + state.oee.defects + ' defects × ($' + state.damage.scrapCostPerUnit + ' + $' + state.damage.marginPerUnit + ') = $' + dmg.base.copqScrap.toFixed(2) + '\n' +
      '  Total Shift Loss = $' + dmg.base.totalShiftLoss.toFixed(2) + ' × ' + state.damage.shiftsPerYear + ' shifts = $' + Math.round(dmg.base.annualizedExposure).toLocaleString() + '/yr';

    if (state.activeTab === 'damage') {
      renderChart('damage', 'chart-damage', {
        type: 'bar',
        data: {
          labels: ['Base Case', 'Stress Case', 'Worst Case'],
          datasets: [
            { label: 'Downtime Burn ($)', data: dmg.scenarios.map(function (s) { return Math.round(s.downtimeBurn); }), backgroundColor: '#f59e0b' },
            { label: 'Lost Margin ($)', data: dmg.scenarios.map(function (s) { return Math.round(s.lostMarginFromDowntime); }), backgroundColor: '#e11d48' },
            { label: 'COPQ Scrap ($)', data: dmg.scenarios.map(function (s) { return Math.round(s.copqScrap); }), backgroundColor: '#9333ea' }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 420 },
          scales: { x: { stacked: true }, y: { stacked: true, title: { display: true, text: 'Shift Loss ($)' } } }
        }
      });
    }
  }

  function renderWorkstudy() {
    var ws = state.workstudy;
    setInputVal('sam-tmu', ws.totalTmu);
    setInputVal('sam-pfd', ws.pfdPct);
    setInputVal('sam-hrs', ws.shiftHours);
    setInputVal('sam-eff', ws.lineEffPct);
    var sam = Calc.computeSAM(ws);
    $('sam-output').textContent = 'Basic = ' + sam.basicMin.toFixed(3) + ' min (' + sam.basicSec.toFixed(1) + ' s) | SAM = ' + sam.sam.toFixed(3) + ' min | 100% Hourly = ' + sam.hourlyTarget100.toFixed(1) + ' u/h | Shift Target @ ' + ws.lineEffPct + '% = ' + Math.round(sam.shiftTargetAtEff) + ' units';

    setInputVal('niosh-load', ws.loadKg);
    setInputVal('niosh-h', ws.H);
    setInputVal('niosh-v', ws.V);
    setInputVal('niosh-d', ws.D);
    setInputVal('niosh-a', ws.A);
    setInputVal('niosh-fm', ws.FM);
    var ni = Calc.computeNIOSH(ws);
    $('niosh-output').textContent = 'RWL = ' + ni.RWL.toFixed(2) + ' kg | Lifting Index (LI) = ' + ni.LI.toFixed(2) + ' [' + ni.risk + '] | Lowest Multiplier: ' + ni.lowestMultiplier.name + ' (' + ni.lowestMultiplier.val.toFixed(3) + ')';

    var sc = Calc.computeScheduling([
      { id: 'J1', proc: 4, due: 10 }, { id: 'J2', proc: 2, due: 6 }, { id: 'J3', proc: 6, due: 12 },
      { id: 'J4', proc: 3, due: 9 }, { id: 'J5', proc: 5, due: 18 }, { id: 'J6', proc: 7, due: 15 }
    ]);
    var jr = Calc.computeJohnsonsRule([
      { id: 'J1', m1: 3, m2: 6 }, { id: 'J2', m1: 5, m2: 2 }, { id: 'J3', m1: 1, m2: 4 },
      { id: 'J4', m1: 6, m2: 7 }, { id: 'J5', m1: 4, m2: 3 }, { id: 'J6', m1: 2, m2: 5 }
    ]);
    $('sched-output').innerHTML =
      '<div class="subbox-slate"><strong>Single-Machine Dispatch (6 Jobs):</strong><br/>SPT (' + sc.spt.sequence.join('→') + '): Flow=' + sc.spt.meanFlowTime.toFixed(1) + ', Avg Tardy=' + sc.spt.avgTardiness.toFixed(1) + '<br/>EDD (' + sc.edd.sequence.join('→') + '): Flow=' + sc.edd.meanFlowTime.toFixed(1) + ', Avg Tardy=' + sc.edd.avgTardiness.toFixed(1) + '</div>' +
      '<div class="subbox-emerald"><strong>Johnson&#39;s Rule (2-Machine Flow Shop):</strong><br/>Optimal Seq: ' + jr.sequence.join(' → ') + '<br/>Makespan = ' + jr.makespan + ' min | Machine 2 Idle = ' + jr.m2IdleTime + ' min</div>';
  }

  function renderQualityAdv() {
    var qa = state.qualityAdv;
    setInputVal('aql-lot', qa.lotSize);
    setInputVal('aql-maj', qa.aqlMajor);
    setInputVal('aql-min', qa.aqlMinor);
    var aql = Calc.computeAQLPlan(qa);
    $('aql-output').textContent = 'Code Letter ' + aql.codeLetter + ' | Sample Size n = ' + aql.sampleSize + ' | Major (AQL ' + aql.major.aql + '%): Ac ' + aql.major.ac + ' / Re ' + aql.major.re + ' | Minor (AQL ' + aql.minor.aql + '%): Ac ' + aql.minor.ac + ' / Re ' + aql.minor.re;

    setInputVal('grr-ev', qa.ev);
    setInputVal('grr-av', qa.av);
    setInputVal('grr-pv', qa.pv);
    var grr = Calc.computeGageRR(qa);
    $('grr-output').textContent = '%GRR = ' + grr.pctGrr.toFixed(2) + '% [' + grr.verdict + '] | ndc = ' + grr.ndc + ' | Dominant Source: ' + grr.dominant;

    setInputVal('rca-d2', qa.d2);
    setInputVal('rca-d3', qa.d3);
    setInputVal('rca-d5', qa.d5);
  }

  function renderFinanceSc() {
    var f = state.financeSc;
    setInputVal('dcf-capex', f.capex);
    setInputVal('dcf-cf', f.annualCashFlow);
    setInputVal('dcf-yrs', f.years);
    setInputVal('dcf-rate', f.discountRatePct);
    var dcf = Calc.computeCapexDCF(f);
    $('dcf-output').textContent = 'NPV = ' + Math.round(dcf.npv).toLocaleString() + ' (' + (dcf.approved ? 'APPROVE' : 'REJECT') + ') | IRR = ' + (dcf.irrPct !== null ? dcf.irrPct.toFixed(2) + '%' : 'N/A') + ' | Simple Payback = ' + dcf.simplePaybackYears.toFixed(2) + ' yrs';

    setInputVal('cv-buy', f.buyPrice);
    setInputVal('cv-fix', f.inHouseFixed);
    setInputVal('cv-var', f.inHouseVar);
    var cv = Calc.computeCostVarianceAndMakeBuy({ units: 1000, stdQtyPerUnit: 2.5, stdPrice: 220, actualQty: 2680, actualPrice: 212, buyPrice: f.buyPrice, inHouseFixed: f.inHouseFixed, inHouseVar: f.inHouseVar });
    $('cv-output').textContent = 'Make-or-Buy Q* = ' + (Number.isFinite(cv.breakEvenQty) ? Math.round(cv.breakEvenQty).toLocaleString() + ' units' : 'Buy Always') + ' | Sample Resin Variance: MPV = ' + cv.mpv.toLocaleString() + ' (' + cv.mpvLabel + '), MUV = +' + cv.muv.toLocaleString() + ' (' + cv.muvLabel + ')';

    setInputVal('bw-dstd', f.demandStd);
    setInputVal('bw-ostd', f.orderStd);
    setInputVal('bw-w1', f.warehousesBefore);
    setInputVal('bw-w2', f.warehousesAfter);
    var bw = Calc.computeBullwhipAndPooling(f);
    $('bw-output').textContent = 'Bullwhip Variance Ratio = ' + bw.bullwhipRatio.toFixed(2) + 'x | Consolidating ' + f.warehousesBefore + ' → ' + f.warehousesAfter + ' WH cuts safety stock by ' + bw.reductionPct.toFixed(1) + '% (' + Math.round(bw.unitsSaved).toLocaleString() + ' units freed)';

    var abc = Calc.computeABCXYZ([
      { sku: 'BRK-101', annualQty: 12000, unitCost: 85, meanDemand: 1000, stdDemand: 120 },
      { sku: 'SPN-204', annualQty: 3000, unitCost: 220, meanDemand: 250, stdDemand: 150 },
      { sku: 'WLD-309', annualQty: 8000, unitCost: 30, meanDemand: 660, stdDemand: 210 },
      { sku: 'FLT-412', annualQty: 5000, unitCost: 12, meanDemand: 410, stdDemand: 60 },
      { sku: 'LBL-550', annualQty: 20000, unitCost: 1.5, meanDemand: 1650, stdDemand: 950 }
    ]);
    $('abcxyz-output').innerHTML = '<table class="data-table"><thead><tr><th>SKU</th><th>Annual Value</th><th>CV</th><th>Cell</th><th>Policy</th></tr></thead><tbody class="font-mono">' +
      abc.items.map(function (it) {
        var pol = it.cell === 'AX' ? 'JIT / Kanban' : (it.cell === 'AZ' ? 'Make-to-Order' : (it.cell === 'CZ' ? 'Order-on-Demand' : 'ROP / Min-Max'));
        return '<tr><td>' + it.sku + '</td><td>$' + Math.round(it.auv).toLocaleString() + '</td><td>' + it.cv.toFixed(2) + '</td><td><strong>' + it.cell + '</strong></td><td>' + pol + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  function renderML() {
    if (!window.LineDiagML) return;
    var oeeRes = Calc.computeOEE(state.oee);
    var bnRes = Calc.computeBottleneck({ availableTimeSec: state.bnAvailableSec, demand: state.shiftDemand, stations: state.bnStations });
    var vsmRes = Calc.computeVSM(state.vsm);
    var spcRes = Calc.computeSPC({ lsl: state.spc.lsl, usl: state.spc.usl, values: state.spc.valuesText });
    var fmeaRes = Calc.computeFMEA(state.fmea);
    var fcRes = Calc.computeForecast({ demands: state.forecast.demandsText, alpha: state.forecast.alpha, beta: state.forecast.beta, horizon: state.forecast.horizon });
    var dmgRes = Calc.computeDamageControl({
      oeeInput: state.oee, bnAvailableSec: state.bnAvailableSec, shiftDemand: state.shiftDemand, bnStations: state.bnStations,
      marginPerUnit: state.damage.marginPerUnit, scrapCostPerUnit: state.damage.scrapCostPerUnit,
      overheadPerHour: state.damage.overheadPerHour, shiftsPerYear: state.damage.shiftsPerYear
    });

    var ml = window.LineDiagML.runMLDiagnostics({
      csvStations: state.csvStations,
      oeeRes: oeeRes, bnRes: bnRes, vsmRes: vsmRes, spcRes: spcRes, fmeaRes: fmeaRes, dmgRes: dmgRes, fcRes: fcRes
    });

    // Update Hero ML Pill
    if ($('hero-ml-pill') && ml.primaryPattern) {
      $('hero-ml-pill').textContent = 'ML: ' + ml.primaryPattern.confidencePct + '% Match · ' + ml.anomalyCount + ' Anomalies';
    }

    if (ml.primaryPattern) {
      $('ml-pattern-conf').textContent = ml.primaryPattern.confidencePct + '% match';
      $('ml-pattern-name').textContent = ml.primaryPattern.name;
      $('ml-recovery-est').textContent = 'Est. Annual Recovery Potential (45% loss capture): $' + ml.estAnnualRecovery.toLocaleString() + '/yr';
      $('ml-playbook-list').innerHTML = ml.primaryPattern.playbook.map(function (step) {
        return '<li>' + escapeHtml(step) + '</li>';
      }).join('');
      $('ml-jump-btn').dataset.targetTab = ml.primaryPattern.targetTab;
    }

    $('ml-anomaly-badge').textContent = ml.spcAlerts.length + ' SPC alerts';
    $('ml-spc-alerts').innerHTML = ml.spcAlerts.length
      ? ml.spcAlerts.map(function (a) {
          return '<div class="' + (a.severity === 'CRITICAL' ? 'subbox-rose' : 'subbox-slate') + '"><strong>' + escapeHtml(a.rule) + ':</strong> ' + escapeHtml(a.detail) + '</div>';
        }).join('')
      : '<div class="subbox-emerald">No Nelson Run-Rule or Cpk capability anomalies detected.</div>';

    if (ml.demandRegression && ml.demandRegression.valid) {
      var reg = ml.demandRegression;
      $('ml-ols-summary').textContent =
        'Slope = ' + (reg.slope >= 0 ? '+' : '') + reg.slope.toFixed(2) + ' units/period | R² = ' + (reg.r2 * 100).toFixed(1) + '% | Next OLS Pred = ' + reg.nextPrediction.toFixed(1) + ' u\n' +
        'Verdict: ' + reg.trendVerdict;
    }

    $('ml-risk-tbody').innerHTML = ml.stationRisks.map(function (r) {
      var tCls = r.tier === 'CRITICAL' ? 'badge-critical' : (r.tier === 'ELEVATED' ? 'badge-high-amber' : 'badge-ok');
      var drv = r.drivers.slice(0, 2).map(function (d) { return d.name + ' (' + d.pct + '%)'; }).join(' + ');
      return '<tr' + (r.tier === 'CRITICAL' ? ' class="row-bottleneck"' : '') + '>' +
        '<td>' + escapeHtml(r.station) + '</td>' +
        '<td><strong>' + r.riskScore + '/100</strong></td>' +
        '<td><span class="badge ' + tCls + '">' + r.tier + '</span></td>' +
        '<td>' + (r.isAnomaly ? '<span class="badge badge-bn">OUTLIER</span>' : 'Normal') + '</td>' +
        '<td class="font-sans text-xs">' + escapeHtml(drv) + '</td></tr>';
    }).join('');

    if (state.activeTab === 'ml') {
      renderChart('mlRisk', 'chart-ml-risk', {
        type: 'bar',
        data: {
          labels: ml.stationRisks.map(function (r) { return r.station; }),
          datasets: [{
            label: 'Composite Risk Score (0-100)',
            data: ml.stationRisks.map(function (r) { return r.riskScore; }),
            backgroundColor: ml.stationRisks.map(function (r) { return r.tier === 'CRITICAL' ? '#e11d48' : (r.tier === 'ELEVATED' ? '#f59e0b' : '#10b981'); }),
            borderRadius: 6
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          scales: { x: { beginAtZero: true, max: 100, title: { display: true, text: 'Logistic Risk Score (0-100)' } } },
          plugins: { legend: { display: false } }
        }
      });
    }
  }

  function renderValidation() {
    var checks = [];
    // OEE
    var oee = Calc.computeOEE({ shiftMin: 480, plannedStopMin: 30, breakdownMin: 45, changeoverMin: 25, idealCycleMin: 1.2, totalUnits: 260, defects: 14 });
    checks.push({
      name: 'OEE Benchmark (Skill 24)',
      pass: Math.abs(oee.OEE * 100 - 65.6) < 0.1,
      detail: 'A=' + (oee.A * 100).toFixed(1) + '%, P=' + (oee.P * 100).toFixed(1) + '%, Q=' + (oee.Q * 100).toFixed(1) + '%, OEE=' + (oee.OEE * 100).toFixed(1) + '%'
    });
    // Bottleneck
    var bn = Calc.computeBottleneck({
      availableTimeSec: 27000, demand: 600,
      stations: [{ name: 'S1', cycleSec: 38 }, { name: 'S2', cycleSec: 42 }, { name: 'S3', cycleSec: 52 }, { name: 'S4', cycleSec: 40 }, { name: 'S5', cycleSec: 36 }]
    });
    checks.push({
      name: 'Bottleneck Benchmark (27,000 s / 600 demand)',
      pass: bn.taktSec === 45 && bn.shiftCapacity === 519 && bn.capacityGap === 81,
      detail: 'Takt=' + bn.taktSec + 's, Cap=' + bn.shiftCapacity + ', Gap=' + bn.capacityGap
    });
    // RPW
    var rpw = Calc.computeRPW([
      { id: 'A', time: 10, preds: [] }, { id: 'B', time: 20, preds: ['A'] }, { id: 'C', time: 15, preds: ['A'] },
      { id: 'D', time: 25, preds: ['B', 'C'] }, { id: 'E', time: 10, preds: ['D'] }, { id: 'F', time: 5, preds: ['E'] }
    ], 40);
    checks.push({
      name: 'RPW Benchmark (A-F, Takt 40 s)',
      pass: rpw.nActual === 3 && Math.abs(rpw.efficiency * 100 - 70.83) < 0.1,
      detail: 'Stations=' + rpw.nActual + ', Eff=' + (rpw.efficiency * 100).toFixed(1) + '%, SI=' + rpw.smoothnessIndex.toFixed(2)
    });
    // TOC
    var toc = Calc.computeTOC({
      bottleneckCapMin: 2400, operatingExpense: 0,
      products: [
        { name: 'A', price: 100, materialCost: 40, bnMin: 17, demandCap: 80 },
        { name: 'B', price: 75, materialCost: 30, bnMin: 5, demandCap: 150 },
        { name: 'C', price: 60, materialCost: 20, bnMin: 8, demandCap: 100 }
      ]
    });
    checks.push({
      name: 'TOC Product Mix Benchmark',
      pass: Math.abs(toc.optimal.totalT - 13750) < 1e-6 && Math.abs(toc.marginTrap.totalT - 13000) < 1e-6,
      detail: 'TOC=$' + toc.optimal.totalT + ' vs Margin=$' + toc.marginTrap.totalT
    });
    // VSM (Step 8)
    var vsm = Calc.computeVSM({
      dailyDemand: 400, availableSecPerDay: 28800, unitCost: 350,
      stages: [
        { name: 'Cutting', vaCycleSec: 20, wipUnits: 800 },
        { name: 'Welding', vaCycleSec: 40, wipUnits: 2000 },
        { name: 'Machining', vaCycleSec: 35, wipUnits: 400 },
        { name: 'Painting', vaCycleSec: 30, wipUnits: 400 },
        { name: 'Assembly', vaCycleSec: 45, wipUnits: 400 }
      ],
      fifoStageIndex: 1, fifoHours: 4
    });
    checks.push({
      name: 'Value Stream Math (VSM) Benchmark (Step 8)',
      pass: vsm.valid && Math.abs(vsm.totalInventoryDays - 10) < 1e-6 && Math.abs(vsm.currentLeadTimeSec - 288170) < 1e-6 &&
        Math.abs(vsm.currentPcePct - 0.0590) < 0.0002 && Math.abs(vsm.futureState.laneUnits - 200) < 1e-6 &&
        Math.abs(vsm.futureState.unitsFreed - 1800) < 1e-6 && Math.abs(vsm.futureState.cashFreed - 630000) < 1e-6 &&
        Math.abs(vsm.futureState.futureLeadTimeSec - 158570) < 1e-6 && Math.abs(vsm.futureState.futurePcePct - 0.1072) < 0.0002,
      detail: 'Current LT=' + vsm.currentLeadTimeSec + 's (PCE ' + vsm.currentPcePct.toFixed(4) + '%) -> Future LT=' + vsm.futureState.futureLeadTimeSec + 's (PCE ' + vsm.futureState.futurePcePct.toFixed(4) + '%), Cash Freed=$' + vsm.futureState.cashFreed.toLocaleString()
    });

    // Enterprise & 30-Skill Toolkit Checks
    var fmea = Calc.computeFMEA([{ station: 'S2', mode: 'Spindle', severity: 9, occurrence: 6, detection: 5 }]);
    checks.push({ name: 'FMEA Risk Matrix (Skill 27)', pass: fmea.ranked[0].rpn === 270 && fmea.ranked[0].priority === 'HIGH', detail: 'RPN=' + fmea.ranked[0].rpn + ' (' + fmea.ranked[0].priority + ')' });

    var spc = Calc.computeSPC({ lsl: 9.9, usl: 10.1, values: [10.00, 10.02, 9.99, 10.01, 10.00, 10.03, 9.98, 10.01, 10.02, 9.99] });
    checks.push({ name: 'SPC Capability Cp/Cpk (Skills 09–10)', pass: spc.valid && Math.abs(spc.cpk - 1.40) < 0.03 && spc.verdict === 'Capable', detail: 'Cp=' + spc.cp.toFixed(2) + ', Cpk=' + spc.cpk.toFixed(2) + ' (' + spc.verdict + ')' });

    var ss = Calc.computeSafetyStock({ avgDemand: 400, stdDemand: 30, avgLeadTime: 4, stdLeadTime: 0.5, serviceLevelPct: 95 });
    checks.push({ name: 'Statistical Safety Stock & ROP (Skill 01)', pass: ss.safetyStock === 344 && ss.rop === 1944, detail: 'SS=' + ss.safetyStock + ' u, ROP=' + ss.rop + ' u' });

    var sam = Calc.computeSAM({ totalTmu: 1200, pfdPct: 15, shiftHours: 8, lineEffPct: 85 });
    checks.push({ name: 'PMTS / GSD / SAM (Skill 05)', pass: Math.abs(sam.sam - 0.828) < 1e-6, detail: 'SAM=' + sam.sam.toFixed(3) + ' min, Shift=' + Math.round(sam.shiftTargetAtEff) + ' u' });

    var jr = Calc.computeJohnsonsRule([{ id: 'J1', m1: 3, m2: 6 }, { id: 'J2', m1: 5, m2: 2 }, { id: 'J3', m1: 1, m2: 4 }, { id: 'J4', m1: 6, m2: 7 }]);
    checks.push({ name: "Johnson's Rule Scheduling (Skill 25)", pass: jr.makespan === 20, detail: 'Seq=' + jr.sequence.join('→') + ', Makespan=' + jr.makespan });

    var aql = Calc.computeAQLPlan({ lotSize: 4500, aqlMajor: 1.5, aqlMinor: 4.0 });
    checks.push({ name: 'ISO 2859-1 AQL Lookup (Skill 26)', pass: aql.codeLetter === 'L' && aql.sampleSize === 200 && aql.major.ac === 7, detail: 'Code ' + aql.codeLetter + ', n=' + aql.sampleSize + ', Ac/Re=' + aql.major.ac + '/' + aql.major.re });

    var dcf = Calc.computeCapexDCF({ capex: 3000000, annualCashFlow: 900000, years: 5, discountRatePct: 12 });
    checks.push({ name: 'CapEx 5-Year DCF NPV/IRR (Skill 18)', pass: dcf.approved && Math.abs(dcf.irrPct - 15.24) < 0.1, detail: 'NPV=' + Math.round(dcf.npv).toLocaleString() + ', IRR=' + dcf.irrPct.toFixed(2) + '%' });

    var cv = Calc.computeCostVarianceAndMakeBuy({ units: 1000, stdQtyPerUnit: 2.5, stdPrice: 220, actualQty: 2680, actualPrice: 212, buyPrice: 450, inHouseFixed: 1200000, inHouseVar: 290 });
    checks.push({ name: 'Standard Costing & Make-or-Buy (Skill 29)', pass: cv.mpv === -21440 && cv.muv === 39600 && cv.breakEvenQty === 7500, detail: 'MPV=' + cv.mpv + ', MUV=+' + cv.muv + ', Q*=' + cv.breakEvenQty });

    var ni = Calc.computeNIOSH({ loadKg: 18, V: 75, H: 40, D: 25, A: 45, FM: 0.75, CM: 1.0 });
    checks.push({ name: 'NIOSH Ergonomics RWL & LI (Skill 30)', pass: Math.abs(ni.LI - 1.95) < 0.02 && ni.risk === 'Elevated Risk', detail: 'RWL=' + ni.RWL.toFixed(2) + ' kg, LI=' + ni.LI.toFixed(2) + ' (' + ni.risk + ')' });

    var passed = checks.filter(function (c) { return c.pass; }).length;
    var badge = $('nav-val-badge');
    if (badge) {
      badge.textContent = passed + '/' + checks.length;
      badge.className = 'nav-val-badge ' + (passed === checks.length ? 'pass' : 'fail');
    }
    $('validation-results').innerHTML = checks.map(function (c) {
      return '<div class="test-case" data-status="' + (c.pass ? 'pass' : 'fail') + '">' +
        '<div class="flex items-center gap-2"><span class="' + (c.pass ? 'badge-pass' : 'badge-fail') + '">' + (c.pass ? 'PASS' : 'FAIL') + '</span>' +
        '<strong class="text-sm">' + escapeHtml(c.name) + '</strong></div>' +
        '<div class="test-trace">' + escapeHtml(c.detail) + '</div></div>';
    }).join('');
  }

  function renderDataTab() {
    var ds = window.LineDiagDatasets && window.LineDiagDatasets[state.activeScenario];
    if ($('data-dataset-heading')) {
      $('data-dataset-heading').textContent = (ds ? ds.label : 'Active Station Dataset') + ' (' + state.csvStations.length + ' Stations)';
    }
    if ($('global-preset-select') && state.activeScenario) {
      $('global-preset-select').value = state.activeScenario;
    }
    if ($('bn-preset-select') && state.activeScenario) {
      $('bn-preset-select').value = state.activeScenario;
    }
    setInputVal('csv-paste-area', state.csvText);
    $('data-preview-tbody').innerHTML = state.csvStations.map(function (s) {
      return '<tr><td>' + escapeHtml(s.name) + '</td><td>' + s.cycleMin + '</td><td>' + s.breakdownMin + '</td><td>' + s.changeoverMin + '</td><td>' + s.defects + '</td><td>' + escapeHtml(s.downtimeReason) + '</td></tr>';
    }).join('');
  }

  function safeRun(name, fn) {
    try { fn(); } catch (err) { console.error('Render error in ' + name + ':', err); }
  }

  function renderProblemsBoard() {
    var grid = $('problems-cards-grid');
    if (!grid || !window.LineDiagnosticProblems) return;
    var cases = window.LineDiagnosticProblems.cases || [];

    // Update active case banner inside Triage & Diagnosis
    var banner = $('active-problem-banner');
    if (banner) {
      if (state.activeProblemId && state.activeProblemTitle) {
        var activeCase = cases.find(function (item) { return item.id === state.activeProblemId; });
        banner.classList.remove('hidden');
        var modLinksHtml = (activeCase && activeCase.moduleLinks && activeCase.moduleLinks.length)
          ? '<div class="flex flex-wrap items-center gap-1 mt-2">' +
              '<span class="text-xs text-muted mr-1">Synced Modules:</span>' +
              activeCase.moduleLinks.map(function (ml) {
                return '<button type="button" class="btn btn-secondary btn-sm problem-banner-jump" data-jump-tab="' + escapeHtml(ml.tab) + '" style="padding:2px 8px;font-size:11px;">' + escapeHtml(ml.label) + '</button>';
              }).join('') +
            '</div>'
          : '';
        banner.innerHTML =
          '<div class="flex flex-wrap items-center justify-between gap-2">' +
            '<div><strong>Active Case in Diagnosis:</strong> ' + escapeHtml(state.activeProblemTitle) +
            (activeCase ? ' &mdash; <span class="text-muted">' + escapeHtml(activeCase.method) + '</span>' : '') + '</div>' +
            '<div class="flex items-center gap-2">' +
              (activeCase ? '<button type="button" class="btn btn-primary btn-sm" id="btn-banner-goto-mod">Open ' + escapeHtml(activeCase.targetLabel) + ' &rarr;</button>' : '') +
              '<button type="button" class="btn btn-secondary btn-sm" id="btn-banner-all-cases">All ' + cases.length + ' Problems</button>' +
            '</div>' +
          '</div>' + modLinksHtml;
        var gotoBtn = $('btn-banner-goto-mod');
        if (gotoBtn && activeCase) {
          gotoBtn.onclick = function () { switchTab(activeCase.targetTab); };
        }
        var allBtn = $('btn-banner-all-cases');
        if (allBtn) {
          allBtn.onclick = function () { switchTab('problems'); };
        }
        banner.querySelectorAll('.problem-banner-jump').forEach(function (jb) {
          jb.onclick = function () { switchTab(jb.dataset.jumpTab); };
        });
      } else {
        banner.classList.add('hidden');
      }
    }

    if (grid.dataset.rendered === '1') return;
    grid.dataset.rendered = '1';
    grid.innerHTML = cases.map(function (c) {
      var chips = (c.metrics || []).map(function (m) {
        return '<span class="problem-metric-chip">' + escapeHtml(m) + '</span>';
      }).join('');
      var wf = (c.workflowTabs || []).join(' &rarr; ');
      return (
        '<article class="problem-card">' +
          '<div class="problem-card-head">' +
            '<div class="flex items-start gap-2">' +
              '<span class="problem-num-badge">' + escapeHtml(c.num) + '</span>' +
              '<div>' +
                '<div class="flex flex-wrap items-center gap-2">' +
                  '<h3 class="problem-company">' + escapeHtml(c.company) + '</h3>' +
                  (c.featuredBadge ? '<span class="status-pill" style="font-size:11px;padding:2px 8px;">' + escapeHtml(c.featuredBadge) + '</span>' : '') +
                '</div>' +
                '<div class="problem-meta">' + escapeHtml(c.period) + '</div>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div>' +
            '<div class="problem-block-label">What Happened (Scenario)</div>' +
            '<p class="problem-scenario">' + escapeHtml(c.scenario) + '</p>' +
          '</div>' +
          '<div>' +
            '<div class="problem-block-label">Method &amp; Tool Workflow</div>' +
            '<span class="problem-method-pill">' + escapeHtml(c.method) + '</span>' +
            (wf ? '<div class="problem-meta mt-1">Workflow: ' + wf + '</div>' : '') +
          '</div>' +
          '<div>' +
            '<div class="problem-block-label">One-Line Change Brief</div>' +
            '<p class="problem-brief">' + escapeHtml(c.brief) + '</p>' +
          '</div>' +
          '<div class="problem-metrics-row">' + chips + '</div>' +
          '<div class="problem-card-foot">' +
            '<button type="button" class="btn btn-secondary btn-sm problem-diag-btn" data-problem-id="' + escapeHtml(c.id) + '">Load into Diagnosis</button>' +
            '<button type="button" class="btn btn-primary btn-sm problem-load-btn" data-problem-id="' + escapeHtml(c.id) + '">Open in ' + escapeHtml(c.targetLabel) + ' &rarr;</button>' +
          '</div>' +
        '</article>'
      );
    }).join('');

    grid.addEventListener('click', function (e) {
      var diagBtn = e.target.closest('.problem-diag-btn');
      var modBtn = e.target.closest('.problem-load-btn');
      var btn = diagBtn || modBtn;
      if (!btn) return;
      var pid = btn.dataset.problemId;
      var found = cases.find(function (item) { return item.id === pid; });
      if (!found) return;
      if (typeof found.applyState === 'function') found.applyState(state);
      persistState();
      if (diagBtn) {
        switchTab('triage');
        showToast('Loaded ' + found.num + ' ' + found.company + ' into Triage & Diagnosis.');
      } else {
        switchTab(found.targetTab);
        showToast('Loaded ' + found.num + ' ' + found.company + ' into ' + found.targetLabel + '.');
      }
    });
  }

  function renderAll() {
    var oeeRes = Calc.computeOEE(state.oee);
    var bnRes = Calc.computeBottleneck({ availableTimeSec: state.bnAvailableSec, demand: state.shiftDemand, stations: state.bnStations });
    var rpwRes = Calc.computeRPW(state.rpwTasks, state.rpwTaktSec);
    var tocRes = Calc.computeTOC(state.toc);

    safeRun('TopKpis', function () { renderTopKpis(oeeRes, bnRes, rpwRes, tocRes); });
    safeRun('Problems', function () { renderProblemsBoard(); });
    safeRun('Triage', function () { renderTriage(oeeRes, bnRes, rpwRes, tocRes); });
    safeRun('OEE', function () { renderOEE(oeeRes); });
    safeRun('Bottleneck', function () { renderBottleneck(bnRes); });
    safeRun('RPW', function () { renderRPW(rpwRes); });
    safeRun('TOC', function () { renderTOC(tocRes); });
    safeRun('Kanban', renderKanban);
    safeRun('LittlesLaw', renderLittlesLaw);
    safeRun('SMED', renderSMED);
    safeRun('VSM', renderVSM);
    safeRun('Risk', renderRisk);
    safeRun('Forecast', renderForecast);
    safeRun('Damage', renderDamage);
    safeRun('Workstudy', renderWorkstudy);
    safeRun('QualityAdv', renderQualityAdv);
    safeRun('FinanceSc', renderFinanceSc);
    safeRun('ML', renderML);
    safeRun('Validation', renderValidation);
    safeRun('DataTab', renderDataTab);
    safeRun('PrintReport', function () { populatePrintReport(false); });
  }

  function renderOffscreenChartDataUrl(cfg) {
    if (typeof window.Chart !== 'function' || !cfg) return '';
    var canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 170;
    var baseOpts = Object.assign({}, cfg.options || {});
    var opts = Object.assign({}, baseOpts, {
      responsive: false,
      animation: false
    });
    try {
      var tempChart = new window.Chart(canvas.getContext('2d'), {
        type: cfg.type,
        data: cfg.data,
        options: opts
      });
      var url = canvas.toDataURL('image/png');
      tempChart.destroy();
      return url;
    } catch (err) {
      return '';
    }
  }

  function populatePrintReport(withCharts) {
    var oeeRes = Calc.computeOEE(state.oee);
    var bnRes = Calc.computeBottleneck({ availableTimeSec: state.bnAvailableSec, demand: state.shiftDemand, stations: state.bnStations });
    var rpwRes = Calc.computeRPW(state.rpwTasks, state.rpwTaktSec);
    var tocRes = Calc.computeTOC(state.toc);
    var smedRes = Calc.computeSMED(state.smed);
    var vsmRes = Calc.computeVSM(state.vsm);
    var findings = Rules.generateDiagnosisFindings({
      oeeInput: state.oee, oeeRes: oeeRes, bnRes: bnRes, rpwRes: rpwRes, tocRes: tocRes,
      shiftDemand: state.shiftDemand, rpwTaktSec: state.rpwTaktSec
    });

    $('print-date').textContent = 'Generated: ' + new Date().toISOString().slice(0, 10);
    $('print-kpi-grid').innerHTML =
      '<div class="print-kpi-box"><div class="text-10 uppercase">Line OEE</div><strong>' + (oeeRes.OEE * 100).toFixed(1) + '%</strong></div>' +
      '<div class="print-kpi-box"><div class="text-10 uppercase">Bottleneck</div><strong>' + escapeHtml(bnRes.bottleneck ? bnRes.bottleneck.name : '—') + '</strong></div>' +
      '<div class="print-kpi-box"><div class="text-10 uppercase">RPW Efficiency</div><strong>' + (rpwRes.valid ? (rpwRes.efficiency * 100).toFixed(1) + '%' : '—') + '</strong></div>' +
      '<div class="print-kpi-box"><div class="text-10 uppercase">TOC Trap Saved</div><strong>$' + Math.round(tocRes.trapDiff).toLocaleString() + '</strong></div>';

    $('print-findings').innerHTML = findings.slice(0, 4).map(function (f, i) {
      return '<div class="print-finding-item"><strong>#' + (i + 1) + ' [' + escapeHtml(f.severity) + '] ' + escapeHtml(f.title) + ':</strong> ' + escapeHtml(f.doNext) + ' (' + escapeHtml(f.gain) + ')</div>';
    }).join('');

    $('print-oee-summary').textContent =
      'OEE: A=' + (oeeRes.A * 100).toFixed(1) + '% P=' + (oeeRes.P * 100).toFixed(1) + '% Q=' + (oeeRes.Q * 100).toFixed(1) + '% -> ' + (oeeRes.OEE * 100).toFixed(1) + '%\n' +
      'Bottleneck: ' + (bnRes.bottleneck ? (bnRes.bottleneck.name + ' (' + bnRes.bottleneck.cycleSec + 's vs ' + bnRes.taktSec.toFixed(1) + 's Takt, Cap ' + bnRes.shiftCapacity + ')') : '—') + '\n' +
      'SMED: ' + smedRes.totalBeforeMin + 'm -> ' + smedRes.afterImprovementsMin + 'm (' + smedRes.percentSaved.toFixed(1) + '% saved, ' + Math.round(smedRes.hoursRecoveredPerYear) + ' h/yr)\n' +
      'VSM: Lead Time ' + (vsmRes.valid ? Math.round(vsmRes.currentLeadTimeSec).toLocaleString() + 's -> ' + Math.round(vsmRes.futureState.futureLeadTimeSec).toLocaleString() + 's (Cash Freed $' + Math.round(vsmRes.futureState.cashFreed).toLocaleString() + ')' : '—');

    if (withCharts) {
      var pareto = Calc.computeDowntimePareto(state.csvStations, state.oee);
      var printChartConfigs = [
        {
          title: 'Downtime Pareto (min)',
          cfg: {
            type: 'bar',
            data: {
              labels: pareto.items.map(function (it) { return it.reason.length > 18 ? it.reason.slice(0, 17) + '…' : it.reason; }),
              datasets: [
                { label: 'Downtime (min)', data: pareto.items.map(function (it) { return it.minutes; }), backgroundColor: '#e11d48', borderRadius: 4 },
                { type: 'line', label: 'Cum %', data: pareto.items.map(function (it) { return Number(it.cumPct.toFixed(1)); }), borderColor: '#f59e0b', yAxisID: 'y1', borderWidth: 2, pointRadius: 2 }
              ]
            },
            options: {
              scales: {
                y: { beginAtZero: true },
                y1: { position: 'right', min: 0, max: 100, grid: { drawOnChartArea: false } }
              }
            }
          }
        },
        bnRes.valid ? {
          title: 'Bottleneck vs. Takt (s)',
          cfg: {
            type: 'bar',
            data: {
              labels: bnRes.stations.map(function (s) { return s.name.split(' ')[0]; }),
              datasets: [
                { label: 'CT (s)', data: bnRes.stations.map(function (s) { return s.cycleSec; }), backgroundColor: bnRes.stations.map(function (s) { return s.isOverTakt && s.isAtMax ? '#e11d48' : (s.isOverTakt ? '#f59e0b' : '#10b981'); }) },
                { type: 'line', label: 'Takt', data: bnRes.stations.map(function () { return bnRes.taktSec; }), borderColor: '#2563eb', borderDash: [5, 3], pointRadius: 0 }
              ]
            },
            options: { scales: { y: { beginAtZero: true } } }
          }
        } : null,
        rpwRes.valid ? {
          title: 'RPW Station Load (s)',
          cfg: {
            type: 'bar',
            data: {
              labels: rpwRes.stations.map(function (s) { return 'S' + s.index; }),
              datasets: [
                { label: 'Load (s)', data: rpwRes.stations.map(function (s) { return s.load; }), backgroundColor: '#2563eb' },
                { type: 'line', label: 'Takt', data: rpwRes.stations.map(function () { return state.rpwTaktSec; }), borderColor: '#e11d48', borderDash: [5, 3], pointRadius: 0 }
              ]
            },
            options: { scales: { y: { beginAtZero: true } } }
          }
        } : null
      ].filter(Boolean);

      var chartImgs = printChartConfigs.map(function (item) {
        var url = renderOffscreenChartDataUrl(item.cfg);
        if (!url) return '';
        return '<div class="print-chart-card"><div class="print-chart-title">' + escapeHtml(item.title) + '</div><img class="print-chart-img" src="' + url + '" alt="' + escapeHtml(item.title) + '"/></div>';
      }).join('');
      $('print-charts-grid').innerHTML = chartImgs || '<div class="text-10">Open any module tab before printing to embed live chart snapshots.</div>';
    }
  }

  // -------------------------------------------------------------------------
  // Event Binding
  // -------------------------------------------------------------------------
  function bindEvents() {
    document.querySelectorAll('.tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.dataset.tab); });
    });

    if ($('btn-open-problems')) { $('btn-open-problems').addEventListener('click', function () { switchTab('problems'); }); }
    $('btn-reset-sample').addEventListener('click', function () {
      var curTab = state.activeTab;
      state = createDefaultState();
      state.activeTab = curTab;
      try { if (window.localStorage) window.localStorage.removeItem(STORAGE_KEY); } catch (e) {}
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      updateSavePill();
      renderAll();
      showToast('Restored textbook sample dataset.');
    });

    if ($('btn-theme-toggle')) {
      $('btn-theme-toggle').addEventListener('click', function () {
        applyTheme(isDarkTheme() ? 'light' : 'dark');
        renderAll();
      });
    }
    if ($('btn-mobile-menu')) {
      $('btn-mobile-menu').addEventListener('click', function () {
        $('app-sidebar').classList.toggle('open');
        $('sidebar-backdrop').classList.toggle('hidden');
      });
    }
    if ($('sidebar-backdrop')) {
      $('sidebar-backdrop').addEventListener('click', closeSidebar);
    }

    // What-If Range Sliders
    if ($('oee-breakdown-range')) {
      $('oee-breakdown-range').addEventListener('input', function () {
        state.oee.breakdownMin = Number(this.value) || 0;
        persistState();
        renderAll();
      });
    }
    if ($('bn-demand-range')) {
      $('bn-demand-range').addEventListener('input', function () {
        state.shiftDemand = Number(this.value) || 1;
        persistState();
        renderAll();
      });
    }
    if ($('kb-safety-range')) {
      $('kb-safety-range').addEventListener('input', function () {
        state.kanban.safetyFactorPct = Number(this.value) || 0;
        persistState();
        renderAll();
      });
    }
    if ($('vsm-fifo-hours-range')) {
      $('vsm-fifo-hours-range').addEventListener('input', function () {
        state.vsm.fifoHours = Number(this.value) || 0.5;
        persistState();
        renderAll();
      });
    }

    // Keyboard shortcuts: 1-9 switch modules, D toggles theme
    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key >= '1' && e.key <= '9') {
        var target = KEY_TAB_ORDER[Number(e.key) - 1];
        if (target) switchTab(target);
      } else if (e.key === 'd' || e.key === 'D') {
        applyTheme(isDarkTheme() ? 'light' : 'dark');
        renderAll();
      } else if (e.key === 'r' || e.key === 'R') {
        switchTab('risk');
      } else if (e.key === 'f' || e.key === 'F') {
        switchTab('forecast');
      } else if (e.key === '$') {
        switchTab('damage');
      } else if (e.key === 'w' || e.key === 'W') {
        switchTab('workstudy');
      } else if (e.key === 'q' || e.key === 'Q') {
        switchTab('quality-adv');
      } else if (e.key === 'c' || e.key === 'C') {
        switchTab('finance-sc');
      } else if (e.key === 'm' || e.key === 'M') {
        switchTab('ml');
      } else if (e.key === 'p' || e.key === 'P') {
        switchTab('problems');
      }
    });

    window.addEventListener('beforeprint', function () {
      populatePrintReport(true);
    });
    $('btn-print-report').addEventListener('click', function () {
      populatePrintReport(true);
      window.print();
    });

    $('btn-rerun-tests').addEventListener('click', function () {
      renderValidation();
      showToast('Validation suite re-run complete.');
    });

    // Triage delegation
    $('triage-symptoms').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-symptom]');
      if (!btn) return;
      state.selectedSymptom = btn.dataset.symptom;
      state.triageAnswers = {};
      renderAll();
    });
    $('triage-questions-list').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-qidx]');
      if (!btn) return;
      state.triageAnswers[Number(btn.dataset.qidx)] = btn.dataset.ans;
      renderAll();
    });
    $('triage-go-btn').addEventListener('click', function () {
      var oeeRes = Calc.computeOEE(state.oee);
      var bnRes = Calc.computeBottleneck({ availableTimeSec: state.bnAvailableSec, demand: state.shiftDemand, stations: state.bnStations });
      var route = Rules.resolveTriageRoute(state.selectedSymptom, state.triageAnswers, { state: state, oeeRes: oeeRes, bnRes: bnRes });
      if (route && route.prefills) {
        if (route.prefills.bnAvailableSec) state.bnAvailableSec = route.prefills.bnAvailableSec;
        if (route.prefills.shiftDemand) state.shiftDemand = route.prefills.shiftDemand;
        if (route.prefills.rpwTaktSec) state.rpwTaktSec = route.prefills.rpwTaktSec;
        if (route.prefills.tocCapMin) state.toc.bottleneckCapMin = route.prefills.tocCapMin;
        if (route.prefills.kanban) {
          state.kanban.shiftDemand = route.prefills.kanban.shiftDemand;
          state.kanban.shiftHours = route.prefills.kanban.shiftHours;
        }
        if (route.prefills.littlesLaw) {
          state.littlesLaw.throughput = route.prefills.littlesLaw.throughput;
        }
        persistState();
      }
      if (this.dataset.targetTab) switchTab(this.dataset.targetTab);
    });
    if ($('hero-fix-btn')) {
      $('hero-fix-btn').addEventListener('click', function () {
        if (this.dataset.targetTab) switchTab(this.dataset.targetTab);
      });
    }
    if ($('hero-ml-pill')) {
      $('hero-ml-pill').addEventListener('click', function () { switchTab('ml'); });
    }
    if ($('ml-jump-btn')) {
      $('ml-jump-btn').addEventListener('click', function () {
        if (this.dataset.targetTab) switchTab(this.dataset.targetTab);
      });
    }
    $('diagnosis-list').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-jump-tab]');
      if (btn) switchTab(btn.dataset.jumpTab);
    });

    // OEE inputs
    document.querySelectorAll('.oee-input, .oee-opt-input').forEach(function (el) {
      el.addEventListener('input', function () {
        state.oee.shiftMin = Number($('oee-shift').value) || 0;
        state.oee.plannedStopMin = Number($('oee-planned-stop').value) || 0;
        state.oee.breakdownMin = Number($('oee-breakdown').value) || 0;
        state.oee.changeoverMin = Number($('oee-changeover').value) || 0;
        state.oee.idealCycleMin = Number($('oee-ideal-ct').value) || 0.1;
        state.oee.totalUnits = Number($('oee-total-units').value) || 0;
        state.oee.defects = Number($('oee-defects').value) || 0;
        state.oee.minorStopsMin = $('oee-minor-stops').value;
        state.oee.reducedSpeedMin = $('oee-reduced-speed').value;
        state.oee.startupRejects = $('oee-startup-rejects').value;
        state.oee.productionRejects = $('oee-production-rejects').value;
        renderAll();
      });
    });

    // Bottleneck inputs
    $('bn-available-sec').addEventListener('input', function () { state.bnAvailableSec = Number(this.value) || 1; renderAll(); });
    $('bn-demand').addEventListener('input', function () { state.shiftDemand = Number(this.value) || 1; renderAll(); });
    $('btn-bn-add').addEventListener('click', function () {
      state.bnStations.push({ name: 'Station ' + (state.bnStations.length + 1), cycleSec: 40 });
      renderAll();
    });
        function bindScenarioSelect(id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('change', function () {
        if (this.value) applyFactoryScenario(this.value);
      });
    }
    bindScenarioSelect('global-preset-select');
    bindScenarioSelect('bn-preset-select');
    $('btn-bn-load-csv').addEventListener('click', function () {
      state.bnStations = state.csvStations.map(function (s) { return { name: s.name, cycleSec: s.cycleSec }; });
      renderAll();
      showToast('Loaded stations from active CSV.');
    });
    $('bn-station-tbody').addEventListener('change', function (e) {
      var idx = Number(e.target.dataset.idx);
      if (!Number.isFinite(idx)) return;
      if (e.target.classList.contains('bn-st-name')) state.bnStations[idx].name = e.target.value;
      if (e.target.classList.contains('bn-st-ct')) state.bnStations[idx].cycleSec = Number(e.target.value) || 1;
      renderAll();
    });
    $('bn-station-tbody').addEventListener('click', function (e) {
      if (e.target.classList.contains('bn-st-del') && state.bnStations.length > 1) {
        state.bnStations.splice(Number(e.target.dataset.idx), 1);
        renderAll();
      }
    });

    // RPW inputs
    $('rpw-takt').addEventListener('input', function () { state.rpwTaktSec = Number(this.value) || 1; renderAll(); });
    $('btn-rpw-add').addEventListener('click', function () {
      state.rpwTasks.push({ id: 'T' + (state.rpwTasks.length + 1), time: 10, preds: [] });
      renderAll();
    });
    $('rpw-tasks-tbody').addEventListener('change', function (e) {
      var idx = Number(e.target.dataset.idx);
      if (!Number.isFinite(idx)) return;
      if (e.target.classList.contains('rpw-id')) state.rpwTasks[idx].id = e.target.value.trim();
      if (e.target.classList.contains('rpw-time')) state.rpwTasks[idx].time = Number(e.target.value) || 1;
      if (e.target.classList.contains('rpw-preds')) state.rpwTasks[idx].preds = e.target.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      renderAll();
    });
    $('rpw-tasks-tbody').addEventListener('click', function (e) {
      if (e.target.classList.contains('rpw-del') && state.rpwTasks.length > 1) {
        state.rpwTasks.splice(Number(e.target.dataset.idx), 1);
        renderAll();
      }
    });

    // TOC inputs
    $('toc-cap').addEventListener('input', function () { state.toc.bottleneckCapMin = Number(this.value) || 1; renderAll(); });
    $('toc-oe').addEventListener('input', function () { state.toc.operatingExpense = Number(this.value) || 0; renderAll(); });
    $('btn-toc-add').addEventListener('click', function () {
      state.toc.products.push({ name: 'SKU ' + (state.toc.products.length + 1), price: 80, materialCost: 35, bnMin: 10, demandCap: 100 });
      renderAll();
    });
    $('toc-products-tbody').addEventListener('change', function (e) {
      var idx = Number(e.target.dataset.idx);
      if (!Number.isFinite(idx)) return;
      var p = state.toc.products[idx];
      if (e.target.classList.contains('toc-name')) p.name = e.target.value;
      if (e.target.classList.contains('toc-price')) p.price = Number(e.target.value) || 0;
      if (e.target.classList.contains('toc-mat')) p.materialCost = Number(e.target.value) || 0;
      if (e.target.classList.contains('toc-bn')) p.bnMin = Number(e.target.value) || 0.1;
      if (e.target.classList.contains('toc-dem')) p.demandCap = Number(e.target.value) || 0;
      renderAll();
    });
    $('toc-products-tbody').addEventListener('click', function (e) {
      if (e.target.classList.contains('toc-del') && state.toc.products.length > 1) {
        state.toc.products.splice(Number(e.target.dataset.idx), 1);
        renderAll();
      }
    });

    // Kanban & Little's Law
    document.querySelectorAll('.kb-input').forEach(function (el) {
      el.addEventListener('input', function () {
        state.kanban.shiftDemand = Number($('kb-shift-demand').value) || 0;
        state.kanban.shiftHours = Number($('kb-shift-hours').value) || 1;
        state.kanban.leadTimeHours = Number($('kb-lead-time').value) || 0;
        state.kanban.binSize = Number($('kb-bin-size').value) || 1;
        state.kanban.safetyFactorPct = Number($('kb-safety-pct').value) || 0;
        renderAll();
      });
    });
    document.querySelectorAll('.ll-input').forEach(function (el) {
      el.addEventListener('input', function () {
        state.littlesLaw.throughput = Number($('ll-throughput').value) || 0.1;
        state.littlesLaw.wipBefore = Number($('ll-wip-before').value) || 0;
        state.littlesLaw.wipAfter = Number($('ll-wip-after').value) || 0;
        renderAll();
      });
    });

    // SMED
    document.querySelectorAll('.smed-input').forEach(function (el) {
      el.addEventListener('input', function () {
        state.smed.changeoversPerDay = Number($('smed-per-day').value) || 0;
        state.smed.workingDaysPerYear = Number($('smed-days-yr').value) || 0;
        renderAll();
      });
    });
    $('btn-smed-add-task').addEventListener('click', function () {
      state.smed.tasks.push({ name: 'New Step', minutes: 5, tag: 'Internal' });
      renderAll();
    });
    $('btn-smed-add-imp').addEventListener('click', function () {
      state.smed.improvements.push({ taskName: '', newMinutes: 1, note: '' });
      renderAll();
    });
    $('smed-tasks-tbody').addEventListener('change', function (e) {
      var idx = Number(e.target.dataset.idx);
      if (!Number.isFinite(idx)) return;
      if (e.target.classList.contains('smed-t-name')) state.smed.tasks[idx].name = e.target.value;
      if (e.target.classList.contains('smed-t-min')) state.smed.tasks[idx].minutes = Number(e.target.value) || 0;
      if (e.target.classList.contains('smed-t-tag')) state.smed.tasks[idx].tag = e.target.value;
      renderAll();
    });
    $('smed-tasks-tbody').addEventListener('click', function (e) {
      if (e.target.classList.contains('smed-t-del') && state.smed.tasks.length > 1) {
        state.smed.tasks.splice(Number(e.target.dataset.idx), 1);
        renderAll();
      }
    });
    $('smed-improvements-tbody').addEventListener('change', function (e) {
      var idx = Number(e.target.dataset.idx);
      if (!Number.isFinite(idx)) return;
      if (e.target.classList.contains('smed-i-name')) state.smed.improvements[idx].taskName = e.target.value;
      if (e.target.classList.contains('smed-i-min')) state.smed.improvements[idx].newMinutes = Number(e.target.value) || 0;
      if (e.target.classList.contains('smed-i-note')) state.smed.improvements[idx].note = e.target.value;
      renderAll();
    });
    $('smed-improvements-tbody').addEventListener('click', function (e) {
      if (e.target.classList.contains('smed-i-del')) {
        state.smed.improvements.splice(Number(e.target.dataset.idx), 1);
        renderAll();
      }
    });

    // STEP 8: Value Stream Math (VSM) events
    document.querySelectorAll('.vsm-input').forEach(function (el) {
      el.addEventListener('input', function () {
        state.vsm.dailyDemand = Number($('vsm-demand').value) || 1;
        state.vsm.availableSecPerDay = Number($('vsm-avail-sec').value) || 60;
        state.vsm.unitCost = Number($('vsm-unit-cost').value) || 0;
        state.vsm.fifoStageIndex = Number($('vsm-fifo-stage').value) || 0;
        state.vsm.fifoHours = Number($('vsm-fifo-hours').value) || 0;
        renderAll();
      });
    });
    $('btn-vsm-add-stage').addEventListener('click', function () {
      state.vsm.stages.push({ name: 'Stage ' + (state.vsm.stages.length + 1), vaCycleSec: 30, wipUnits: 400 });
      renderAll();
    });
    $('vsm-stages-tbody').addEventListener('change', function (e) {
      var idx = Number(e.target.dataset.idx);
      if (!Number.isFinite(idx)) return;
      if (e.target.classList.contains('vsm-st-name')) state.vsm.stages[idx].name = e.target.value;
      if (e.target.classList.contains('vsm-st-va')) state.vsm.stages[idx].vaCycleSec = Number(e.target.value) || 0;
      if (e.target.classList.contains('vsm-st-wip')) state.vsm.stages[idx].wipUnits = Number(e.target.value) || 0;
      renderAll();
    });
    $('vsm-stages-tbody').addEventListener('click', function (e) {
      if (e.target.classList.contains('vsm-st-del') && state.vsm.stages.length > 1) {
        state.vsm.stages.splice(Number(e.target.dataset.idx), 1);
        if (state.vsm.fifoStageIndex >= state.vsm.stages.length) {
          state.vsm.fifoStageIndex = state.vsm.stages.length - 1;
        }
        renderAll();
      }
    });

    // Enterprise Control: Risk (FMEA/SPC), Forecast/Safety Stock, Damage Control
    $('btn-fmea-add').addEventListener('click', function () {
      state.fmea.push({ station: 'New Station', mode: 'New Failure Mode', severity: 6, occurrence: 4, detection: 4, action: '' });
      persistState();
      renderAll();
    });
    $('fmea-tbody').addEventListener('change', function (e) {
      var idx = Number(e.target.dataset.idx);
      if (!Number.isFinite(idx)) return;
      var row = state.fmea[idx];
      if (e.target.classList.contains('fmea-st')) row.station = e.target.value;
      if (e.target.classList.contains('fmea-mode')) row.mode = e.target.value;
      if (e.target.classList.contains('fmea-s')) row.severity = Number(e.target.value) || 1;
      if (e.target.classList.contains('fmea-o')) row.occurrence = Number(e.target.value) || 1;
      if (e.target.classList.contains('fmea-d')) row.detection = Number(e.target.value) || 1;
      persistState();
      renderAll();
    });
    $('fmea-tbody').addEventListener('click', function (e) {
      if (e.target.classList.contains('fmea-del') && state.fmea.length > 1) {
        state.fmea.splice(Number(e.target.dataset.idx), 1);
        persistState();
        renderAll();
      }
    });
    document.querySelectorAll('.spc-input').forEach(function (el) {
      el.addEventListener('change', function () {
        state.spc.lsl = Number($('spc-lsl').value);
        state.spc.usl = Number($('spc-usl').value);
        state.spc.valuesText = $('spc-values').value;
        persistState();
        renderAll();
      });
    });
    document.querySelectorAll('.fc-input').forEach(function (el) {
      el.addEventListener('change', function () {
        state.forecast.demandsText = $('fc-demands').value;
        state.forecast.alpha = Number($('fc-alpha').value) || 0.3;
        state.forecast.beta = Number($('fc-beta').value) || 0.2;
        state.forecast.horizon = Number($('fc-horizon').value) || 3;
        persistState();
        renderAll();
      });
    });
    document.querySelectorAll('.ss-input').forEach(function (el) {
      el.addEventListener('input', function () {
        state.safetyStock.avgDemand = Number($('ss-avg-d').value) || 0;
        state.safetyStock.stdDemand = Number($('ss-std-d').value) || 0;
        state.safetyStock.avgLeadTime = Number($('ss-avg-l').value) || 0;
        state.safetyStock.stdLeadTime = Number($('ss-std-l').value) || 0;
        state.safetyStock.serviceLevelPct = Number($('ss-service').value) || 95;
        persistState();
        renderAll();
      });
    });
    document.querySelectorAll('.dmg-input').forEach(function (el) {
      el.addEventListener('input', function () {
        state.damage.marginPerUnit = Number($('dmg-margin').value) || 0;
        state.damage.scrapCostPerUnit = Number($('dmg-scrap').value) || 0;
        state.damage.overheadPerHour = Number($('dmg-overhead').value) || 0;
        state.damage.shiftsPerYear = Number($('dmg-shifts').value) || 1;
        persistState();
        renderAll();
      });
    });

    document.querySelectorAll('.ws-input').forEach(function (el) {
      el.addEventListener('input', function () {
        state.workstudy.totalTmu = Number($('sam-tmu').value) || 1;
        state.workstudy.pfdPct = Number($('sam-pfd').value) || 0;
        state.workstudy.shiftHours = Number($('sam-hrs').value) || 1;
        state.workstudy.lineEffPct = Number($('sam-eff').value) || 1;
        state.workstudy.loadKg = Number($('niosh-load').value) || 0;
        state.workstudy.H = Number($('niosh-h').value) || 25;
        state.workstudy.V = Number($('niosh-v').value) || 0;
        state.workstudy.D = Number($('niosh-d').value) || 25;
        state.workstudy.A = Number($('niosh-a').value) || 0;
        state.workstudy.FM = Number($('niosh-fm').value) || 0.05;
        persistState();
        renderAll();
      });
    });
    document.querySelectorAll('.qa-input, .rca-input').forEach(function (el) {
      el.addEventListener('change', function () {
        state.qualityAdv.lotSize = Number($('aql-lot').value) || 2;
        state.qualityAdv.aqlMajor = Number($('aql-maj').value) || 1.5;
        state.qualityAdv.aqlMinor = Number($('aql-min').value) || 4.0;
        state.qualityAdv.ev = Number($('grr-ev').value) || 0;
        state.qualityAdv.av = Number($('grr-av').value) || 0;
        state.qualityAdv.pv = Number($('grr-pv').value) || 0.001;
        state.qualityAdv.d2 = $('rca-d2').value;
        state.qualityAdv.d3 = $('rca-d3').value;
        state.qualityAdv.d5 = $('rca-d5').value;
        persistState();
        renderAll();
      });
    });
    document.querySelectorAll('.fin-input').forEach(function (el) {
      el.addEventListener('input', function () {
        state.financeSc.capex = Number($('dcf-capex').value) || 1;
        state.financeSc.annualCashFlow = Number($('dcf-cf').value) || 0;
        state.financeSc.years = Number($('dcf-yrs').value) || 1;
        state.financeSc.discountRatePct = Number($('dcf-rate').value) || 0;
        state.financeSc.buyPrice = Number($('cv-buy').value) || 0;
        state.financeSc.inHouseFixed = Number($('cv-fix').value) || 0;
        state.financeSc.inHouseVar = Number($('cv-var').value) || 0;
        state.financeSc.demandStd = Number($('bw-dstd').value) || 1;
        state.financeSc.orderStd = Number($('bw-ostd').value) || 1;
        state.financeSc.warehousesBefore = Number($('bw-w1').value) || 1;
        state.financeSc.warehousesAfter = Number($('bw-w2').value) || 1;
        persistState();
        renderAll();
      });
    });

    // CSV import/export
    function applyCsv(text) {
      var parsed = Calc.parseStationCsv(text);
      var banner = $('csv-feedback-banner');
      banner.classList.remove('hidden');
      if (parsed.error) {
        banner.className = 'mt-3 text-xs subbox-rose text-rose-950';
        banner.textContent = parsed.error;
        return;
      }
      state.csvText = text;
      state.csvStations = parsed.stations;
      state.oee.breakdownMin = parsed.stations.reduce(function (s, r) { return s + r.breakdownMin; }, 0);
      state.oee.changeoverMin = parsed.stations.reduce(function (s, r) { return s + r.changeoverMin; }, 0);
      state.oee.defects = parsed.stations.reduce(function (s, r) { return s + r.defects; }, 0);
      state.bnStations = parsed.stations.map(function (r) { return { name: r.name, cycleSec: r.cycleSec }; });
      banner.className = 'mt-3 text-xs subbox-emerald text-emerald-950';
      banner.textContent = 'Imported ' + parsed.stations.length + ' stations successfully.';
      renderAll();
    }

    $('btn-apply-csv').addEventListener('click', function () { applyCsv($('csv-paste-area').value); });
    $('csv-file-input').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () { applyCsv(String(reader.result || '')); };
      reader.readAsText(file);
    });
    $('btn-download-csv').addEventListener('click', function () {
      var blob = new Blob([state.csvText], { type: 'text/csv;charset=utf-8;' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'line_diagnostic_stations.csv';
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  window.addEventListener('DOMContentLoaded', function () {
    var savedTheme = 'light';
    try { savedTheme = (window.localStorage && window.localStorage.getItem(THEME_KEY)) || 'light'; } catch (e) {}
    applyTheme(savedTheme);
    updateSavePill();
    bindEvents();
    document.addEventListener('change', function (e) {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) persistState();
    });
    switchTab(state.activeTab || 'triage');
    safeRun('PrintReportCharts', function () { populatePrintReport(true); });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }
  });
})();
