(function (global) {
  'use strict';

  function mean(arr) {
    if (!arr.length) return 0;
    return arr.reduce(function (s, v) { return s + v; }, 0) / arr.length;
  }

  function std(arr) {
    if (arr.length < 2) return 0;
    var m = mean(arr);
    var v = arr.reduce(function (s, x) { return s + Math.pow(x - m, 2); }, 0) / (arr.length - 1);
    return Math.sqrt(v);
  }

  function sigmoid(z) {
    return 1 / (1 + Math.exp(-z));
  }

  function cosineSim(a, b) {
    var dot = 0, na = 0, nb = 0;
    for (var i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    var denom = Math.sqrt(na) * Math.sqrt(nb);
    return denom > 1e-12 ? dot / denom : 0;
  }

  // -------------------------------------------------------------------------
  // 1. Station Risk Classifier (Logistic Scoring + Feature Attribution)
  // -------------------------------------------------------------------------
  function scoreStationRisks(csvStations, bnRes, fmeaRows) {
    var stations = Array.isArray(csvStations) ? csvStations : [];
    if (!stations.length) return [];

    var takt = (bnRes && bnRes.taktSec > 0) ? bnRes.taktSec : 60;
    var totalBrk = stations.reduce(function (s, x) { return s + Math.max(0, x.breakdownMin || 0); }, 0) || 1;
    var totalDef = stations.reduce(function (s, x) { return s + Math.max(0, x.defects || 0); }, 0) || 1;
    var ctArr = stations.map(function (s) { return s.cycleSec || 0; });
    var ctMean = mean(ctArr);
    var ctStd = std(ctArr) || 1;

    return stations.map(function (st) {
      var utilRatio = (st.cycleSec || 0) / takt;
      var brkShare = Math.max(0, st.breakdownMin || 0) / totalBrk;
      var defShare = Math.max(0, st.defects || 0) / totalDef;
      var ctZ = ((st.cycleSec || 0) - ctMean) / ctStd;

      // Match highest FMEA RPN for this station prefix
      var maxRpn = 0;
      (fmeaRows || []).forEach(function (r) {
        if (r.station && st.name && r.station.toLowerCase().indexOf(st.name.split(' ')[0].toLowerCase()) !== -1) {
          if (r.rpn > maxRpn) maxRpn = r.rpn;
        }
      });
      var rpnNorm = Math.min(1, maxRpn / 300);

      // Weighted logistic model
      var wUtil = 2.6 * Math.max(0, utilRatio - 0.75);
      var wBrk = 2.2 * brkShare;
      var wDef = 1.6 * defShare;
      var wRpn = 1.4 * rpnNorm;
      var logit = -1.6 + wUtil + wBrk + wDef + wRpn;
      var riskScore = Math.round(sigmoid(logit) * 100);

      var sumW = (wUtil + wBrk + wDef + wRpn) || 1;
      var drivers = [
        { name: 'Cycle Overload', pct: Math.round((wUtil / sumW) * 100) },
        { name: 'Breakdown Share', pct: Math.round((wBrk / sumW) * 100) },
        { name: 'Defect Density', pct: Math.round((wDef / sumW) * 100) },
        { name: 'FMEA Severity', pct: Math.round((wRpn / sumW) * 100) }
      ].sort(function (a, b) { return b.pct - a.pct; });

      var isAnomaly = ctZ > 1.5 || brkShare > 0.45 || defShare > 0.40;
      var tier = riskScore >= 70 ? 'CRITICAL' : (riskScore >= 45 ? 'ELEVATED' : 'NORMAL');

      return {
        station: st.name,
        riskScore: riskScore,
        tier: tier,
        isAnomaly: isAnomaly,
        ctZScore: ctZ,
        topDriver: drivers[0],
        drivers: drivers
      };
    }).sort(function (a, b) { return b.riskScore - a.riskScore; });
  }

  // -------------------------------------------------------------------------
  // 2. SPC Nelson Run-Rule Anomaly Detector
  // -------------------------------------------------------------------------
  function detectSpcAnomalies(spcRes) {
    if (!spcRes || !spcRes.valid) return [];
    var vals = spcRes.values;
    var alerts = [];

    if (spcRes.outOfControl.length > 0) {
      alerts.push({
        rule: 'Nelson Rule 1 (Out of ±3σ)',
        severity: 'CRITICAL',
        detail: spcRes.outOfControl.length + ' measurement(s) breached control limits — immediate assignable cause.'
      });
    }

    // Rule 2: 7 consecutive points on one side of nominal midpoint
    var mid = (spcRes.usl + spcRes.lsl) / 2;
    var aboveMid = 0, belowMid = 0;
    for (var i = 0; i < vals.length; i++) {
      if (vals[i] > mid) { aboveMid++; belowMid = 0; }
      else if (vals[i] < mid) { belowMid++; aboveMid = 0; }
      else { aboveMid = 0; belowMid = 0; }
      if (aboveMid >= 7 || belowMid >= 7) {
        alerts.push({
          rule: 'Off-Center Shift Detected (≥7 pts on one side of nominal)',
          severity: 'HIGH',
          detail: 'Process mean (' + spcRes.mean.toFixed(3) + ') is systematically shifted from target (' + mid.toFixed(3) + ') — adjust tool/fixture offset.'
        });
        break;
      }
    }

    // Rule 3: 6 consecutive points strictly increasing or decreasing
    var inc = 1, dec = 1;
    for (var j = 1; j < vals.length; j++) {
      if (vals[j] > vals[j - 1]) { inc++; dec = 1; }
      else if (vals[j] < vals[j - 1]) { dec++; inc = 1; }
      else { inc = 1; dec = 1; }
      if (inc >= 6 || dec >= 6) {
        alerts.push({
          rule: 'Nelson Rule 3 (6-Point Drift Trend)',
          severity: 'HIGH',
          detail: 'Monotonic drift detected — signals progressive tool wear or thermal expansion.'
        });
        break;
      }
    }

    if (spcRes.cpk < 1.0) {
      alerts.push({
        rule: 'Capability Failure (Cpk = ' + spcRes.cpk.toFixed(2) + ' · ' + Math.round(spcRes.ppmDefects).toLocaleString() + ' PPM)',
        severity: 'CRITICAL',
        detail: spcRes.cp >= 1.1
          ? 'High Cp (' + spcRes.cp.toFixed(2) + ') with low Cpk (' + spcRes.cpk.toFixed(2) + ') proves centering drift rather than machine wear — recenter offset immediately.'
          : 'Both Cp and Cpk are below 1.0 — excess dispersion requires mechanical rebuild or DOE optimization.'
      });
    }
    return alerts;
  }

  // -------------------------------------------------------------------------
  // 3. OLS Linear Regression Trend & R² Goodness-of-Fit on Demand
  // -------------------------------------------------------------------------
  function computeDemandRegression(demands) {
    var y = Array.isArray(demands) ? demands.filter(function (v) { return Number.isFinite(v); }) : [];
    var n = y.length;
    if (n < 3) return { valid: false };
    var x = y.map(function (_, i) { return i + 1; });
    var xm = mean(x);
    var ym = mean(y);
    var num = 0, den = 0;
    for (var i = 0; i < n; i++) {
      num += (x[i] - xm) * (y[i] - ym);
      den += Math.pow(x[i] - xm, 2);
    }
    var slope = den > 0 ? num / den : 0;
    var intercept = ym - slope * xm;
    var ssTot = 0, ssRes = 0;
    for (var j = 0; j < n; j++) {
      var pred = intercept + slope * x[j];
      ssTot += Math.pow(y[j] - ym, 2);
      ssRes += Math.pow(y[j] - pred, 2);
    }
    var r2 = ssTot > 1e-12 ? Math.max(0, 1 - ssRes / ssTot) : 0;
    var nextPred = intercept + slope * (n + 1);
    var trendVerdict = r2 >= 0.75
      ? (slope > 0 ? 'Statistically Strong Upward Trend' : 'Statistically Strong Downward Trend')
      : 'Noisy / Weak Linear Trend (rely on Safety Stock)';
    return {
      valid: true,
      slope: slope,
      intercept: intercept,
      r2: r2,
      nextPrediction: nextPred,
      trendVerdict: trendVerdict
    };
  }

  // -------------------------------------------------------------------------
  // 4. Cosine-Similarity Failure Archetype Pattern Recognizer + Playbook
  // -------------------------------------------------------------------------
  // Feature vector: [availLoss, perfLoss, qualLoss, bnOverload, wipDaysNorm, cpkRisk, fmeaRisk]
  var ARCHETYPES = [
    {
      id: 'constraint-overload',
      name: 'Chronic Bottleneck Overload & Breakdown Spiral',
      vec: [0.65, 0.45, 0.30, 1.00, 0.55, 0.25, 0.80],
      targetTab: 'bottleneck',
      playbook: [
        'Exploit constraint station immediately: offload secondary work elements and eliminate unplanned stops on the bottleneck.',
        'Install a protective FIFO buffer ahead of the bottleneck (SimPy shows +2–5% throughput recovery with zero CapEx).',
        'Schedule SKUs strictly by Throughput per Bottleneck Minute (TOC tab) to avoid the Margin Trap.'
      ]
    },
    {
      id: 'centering-quality-crisis',
      name: 'Process Centering Drift & High-PPM Scrap Bleed',
      vec: [0.40, 0.35, 0.75, 0.55, 0.35, 1.00, 0.85],
      targetTab: 'risk',
      playbook: [
        'Recenter tool/fixture offset immediately where Cp > Cpk to slash PPM defects before touching cycle speed.',
        'Deploy automated in-process gauging (Poka-Yoke) and lock high-RPN FMEA failure modes.',
        'Quantify hourly scrap + lost-margin bleed in Damage Control to justify automated sensor CapEx.'
      ]
    },
    {
      id: 'wip-push-trap',
      name: 'WIP-Flooded Push Line & Cash-Flow Trap',
      vec: [0.30, 0.40, 0.25, 0.45, 1.00, 0.20, 0.40],
      targetTab: 'vsm',
      playbook: [
        'Replace the largest inter-stage push WIP pile with a capped FIFO lane in Value Stream Math to free working capital.',
        'Convert upstream push scheduling to sized Kanban pull loops (N = ceil(D·L·(1+a)/C)).',
        'Verify lead-time compression using Little\'s Law at constant throughput.'
      ]
    },
    {
      id: 'setup-batch-trap',
      name: 'Changeover-Dominated Capacity Loss (SMED Opportunity)',
      vec: [0.85, 0.30, 0.25, 0.65, 0.60, 0.20, 0.55],
      targetTab: 'smed',
      playbook: [
        'Convert ≥40% of internal changeover steps (pre-heating, kitting, presetting) to external offline preparation.',
        'Eliminate manual bolting and trial adjustments using quick-release clamps and physical stop blocks.',
        'Use reduced setup time to cut EPQ lot sizes and shrink WIP buffers.'
      ]
    }
  ];

  function runMLDiagnostics(ctx) {
    var oeeRes = ctx.oeeRes || {};
    var bnRes = ctx.bnRes || {};
    var vsmRes = ctx.vsmRes || {};
    var spcRes = ctx.spcRes || {};
    var fmeaRes = ctx.fmeaRes || {};
    var dmgRes = ctx.dmgRes || {};
    var fcRes = ctx.fcRes || {};

    var stationRisks = scoreStationRisks(ctx.csvStations, bnRes, fmeaRes.rows);
    var spcAlerts = detectSpcAnomalies(spcRes);
    var demandReg = computeDemandRegression(fcRes.demands || []);

    // Build plant diagnostic signature vector
    var availLoss = Math.min(1, Math.max(0, (1 - (oeeRes.A || 1)) / 0.30));
    var perfLoss = Math.min(1, Math.max(0, (1 - (oeeRes.P || 1)) / 0.30));
    var qualLoss = Math.min(1, Math.max(0, (1 - (oeeRes.Q || 1)) / 0.12));
    var bnOverload = bnRes.valid && bnRes.bottleneck
      ? Math.min(1, Math.max(0, (bnRes.bottleneck.utilPct - 75) / 45))
      : 0;
    var wipDaysNorm = vsmRes.valid ? Math.min(1, (vsmRes.totalInventoryDays || 0) / 10) : 0;
    var cpkRisk = spcRes.valid ? Math.min(1, Math.max(0, (1.5 - spcRes.cpk) / 1.0)) : 0;
    var fmeaRisk = Math.min(1, ((fmeaRes.maxRpn || 0) / 300));

    var plantVec = [availLoss, perfLoss, qualLoss, bnOverload, wipDaysNorm, cpkRisk, fmeaRisk];
    var scoredArchetypes = ARCHETYPES.map(function (arch) {
      var sim = cosineSim(plantVec, arch.vec);
      return {
        id: arch.id,
        name: arch.name,
        confidencePct: Math.round(sim * 100),
        targetTab: arch.targetTab,
        playbook: arch.playbook
      };
    }).sort(function (a, b) { return b.confidencePct - a.confidencePct; });

    var anomalyCount = stationRisks.filter(function (s) { return s.isAnomaly; }).length + spcAlerts.length;
    var estAnnualRecovery = dmgRes && dmgRes.base ? Math.round(dmgRes.base.annualizedExposure * 0.45) : 0;

    return {
      stationRisks: stationRisks,
      spcAlerts: spcAlerts,
      demandRegression: demandReg,
      primaryPattern: scoredArchetypes[0],
      allPatterns: scoredArchetypes,
      anomalyCount: anomalyCount,
      estAnnualRecovery: estAnnualRecovery,
      featureVector: {
        availLoss: availLoss,
        perfLoss: perfLoss,
        qualLoss: qualLoss,
        bnOverload: bnOverload,
        wipDaysNorm: wipDaysNorm,
        cpkRisk: cpkRisk,
        fmeaRisk: fmeaRisk
      }
    };
  }

  global.LineDiagML = {
    scoreStationRisks: scoreStationRisks,
    detectSpcAnomalies: detectSpcAnomalies,
    computeDemandRegression: computeDemandRegression,
    runMLDiagnostics: runMLDiagnostics
  };
})(typeof window !== 'undefined' ? window : globalThis);
