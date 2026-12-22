(function (global) {
  'use strict';

  function num(val, fallback) {
    var n = Number(val);
    return Number.isFinite(n) ? n : (fallback === undefined ? 0 : fallback);
  }

  function hasValue(val) {
    return val !== undefined && val !== null && val !== '' && Number.isFinite(Number(val));
  }

  function parsePreds(rawPreds) {
    if (Array.isArray(rawPreds)) {
      return rawPreds.map(function (p) { return String(p).trim(); }).filter(Boolean);
    }
    if (typeof rawPreds === 'string') {
      return rawPreds.split(',').map(function (p) { return p.trim(); }).filter(Boolean);
    }
    return [];
  }

  function getCalcFallback() {
    return global.LineDiagCalc || null;
  }

  // Fallback RPW only if calculations.js was not loaded beforehand;
  // normally LineDiagCalc.computeRPW is always present.
  function runRPW(tasksOrObj, taktSecArg) {
    var calc = getCalcFallback();
    if (calc && typeof calc.computeRPW === 'function') {
      return calc.computeRPW(tasksOrObj, taktSecArg);
    }
    return { valid: false, stations: [], rpwList: [], sortedTasks: [], hasOverTaktTasks: false, overTaktTasks: [] };
  }

  // -------------------------------------------------------------------------
  // R1 — Stopwatch & Element-Lap Helpers
  // -------------------------------------------------------------------------
  function normalizeLaps(laps) {
    if (!Array.isArray(laps) || laps.length === 0) return [];
    var out = [];
    for (var i = 0; i < laps.length; i++) {
      var lap = laps[i];
      if (!lap || typeof lap !== 'object') continue;
      var hasMs = hasValue(lap.durationMs);
      var hasSec = hasValue(lap.durationSec);
      if (!hasMs && !hasSec) continue;
      var sec = hasMs
        ? Math.max(0, num(lap.durationMs, 0) / 1000)
        : Math.max(0, num(lap.durationSec, 0));
      var rawCat = String(lap.category || 'VA').trim().toUpperCase();
      var category = (rawCat === 'NVA' || rawCat === 'WAIT') ? rawCat : 'VA';
      var smedTag = String(lap.smedTag || 'Internal').trim().toLowerCase() === 'external'
        ? 'External'
        : 'Internal';
      var elementName = String(lap.elementName || '').trim() || ('Element ' + (out.length + 1));
      var stationName = lap.stationName != null ? String(lap.stationName).trim() : '';
      out.push({
        id: lap.id != null ? String(lap.id).trim() : ('lap-' + (out.length + 1)),
        index: hasValue(lap.index) ? num(lap.index, out.length + 1) : (out.length + 1),
        elementName: elementName,
        stationName: stationName,
        sec: sec,
        min: sec / 60,
        category: category,
        smedTag: smedTag,
        preds: lap.preds,
        notes: lap.notes != null ? String(lap.notes) : ''
      });
    }
    return out;
  }

  function groupLapsByElement(normLaps) {
    var groups = [];
    var map = {};
    for (var i = 0; i < normLaps.length; i++) {
      var lap = normLaps[i];
      var key = lap.elementName.toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(map, key)) {
        map[key] = {
          key: key,
          elementName: lap.elementName,
          stationName: lap.stationName,
          secs: [],
          category: lap.category,
          smedTag: lap.smedTag,
          laps: []
        };
        groups.push(map[key]);
      }
      map[key].secs.push(lap.sec);
      map[key].laps.push(lap);
    }
    return groups;
  }

  function computeLapStatistics(laps) {
    var normLaps = normalizeLaps(laps);
    if (normLaps.length === 0) {
      return { valid: false, lapCount: 0, totalSec: 0, totalMin: 0, elementSummary: [] };
    }

    var n = normLaps.length;
    var totalSec = 0;
    var minSec = Infinity;
    var maxSec = -Infinity;
    var vaSec = 0;
    var nvaSec = 0;
    var waitSec = 0;
    var internalMin = 0;
    var externalMin = 0;

    for (var i = 0; i < n; i++) {
      var lap = normLaps[i];
      totalSec += lap.sec;
      if (lap.sec < minSec) minSec = lap.sec;
      if (lap.sec > maxSec) maxSec = lap.sec;
      if (lap.category === 'VA') vaSec += lap.sec;
      else if (lap.category === 'NVA') nvaSec += lap.sec;
      else waitSec += lap.sec;

      if (lap.smedTag === 'External') externalMin += lap.min;
      else internalMin += lap.min;
    }

    var totalMin = totalSec / 60;
    var meanSec = totalSec / n;
    var ss = 0;
    for (var j = 0; j < n; j++) {
      var diff = normLaps[j].sec - meanSec;
      ss += diff * diff;
    }
    var stdSec = n >= 2 ? Math.sqrt(ss / (n - 1)) : 0;
    var cv = meanSec > 0 ? stdSec / meanSec : 0;

    var vaPct = totalSec > 0 ? (vaSec / totalSec) * 100 : 0;
    var nvaPct = totalSec > 0 ? (nvaSec / totalSec) * 100 : 0;
    var waitPct = totalSec > 0 ? (waitSec / totalSec) * 100 : 0;

    var groups = groupLapsByElement(normLaps);
    var elementSummary = groups.map(function (g) {
      var gSum = 0;
      var gMin = Infinity;
      var gMax = -Infinity;
      for (var k = 0; k < g.secs.length; k++) {
        var s = g.secs[k];
        gSum += s;
        if (s < gMin) gMin = s;
        if (s > gMax) gMax = s;
      }
      return {
        elementName: g.elementName,
        count: g.secs.length,
        totalSec: gSum,
        meanSec: gSum / g.secs.length,
        minSec: gMin,
        maxSec: gMax,
        category: g.category,
        smedTag: g.smedTag
      };
    });

    return {
      valid: true,
      lapCount: n,
      totalSec: totalSec,
      totalMin: totalMin,
      meanSec: meanSec,
      minSec: minSec,
      maxSec: maxSec,
      stdSec: stdSec,
      cv: cv,
      vaSec: vaSec,
      nvaSec: nvaSec,
      waitSec: waitSec,
      vaPct: vaPct,
      nvaPct: nvaPct,
      waitPct: waitPct,
      internalMin: internalMin,
      externalMin: externalMin,
      elementSummary: elementSummary
    };
  }

  function exportLapsToBottleneck(laps, options) {
    var normLaps = normalizeLaps(laps);
    if (normLaps.length === 0) {
      return { valid: false, stations: [], totalCycleSec: 0 };
    }
    var opts = options || {};
    var mode = opts.mode === 'sum-elements' ? 'sum-elements' : 'by-station';
    var stat = (opts.stat === 'max' || opts.stat === 'sum') ? opts.stat : 'mean';
    var roundSec = opts.roundSec !== false;

    function formatCycleSec(val) {
      if (roundSec) return Math.max(1, Math.round(val));
      return Math.max(0.1, Number(val.toFixed(2)));
    }

    if (mode === 'sum-elements') {
      var elGroups = groupLapsByElement(normLaps);
      var sumSec = 0;
      for (var i = 0; i < elGroups.length; i++) {
        var secs = elGroups[i].secs;
        var gSum = 0;
        var gMax = 0;
        for (var j = 0; j < secs.length; j++) {
          gSum += secs[j];
          if (secs[j] > gMax) gMax = secs[j];
        }
        if (stat === 'sum') sumSec += gSum;
        else if (stat === 'max') sumSec += gMax;
        else sumSec += gSum / secs.length;
      }
      var cSec = formatCycleSec(sumSec);
      var stName = (opts.stationName && String(opts.stationName).trim()) || 'Timed Station';
      return {
        valid: true,
        stations: [{
          name: stName,
          cycleSec: cSec,
          cycleMin: sumSec / 60,
          sampleCount: normLaps.length
        }],
        totalCycleSec: cSec
      };
    }

    // 'by-station' (default)
    var stGroups = [];
    var stMap = {};
    for (var k = 0; k < normLaps.length; k++) {
      var lap = normLaps[k];
      var name = lap.stationName || lap.elementName;
      var key = name.toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(stMap, key)) {
        stMap[key] = { name: name, secs: [] };
        stGroups.push(stMap[key]);
      }
      stMap[key].secs.push(lap.sec);
    }

    var stations = [];
    var totalCycleSec = 0;
    for (var m = 0; m < stGroups.length; m++) {
      var grp = stGroups[m];
      var sSum = 0;
      var sMax = 0;
      for (var r = 0; r < grp.secs.length; r++) {
        sSum += grp.secs[r];
        if (grp.secs[r] > sMax) sMax = grp.secs[r];
      }
      var val = stat === 'sum' ? sSum : (stat === 'max' ? sMax : sSum / grp.secs.length);
      var cycleSec = formatCycleSec(val);
      totalCycleSec += cycleSec;
      stations.push({
        name: grp.name,
        cycleSec: cycleSec,
        cycleMin: val / 60,
        sampleCount: grp.secs.length
      });
    }

    return {
      valid: true,
      stations: stations,
      totalCycleSec: totalCycleSec
    };
  }

  function exportLapsToRPW(laps, options) {
    var normLaps = normalizeLaps(laps);
    if (normLaps.length === 0) {
      return { valid: false, tasks: [] };
    }
    var opts = options || {};
    var sequentialPreds = opts.sequentialPreds !== false;
    var groups = groupLapsByElement(normLaps);

    var tokenToId = {};
    var assignedIds = [];

    for (var i = 0; i < groups.length; i++) {
      var tId = 'T' + (i + 1);
      assignedIds.push(tId);
      tokenToId[tId.toLowerCase()] = tId;
      tokenToId[groups[i].elementName.trim().toLowerCase()] = tId;
      for (var j = 0; j < groups[i].laps.length; j++) {
        var rawId = groups[i].laps[j].id;
        if (rawId) {
          tokenToId[rawId.toLowerCase()] = tId;
        }
      }
    }

    var tasks = [];
    for (var k = 0; k < groups.length; k++) {
      var g = groups[k];
      var taskId = assignedIds[k];
      var sumSec = 0;
      for (var r = 0; r < g.secs.length; r++) sumSec += g.secs[r];
      var meanSec = sumSec / g.secs.length;
      var time = Math.max(0.1, Number(meanSec.toFixed(2)));

      // Determine whether explicit preds were provided on any lap in this element group
      var hasExplicitPreds = false;
      var rawPredTokens = [];
      for (var l = 0; l < g.laps.length; l++) {
        var pVal = g.laps[l].preds;
        if (Array.isArray(pVal)) {
          hasExplicitPreds = true;
          for (var x = 0; x < pVal.length; x++) {
            var tok = String(pVal[x]).trim();
            if (tok) rawPredTokens.push(tok);
          }
        } else if (typeof pVal === 'string' && pVal.trim() !== '') {
          hasExplicitPreds = true;
          var parts = pVal.split(',');
          for (var y = 0; y < parts.length; y++) {
            var pt = parts[y].trim();
            if (pt) rawPredTokens.push(pt);
          }
        }
      }

      var preds = [];
      if (hasExplicitPreds) {
        var seenPred = {};
        for (var p = 0; p < rawPredTokens.length; p++) {
          var resolved = tokenToId[rawPredTokens[p].toLowerCase()];
          if (resolved && resolved !== taskId && !seenPred[resolved]) {
            seenPred[resolved] = true;
            preds.push(resolved);
          }
        }
      } else if (sequentialPreds && k > 0) {
        preds = [assignedIds[k - 1]];
      }

      tasks.push({
        id: taskId,
        name: g.elementName,
        time: time,
        preds: preds,
        category: g.category
      });
    }

    return {
      valid: true,
      tasks: tasks
    };
  }

  function exportLapsToSMED(laps) {
    var normLaps = normalizeLaps(laps);
    if (normLaps.length === 0) {
      return { valid: false, tasks: [], totalBeforeMin: 0, internalMin: 0, externalMin: 0 };
    }
    var groups = groupLapsByElement(normLaps);
    var tasks = [];
    var totalBeforeMin = 0;
    var internalMin = 0;
    var externalMin = 0;

    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      var sumSec = 0;
      for (var j = 0; j < g.secs.length; j++) sumSec += g.secs[j];
      var meanSec = sumSec / g.secs.length;
      var minutes = Number((meanSec / 60).toFixed(4));
      totalBeforeMin += minutes;
      if (g.smedTag === 'External') externalMin += minutes;
      else internalMin += minutes;

      tasks.push({
        name: g.elementName,
        minutes: minutes,
        tag: g.smedTag
      });
    }

    return {
      valid: true,
      tasks: tasks,
      totalBeforeMin: totalBeforeMin,
      internalMin: internalMin,
      externalMin: externalMin
    };
  }

  // -------------------------------------------------------------------------
  // R2 — Yamazumi Evaluation, Mixed-Model, Exact Branch-and-Bound, & FJSP
  // -------------------------------------------------------------------------
  function evaluateStationBalance(stations, taktSec) {
    var takt = num(taktSec, 0);
    if (!Array.isArray(stations) || stations.length === 0 || takt <= 0) {
      return {
        valid: false,
        taktSec: takt,
        totalWork: 0,
        nMin: 0,
        nActual: 0,
        efficiency: 0,
        balanceDelay: 1,
        smoothnessIndex: 0,
        isPrecedenceValid: false,
        precedenceViolations: [],
        stations: []
      };
    }

    var taskStationIdx = {};
    var taskStationLabel = {};
    var mappedAll = [];

    for (var sIdx = 0; sIdx < stations.length; sIdx++) {
      var st = stations[sIdx] || {};
      var rawTasks = Array.isArray(st.tasks) ? st.tasks : [];
      var stLabel = hasValue(st.index) ? num(st.index, sIdx + 1) : (sIdx + 1);
      var normStTasks = [];
      var load = 0;

      for (var tIdx = 0; tIdx < rawTasks.length; tIdx++) {
        var t = rawTasks[tIdx];
        if (!t || t.id == null) continue;
        var tid = String(t.id).trim();
        if (!tid) continue;
        var time = Math.max(0, num(t.time, 0));
        var preds = parsePreds(t.preds);
        load += time;
        taskStationIdx[tid] = sIdx;
        taskStationLabel[tid] = stLabel;
        normStTasks.push({
          id: tid,
          name: t.name != null ? String(t.name) : undefined,
          time: time,
          preds: preds
        });
      }

      if (normStTasks.length > 0) {
        mappedAll.push({
          sIdx: sIdx,
          index: stLabel,
          tasks: normStTasks,
          load: load,
          idle: Math.max(0, takt - load),
          overTakt: load > takt + 1e-9
        });
      }
    }

    if (mappedAll.length === 0) {
      return {
        valid: false,
        taktSec: takt,
        totalWork: 0,
        nMin: 0,
        nActual: 0,
        efficiency: 0,
        balanceDelay: 1,
        smoothnessIndex: 0,
        isPrecedenceValid: false,
        precedenceViolations: [],
        stations: []
      };
    }

    var precedenceViolations = [];
    for (var i = 0; i < mappedAll.length; i++) {
      var stEntry = mappedAll[i];
      for (var j = 0; j < stEntry.tasks.length; j++) {
        var u = stEntry.tasks[j];
        for (var p = 0; p < u.preds.length; p++) {
          var predId = u.preds[p];
          if (Object.prototype.hasOwnProperty.call(taskStationIdx, predId)) {
            if (taskStationIdx[predId] > stEntry.sIdx) {
              precedenceViolations.push({
                taskId: u.id,
                predId: predId,
                taskStation: stEntry.index,
                predStation: taskStationLabel[predId]
              });
            }
          }
        }
      }
    }

    var totalWork = 0;
    var maxLoad = 0;
    for (var k = 0; k < mappedAll.length; k++) {
      totalWork += mappedAll[k].load;
      if (mappedAll[k].load > maxLoad) maxLoad = mappedAll[k].load;
    }

    var nActual = mappedAll.length;
    var nMin = Math.ceil(totalWork / takt - 1e-9);
    var effDenom = nActual * Math.max(takt, maxLoad);
    var efficiency = effDenom > 0 ? totalWork / effDenom : 0;
    var balanceDelay = 1 - efficiency;

    var siSum = 0;
    for (var m = 0; m < mappedAll.length; m++) {
      siSum += Math.pow(maxLoad - mappedAll[m].load, 2);
    }
    var smoothnessIndex = Math.sqrt(siSum);

    var outStations = mappedAll.map(function (st) {
      return {
        index: st.index,
        tasks: st.tasks,
        load: st.load,
        idle: st.idle,
        overTakt: st.overTakt
      };
    });

    return {
      valid: true,
      taktSec: takt,
      totalWork: totalWork,
      nMin: nMin,
      nActual: nActual,
      efficiency: efficiency,
      balanceDelay: balanceDelay,
      smoothnessIndex: smoothnessIndex,
      isPrecedenceValid: precedenceViolations.length === 0,
      precedenceViolations: precedenceViolations,
      stations: outStations
    };
  }

  function computeMixedModelBalance(input) {
    var modelsRaw = Array.isArray(input && input.models) ? input.models : [];
    var tasksRaw = Array.isArray(input && input.tasks) ? input.tasks : [];
    var taktSec = num(input && input.taktSec, 0);

    if (modelsRaw.length === 0 || tasksRaw.length === 0 || taktSec <= 0) {
      return {
        valid: false,
        taktSec: taktSec,
        models: [],
        totalDemand: 0,
        rpwWeighted: null,
        stations: [],
        peakModelLoad: 0,
        hasModelOverload: false
      };
    }

    var totalDemand = 0;
    var models = modelsRaw.map(function (m, idx) {
      var d = Math.max(0, num(m && m.demand, 0));
      totalDemand += d;
      return {
        name: String((m && m.name) || ('Model ' + (idx + 1))).trim(),
        demand: d,
        share: 0
      };
    });

    if (totalDemand <= 0) {
      return {
        valid: false,
        taktSec: taktSec,
        models: models,
        totalDemand: 0,
        rpwWeighted: null,
        stations: [],
        peakModelLoad: 0,
        hasModelOverload: false
      };
    }

    for (var mIdx = 0; mIdx < models.length; mIdx++) {
      models[mIdx].share = models[mIdx].demand / totalDemand;
    }

    var taskTimesByModel = {};
    var weightedTasks = tasksRaw.map(function (t, idx) {
      var id = String(t && t.id != null ? t.id : ('T' + (idx + 1))).trim();
      var byModel = (t && t.timesByModel) || {};
      var cleanedByModel = {};
      var weightedTime = 0;
      for (var i = 0; i < models.length; i++) {
        var mName = models[i].name;
        var mt = Math.max(0, num(byModel[mName], 0));
        cleanedByModel[mName] = mt;
        weightedTime += models[i].share * mt;
      }
      taskTimesByModel[id] = cleanedByModel;
      return {
        id: id,
        preds: parsePreds(t && t.preds),
        time: Math.max(0.0001, weightedTime)
      };
    });

    var rpwWeighted = runRPW(weightedTasks, taktSec);
    if (!rpwWeighted.valid) {
      return {
        valid: false,
        taktSec: taktSec,
        models: models,
        totalDemand: totalDemand,
        rpwWeighted: rpwWeighted,
        stations: [],
        peakModelLoad: 0,
        hasModelOverload: false
      };
    }

    var peakModelLoad = 0;
    var hasModelOverload = false;

    var stations = rpwWeighted.stations.map(function (st) {
      var modelLoads = {};
      var stPeak = 0;
      var overTaktModels = [];

      for (var i = 0; i < models.length; i++) {
        var mName = models[i].name;
        var load = 0;
        for (var j = 0; j < st.tasks.length; j++) {
          var tid = st.tasks[j].id;
          load += (taskTimesByModel[tid] && taskTimesByModel[tid][mName]) || 0;
        }
        modelLoads[mName] = load;
        if (load > stPeak) stPeak = load;
        if (load > taktSec + 1e-9) overTaktModels.push(mName);
      }

      if (stPeak > peakModelLoad) peakModelLoad = stPeak;
      if (overTaktModels.length > 0) hasModelOverload = true;

      return {
        index: st.index,
        tasks: st.tasks,
        load: st.load,
        idle: st.idle,
        overTakt: st.overTakt,
        modelLoads: modelLoads,
        peakModelLoad: stPeak,
        overTaktModels: overTaktModels,
        hasOverload: overTaktModels.length > 0
      };
    });

    return {
      valid: true,
      taktSec: taktSec,
      models: models,
      totalDemand: totalDemand,
      rpwWeighted: rpwWeighted,
      stations: stations,
      peakModelLoad: peakModelLoad,
      hasModelOverload: hasModelOverload
    };
  }

  function computeExactLineBalance(tasksOrObj, taktSecArg, options) {
    var tasks;
    var taktSec;
    if (Array.isArray(tasksOrObj)) {
      tasks = tasksOrObj;
      taktSec = num(taktSecArg, 0);
    } else {
      tasks = (tasksOrObj && tasksOrObj.tasks) || [];
      taktSec = num(tasksOrObj && tasksOrObj.taktSec, 0);
    }

    var opts = options || {};
    var maxNodes = Math.max(1, Math.round(num(opts.maxNodes, 150000)));

    if (!tasks.length || taktSec <= 0) {
      return {
        valid: false,
        stations: [],
        rpwList: [],
        sortedTasks: [],
        hasOverTaktTasks: false,
        overTaktTasks: [],
        isExact: true,
        nodesVisited: 0
      };
    }

    var rpw = runRPW(tasks, taktSec);
    if (!rpw.valid) {
      return {
        valid: false,
        stations: [],
        rpwList: [],
        sortedTasks: [],
        hasOverTaktTasks: false,
        overTaktTasks: [],
        isExact: true,
        nodesVisited: 0
      };
    }

    // Use sortedTasks (which is descending RPW -> valid topological order for any DAG)
    var ordered = rpw.sortedTasks;
    var n = ordered.length;

    // Verify all tasks assigned by RPW (checks for cycles)
    var rpwAssignedCount = 0;
    for (var rs = 0; rs < rpw.stations.length; rs++) {
      rpwAssignedCount += rpw.stations[rs].tasks.length;
    }
    if (rpwAssignedCount < n) {
      return Object.assign({}, rpw, { isExact: false, nodesVisited: 0 });
    }

    var idxById = {};
    for (var i = 0; i < n; i++) {
      idxById[ordered[i].id] = i;
    }

    var times = new Array(n);
    var isOverTakt = new Array(n);
    var succs = new Array(n);
    var baseInDeg = new Array(n);
    var totalNormalWork = 0;
    var totalOverTaktCount = 0;

    for (var u = 0; u < n; u++) {
      times[u] = ordered[u].time;
      isOverTakt[u] = times[u] > taktSec + 1e-9;
      if (isOverTakt[u]) totalOverTaktCount += 1;
      else totalNormalWork += times[u];
      succs[u] = [];
      baseInDeg[u] = 0;
    }

    for (var v = 0; v < n; v++) {
      var seenP = {};
      var pList = ordered[v].preds;
      for (var p = 0; p < pList.length; p++) {
        var pid = pList[p];
        if (Object.prototype.hasOwnProperty.call(idxById, pid) && !seenP[pid]) {
          var pIdx = idxById[pid];
          if (pIdx !== v) {
            seenP[pid] = true;
            succs[pIdx].push(v);
            baseInDeg[v] += 1;
          }
        }
      }
    }

    // Best solution tracking (initialized from RPW upper bound)
    var bestStationCount = rpw.nActual;
    var bestSmoothness = rpw.smoothnessIndex;
    var bestStations = rpw.stations.map(function (st) {
      return st.tasks.map(function (t) { return idxById[t.id]; });
    });

    var nMin = Math.ceil(rpw.totalWork / taktSec - 1e-9);
    var nodesVisited = 0;
    var budgetExceeded = false;

    var assigned = new Array(n);
    var inDeg = baseInDeg.slice();
    for (var z = 0; z < n; z++) assigned[z] = false;

    var closedStations = []; // array of arrays of task indices
    var currentStation = [];
    var currentLoad = 0;
    var assignedCount = 0;
    var remNormalWork = totalNormalWork;
    var remOverTaktCount = totalOverTaktCount;

    function computeSmoothnessFor(stationList) {
      var loads = new Array(stationList.length);
      var maxL = 0;
      for (var s = 0; s < stationList.length; s++) {
        var l = 0;
        var st = stationList[s];
        for (var k = 0; k < st.length; k++) l += times[st[k]];
        loads[s] = l;
        if (l > maxL) maxL = l;
      }
      var si = 0;
      for (var s2 = 0; s2 < loads.length; s2++) {
        var d = maxL - loads[s2];
        si += d * d;
      }
      return Math.sqrt(si);
    }

    function dfs(lastIdxInCurrent) {
      if (budgetExceeded) return;
      nodesVisited += 1;
      if (nodesVisited >= maxNodes) {
        budgetExceeded = true;
        return;
      }

      if (assignedCount === n) {
        var finalStations = closedStations.map(function (st) { return st.slice(); });
        if (currentStation.length > 0) {
          finalStations.push(currentStation.slice());
        }
        var count = finalStations.length;
        var si = computeSmoothnessFor(finalStations);
        if (count < bestStationCount || (count === bestStationCount && si < bestSmoothness - 1e-9)) {
          bestStationCount = count;
          bestSmoothness = si;
          bestStations = finalStations;
        }
        return;
      }

      var lb = closedStations.length +
        Math.ceil((currentLoad + remNormalWork) / taktSec - 1e-9) +
        remOverTaktCount;
      // Strict > so equal-station branches continue to optimize smoothnessIndex
      if (lb > bestStationCount) return;

      // Early exit if already provably optimal on both stations and zero smoothness
      if (bestStationCount === nMin && bestSmoothness <= 1e-9) return;

      var remainingCap = taktSec - currentLoad;

      // 1. Try assigning ready tasks to the current station in topological index order
      for (var i = lastIdxInCurrent + 1; i < n; i++) {
        if (assigned[i] || inDeg[i] !== 0) continue;

        if (isOverTakt[i]) {
          // Over-takt tasks require a dedicated empty station
          if (currentStation.length === 0) {
            assigned[i] = true;
            assignedCount += 1;
            remOverTaktCount -= 1;
            for (var s1 = 0; s1 < succs[i].length; s1++) inDeg[succs[i][s1]] -= 1;
            closedStations.push([i]);

            dfs(-1);

            closedStations.pop();
            for (var s2 = 0; s2 < succs[i].length; s2++) inDeg[succs[i][s2]] += 1;
            remOverTaktCount += 1;
            assignedCount -= 1;
            assigned[i] = false;
            if (budgetExceeded) return;
          }
          continue;
        }

        if (times[i] <= remainingCap + 1e-9) {
          assigned[i] = true;
          assignedCount += 1;
          remNormalWork -= times[i];
          for (var s3 = 0; s3 < succs[i].length; s3++) inDeg[succs[i][s3]] -= 1;
          currentStation.push(i);
          currentLoad += times[i];

          dfs(i);

          currentLoad -= times[i];
          currentStation.pop();
          for (var s4 = 0; s4 < succs[i].length; s4++) inDeg[succs[i][s4]] += 1;
          remNormalWork += times[i];
          assignedCount -= 1;
          assigned[i] = false;
          if (budgetExceeded) return;
        }
      }

      // 2. If current station is non-empty, try closing it and opening a new station
      if (currentStation.length > 0) {
        var closeLb = (closedStations.length + 1) +
          Math.ceil(remNormalWork / taktSec - 1e-9) +
          remOverTaktCount;
        if (closeLb <= bestStationCount) {
          var savedCurrent = currentStation;
          var savedLoad = currentLoad;
          closedStations.push(savedCurrent.slice());
          currentStation = [];
          currentLoad = 0;

          dfs(-1);

          currentStation = savedCurrent;
          currentLoad = savedLoad;
          closedStations.pop();
        }
      }
    }

    dfs(-1);

    // Build final station objects matching computeRPW shape
    var stations = bestStations.map(function (stIndices, idx) {
      var stTasks = stIndices.map(function (tIdx) { return ordered[tIdx]; });
      var load = 0;
      for (var k = 0; k < stTasks.length; k++) load += stTasks[k].time;
      return {
        index: idx + 1,
        tasks: stTasks,
        load: load,
        idle: Math.max(0, taktSec - load),
        overTakt: load > taktSec + 1e-9
      };
    });

    var totalWork = rpw.totalWork;
    var nActual = stations.length;
    var maxLoad = stations.reduce(function (mx, st) { return Math.max(mx, st.load); }, 0);
    var effDenom = nActual * Math.max(taktSec, maxLoad);
    var efficiency = effDenom > 0 ? totalWork / effDenom : 0;
    var balanceDelay = 1 - efficiency;
    var siSum = stations.reduce(function (s, st) { return s + Math.pow(maxLoad - st.load, 2); }, 0);
    var smoothnessIndex = Math.sqrt(siSum);

    return {
      valid: true,
      taktSec: taktSec,
      totalWork: totalWork,
      nMin: rpw.nMin,
      nActual: nActual,
      efficiency: efficiency,
      balanceDelay: balanceDelay,
      smoothnessIndex: smoothnessIndex,
      rpwList: rpw.rpwList,
      sortedTasks: rpw.sortedTasks,
      stations: stations,
      hasOverTaktTasks: rpw.hasOverTaktTasks,
      overTaktTasks: rpw.overTaktTasks,
      isExact: !budgetExceeded,
      nodesVisited: nodesVisited
    };
  }

  function compareExactVsRPW(tasksOrObj, taktSecArg) {
    var rpw = runRPW(tasksOrObj, taktSecArg);
    var exact = computeExactLineBalance(tasksOrObj, taktSecArg);

    if (!rpw.valid || !exact.valid) {
      return {
        valid: false,
        rpw: rpw,
        exact: exact,
        stationDelta: 0,
        efficiencyGainPct: 0,
        delayReductionPct: 0,
        smoothnessDelta: 0,
        exactImproved: false
      };
    }

    var exactImproved = exact.nActual < rpw.nActual ||
      (exact.nActual === rpw.nActual && exact.smoothnessIndex < rpw.smoothnessIndex - 1e-6);

    return {
      valid: true,
      rpw: rpw,
      exact: exact,
      stationDelta: rpw.nActual - exact.nActual,
      efficiencyGainPct: (exact.efficiency - rpw.efficiency) * 100,
      delayReductionPct: (rpw.balanceDelay - exact.balanceDelay) * 100,
      smoothnessDelta: rpw.smoothnessIndex - exact.smoothnessIndex,
      exactImproved: exactImproved
    };
  }

  function computeFJSP(input) {
    if (!input || !Array.isArray(input.machines) || input.machines.length === 0) {
      return { valid: false, error: 'At least one machine is required.' };
    }
    if (!Array.isArray(input.jobs) || input.jobs.length === 0) {
      return { valid: false, error: 'At least one job is required.' };
    }

    var machines = [];
    var machineSet = {};
    for (var m = 0; m < input.machines.length; m++) {
      var mName = String(input.machines[m] || '').trim();
      if (!mName) {
        return { valid: false, error: 'Machine names cannot be empty.' };
      }
      if (!Object.prototype.hasOwnProperty.call(machineSet, mName)) {
        machineSet[mName] = true;
        machines.push(mName);
      }
    }

    var setupMatrices = input.setupMatrices || {};
    if (setupMatrices && typeof setupMatrices === 'object') {
      var sMachines = Object.keys(setupMatrices);
      for (var sm = 0; sm < sMachines.length; sm++) {
        var mat = setupMatrices[sMachines[sm]];
        if (!mat || typeof mat !== 'object') continue;
        var fromKeys = Object.keys(mat);
        for (var fk = 0; fk < fromKeys.length; fk++) {
          var row = mat[fromKeys[fk]];
          if (!row || typeof row !== 'object') continue;
          var toKeys = Object.keys(row);
          for (var tk = 0; tk < toKeys.length; tk++) {
            var sv = Number(row[toKeys[tk]]);
            if (!Number.isFinite(sv) || sv < 0) {
              return { valid: false, error: 'Setup matrix times must be non-negative finite numbers.' };
            }
          }
        }
      }
    }

    var normJobs = [];
    var totalOps = 0;
    for (var j = 0; j < input.jobs.length; j++) {
      var job = input.jobs[j];
      if (!job || !Array.isArray(job.operations) || job.operations.length === 0) {
        return { valid: false, error: 'Every job must contain at least one operation.' };
      }
      var jobId = String(job.id != null ? job.id : ('J' + (j + 1))).trim();
      var jobFamily = job.family != null && String(job.family).trim() !== '' ? String(job.family).trim() : null;
      var due = hasValue(job.due) ? num(job.due, Infinity) : Infinity;

      var ops = [];
      for (var o = 0; o < job.operations.length; o++) {
        var op = job.operations[o];
        if (!op || !Array.isArray(op.eligibleMachines) || op.eligibleMachines.length === 0) {
          return { valid: false, error: 'Every operation must have at least one eligible machine.' };
        }
        var opId = String(op.opId != null ? op.opId : (jobId + '-Op' + (o + 1))).trim();
        var opFamily = (op.family != null && String(op.family).trim() !== '')
          ? String(op.family).trim()
          : (jobFamily || jobId);

        var elig = [];
        var minProc = Infinity;
        for (var e = 0; e < op.eligibleMachines.length; e++) {
          var em = op.eligibleMachines[e];
          var emName = em && em.machine != null ? String(em.machine).trim() : '';
          if (!emName || !Object.prototype.hasOwnProperty.call(machineSet, emName)) {
            return { valid: false, error: 'Unknown machine "' + emName + '" on operation "' + opId + '".' };
          }
          if (!hasValue(em.procTime) || Number(em.procTime) < 0) {
            return { valid: false, error: 'Operation "' + opId + '" has invalid or negative processing time.' };
          }
          var pt = Number(em.procTime);
          if (pt < minProc) minProc = pt;
          elig.push({ machine: emName, procTime: pt });
        }

        ops.push({
          opId: opId,
          family: opFamily,
          eligibleMachines: elig,
          minProcTime: minProc
        });
        totalOps += 1;
      }

      normJobs.push({
        index: j,
        id: jobId,
        family: jobFamily,
        due: due,
        operations: ops
      });
    }

    function lookupSetup(machine, fromFamily, toFamily) {
      var mat = setupMatrices[machine];
      if (!mat) return 0;
      var fromKey = fromFamily === null || fromFamily === undefined ? '__init__' : fromFamily;
      var row = mat[fromKey];
      if (row && hasValue(row[toFamily])) {
        return Math.max(0, Number(row[toFamily]));
      }
      return 0;
    }

    function runRule(ruleName) {
      var machineReady = {};
      var lastFamily = {};
      for (var mIdx = 0; mIdx < machines.length; mIdx++) {
        machineReady[machines[mIdx]] = 0;
        lastFamily[machines[mIdx]] = null;
      }

      var jobNextOp = new Array(normJobs.length);
      var jobReadyTime = new Array(normJobs.length);
      var jobCompletion = new Array(normJobs.length);
      for (var jj = 0; jj < normJobs.length; jj++) {
        jobNextOp[jj] = 0;
        jobReadyTime[jj] = 0;
        jobCompletion[jj] = 0;
      }

      var schedule = [];
      var scheduledOps = 0;

      function remainingWork(jIdx) {
        var sum = 0;
        var ops = normJobs[jIdx].operations;
        for (var k = jobNextOp[jIdx]; k < ops.length; k++) {
          sum += ops[k].minProcTime;
        }
        return sum;
      }

      while (scheduledOps < totalOps) {
        var bestOverall = null;
        var readyOps = [];

        for (var jIdx = 0; jIdx < normJobs.length; jIdx++) {
          var opIdx = jobNextOp[jIdx];
          if (opIdx >= normJobs[jIdx].operations.length) continue;
          var op = normJobs[jIdx].operations[opIdx];
          readyOps.push({ jIdx: jIdx, op: op });

          for (var eIdx = 0; eIdx < op.eligibleMachines.length; eIdx++) {
            var em = op.eligibleMachines[eIdx];
            var mName = em.machine;
            var sTime = lookupSetup(mName, lastFamily[mName], op.family);
            var sStart = machineReady[mName];
            var sEnd = sStart + sTime;
            var pStart = Math.max(sEnd, jobReadyTime[jIdx]);
            var pEnd = pStart + em.procTime;

            if (!bestOverall || pEnd < bestOverall.procEnd - 1e-12) {
              bestOverall = {
                jIdx: jIdx,
                op: op,
                machine: mName,
                setupTime: sTime,
                setupStart: sStart,
                setupEnd: sEnd,
                procStart: pStart,
                procEnd: pEnd,
                procTime: em.procTime
              };
            }
          }
        }

        var mStar = bestOverall.machine;
        var minProcEnd = bestOverall.procEnd;

        // Conflict set C: all ready operations eligible on m* with procStart(op, m*) < procEnd*
        var conflictSet = [];
        for (var rIdx = 0; rIdx < readyOps.length; rIdx++) {
          var ro = readyOps[rIdx];
          var matchEm = null;
          for (var ee = 0; ee < ro.op.eligibleMachines.length; ee++) {
            if (ro.op.eligibleMachines[ee].machine === mStar) {
              matchEm = ro.op.eligibleMachines[ee];
              break;
            }
          }
          if (!matchEm) continue;

          var sTimeC = lookupSetup(mStar, lastFamily[mStar], ro.op.family);
          var sStartC = machineReady[mStar];
          var sEndC = sStartC + sTimeC;
          var pStartC = Math.max(sEndC, jobReadyTime[ro.jIdx]);
          var pEndC = pStartC + matchEm.procTime;

          if (pStartC < minProcEnd - 1e-12) {
            conflictSet.push({
              jIdx: ro.jIdx,
              op: ro.op,
              machine: mStar,
              setupTime: sTimeC,
              setupStart: sStartC,
              setupEnd: sEndC,
              procStart: pStartC,
              procEnd: pEndC,
              procTime: matchEm.procTime,
              due: normJobs[ro.jIdx].due,
              remWork: remainingWork(ro.jIdx),
              jobReady: jobReadyTime[ro.jIdx]
            });
          }
        }

        // Guard for zero-duration operations where pStart == minProcEnd
        if (conflictSet.length === 0) {
          conflictSet.push({
            jIdx: bestOverall.jIdx,
            op: bestOverall.op,
            machine: mStar,
            setupTime: bestOverall.setupTime,
            setupStart: bestOverall.setupStart,
            setupEnd: bestOverall.setupEnd,
            procStart: bestOverall.procStart,
            procEnd: bestOverall.procEnd,
            procTime: bestOverall.procTime,
            due: normJobs[bestOverall.jIdx].due,
            remWork: remainingWork(bestOverall.jIdx),
            jobReady: jobReadyTime[bestOverall.jIdx]
          });
        }

        conflictSet.sort(function (a, b) {
          var prioDiff = 0;
          if (ruleName === 'SPT') {
            prioDiff = a.procTime - b.procTime;
          } else if (ruleName === 'EDD') {
            if (a.due !== b.due) {
              if (!Number.isFinite(a.due)) return 1;
              if (!Number.isFinite(b.due)) return -1;
              prioDiff = a.due - b.due;
            }
          } else if (ruleName === 'MWR') {
            prioDiff = b.remWork - a.remWork;
          } else {
            // FIFO
            prioDiff = a.jobReady - b.jobReady;
          }
          if (Math.abs(prioDiff) > 1e-12) return prioDiff;
          if (Math.abs(a.procEnd - b.procEnd) > 1e-12) return a.procEnd - b.procEnd;
          if (Math.abs(a.procStart - b.procStart) > 1e-12) return a.procStart - b.procStart;
          return a.jIdx - b.jIdx;
        });

        var chosen = conflictSet[0];
        schedule.push({
          jobId: normJobs[chosen.jIdx].id,
          opId: chosen.op.opId,
          family: chosen.op.family,
          machine: chosen.machine,
          setupStart: chosen.setupStart,
          setupEnd: chosen.setupEnd,
          procStart: chosen.procStart,
          procEnd: chosen.procEnd,
          setupTime: chosen.setupTime,
          procTime: chosen.procTime
        });

        machineReady[chosen.machine] = chosen.procEnd;
        lastFamily[chosen.machine] = chosen.op.family;
        jobReadyTime[chosen.jIdx] = chosen.procEnd;
        jobCompletion[chosen.jIdx] = chosen.procEnd;
        jobNextOp[chosen.jIdx] += 1;
        scheduledOps += 1;
      }

      var makespan = 0;
      var totalSetupTime = 0;
      var totalProcTime = 0;
      var mBusy = {};
      var mSetup = {};
      for (var mm = 0; mm < machines.length; mm++) {
        mBusy[machines[mm]] = 0;
        mSetup[machines[mm]] = 0;
      }

      for (var s = 0; s < schedule.length; s++) {
        var item = schedule[s];
        if (item.procEnd > makespan) makespan = item.procEnd;
        totalSetupTime += item.setupTime;
        totalProcTime += item.procTime;
        mBusy[item.machine] += item.procTime;
        mSetup[item.machine] += item.setupTime;
      }

      var flowSum = 0;
      var tardySum = 0;
      var tardyJobs = 0;
      for (var jj2 = 0; jj2 < normJobs.length; jj2++) {
        flowSum += jobCompletion[jj2];
        if (Number.isFinite(normJobs[jj2].due)) {
          var tardy = Math.max(0, jobCompletion[jj2] - normJobs[jj2].due);
          tardySum += tardy;
          if (tardy > 1e-9) tardyJobs += 1;
        }
      }

      var machineUtilization = machines.map(function (mId) {
        var busy = mBusy[mId];
        var setup = mSetup[mId];
        var idle = Math.max(0, makespan - busy - setup);
        return {
          machine: mId,
          busyTime: busy,
          setupTime: setup,
          idleTime: idle,
          utilPct: makespan > 0 ? ((busy + setup) / makespan) * 100 : 0,
          busyUtilPct: makespan > 0 ? (busy / makespan) * 100 : 0
        };
      });

      return {
        rule: ruleName,
        makespan: makespan,
        totalSetupTime: totalSetupTime,
        totalProcTime: totalProcTime,
        meanFlowTime: flowSum / normJobs.length,
        avgTardiness: tardySum / normJobs.length,
        tardyJobs: tardyJobs,
        machineUtilization: machineUtilization,
        schedule: schedule
      };
    }

    var RULES = ['SPT', 'EDD', 'MWR', 'FIFO'];
    var ruleResults = {};
    var comparison = [];
    for (var r = 0; r < RULES.length; r++) {
      var res = runRule(RULES[r]);
      ruleResults[RULES[r]] = res;
      comparison.push({
        rule: res.rule,
        makespan: res.makespan,
        totalSetupTime: res.totalSetupTime,
        totalProcTime: res.totalProcTime,
        meanFlowTime: res.meanFlowTime,
        avgTardiness: res.avgTardiness,
        tardyJobs: res.tardyJobs
      });
    }

    var requestedRule = String(input.rule || 'AUTO').trim().toUpperCase();
    var chosenRes;
    if (requestedRule === 'AUTO' || RULES.indexOf(requestedRule) === -1) {
      chosenRes = ruleResults[RULES[0]];
      for (var c = 1; c < RULES.length; c++) {
        var cand = ruleResults[RULES[c]];
        if (cand.makespan < chosenRes.makespan - 1e-9 ||
          (Math.abs(cand.makespan - chosenRes.makespan) <= 1e-9 &&
            cand.totalSetupTime < chosenRes.totalSetupTime - 1e-9)) {
          chosenRes = cand;
        }
      }
    } else {
      chosenRes = ruleResults[requestedRule];
    }

    return {
      valid: true,
      ruleUsed: chosenRes.rule,
      makespan: chosenRes.makespan,
      totalSetupTime: chosenRes.totalSetupTime,
      totalProcTime: chosenRes.totalProcTime,
      meanFlowTime: chosenRes.meanFlowTime,
      avgTardiness: chosenRes.avgTardiness,
      tardyJobs: chosenRes.tardyJobs,
      machineUtilization: chosenRes.machineUtilization,
      schedule: chosenRes.schedule,
      comparison: comparison
    };
  }

  // -------------------------------------------------------------------------
  // R4 — Expanded SPC (X-bar/R, X-bar/S, p, np, c, u), Capability Split, Pareto
  // -------------------------------------------------------------------------
  var SPC_CONSTANTS = {
    2:  { A2: 1.880, D3: 0,     D4: 3.267, d2: 1.128, A3: 2.659, B3: 0,     B4: 3.267, c4: 0.7979 },
    3:  { A2: 1.023, D3: 0,     D4: 2.574, d2: 1.693, A3: 1.954, B3: 0,     B4: 2.568, c4: 0.8862 },
    4:  { A2: 0.729, D3: 0,     D4: 2.282, d2: 2.059, A3: 1.628, B3: 0,     B4: 2.266, c4: 0.9213 },
    5:  { A2: 0.577, D3: 0,     D4: 2.114, d2: 2.326, A3: 1.427, B3: 0,     B4: 2.089, c4: 0.9400 },
    6:  { A2: 0.483, D3: 0,     D4: 2.004, d2: 2.534, A3: 1.287, B3: 0.030, B4: 1.970, c4: 0.9515 },
    7:  { A2: 0.419, D3: 0.076, D4: 1.924, d2: 2.704, A3: 1.182, B3: 0.118, B4: 1.882, c4: 0.9594 },
    8:  { A2: 0.373, D3: 0.136, D4: 1.864, d2: 2.847, A3: 1.099, B3: 0.185, B4: 1.815, c4: 0.9650 },
    9:  { A2: 0.337, D3: 0.184, D4: 1.816, d2: 2.970, A3: 1.032, B3: 0.239, B4: 1.761, c4: 0.9693 },
    10: { A2: 0.308, D3: 0.223, D4: 1.777, d2: 3.078, A3: 0.975, B3: 0.284, B4: 1.716, c4: 0.9727 }
  };

  function parseSubgroupsInput(raw) {
    var rows = [];
    if (typeof raw === 'string') {
      var lines = raw.split(/[\r\n;]+/);
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line) continue;
        var tokens = line.split(/[,\s]+/).filter(Boolean);
        var vals = [];
        for (var j = 0; j < tokens.length; j++) {
          var v = Number(tokens[j]);
          if (!Number.isFinite(v)) {
            return { error: 'Non-numeric token "' + tokens[j] + '" in subgroup row ' + (rows.length + 1) + '.' };
          }
          vals.push(v);
        }
        if (vals.length > 0) rows.push(vals);
      }
    } else if (Array.isArray(raw)) {
      for (var r = 0; r < raw.length; r++) {
        var row = raw[r];
        if (typeof row === 'string') {
          var subTokens = row.trim().split(/[,\s]+/).filter(Boolean);
          var subVals = [];
          for (var s = 0; s < subTokens.length; s++) {
            var sv = Number(subTokens[s]);
            if (!Number.isFinite(sv)) {
              return { error: 'Non-numeric token "' + subTokens[s] + '" in subgroup row ' + (rows.length + 1) + '.' };
            }
            subVals.push(sv);
          }
          if (subVals.length > 0) rows.push(subVals);
        } else if (Array.isArray(row)) {
          var arrVals = [];
          for (var c = 0; c < row.length; c++) {
            var av = Number(row[c]);
            if (!Number.isFinite(av)) {
              return { error: 'Non-numeric value in subgroup row ' + (rows.length + 1) + '.' };
            }
            arrVals.push(av);
          }
          if (arrVals.length > 0) rows.push(arrVals);
        }
      }
    } else {
      return { error: 'Subgroups must be provided as a 2D array or delimited string.' };
    }
    return { rows: rows };
  }

  function computeSubgroupSPC(input) {
    var parsed = parseSubgroupsInput(input && input.subgroups);
    if (parsed.error) {
      return { valid: false, error: parsed.error };
    }
    var subgroups = parsed.rows;
    if (subgroups.length < 2) {
      return { valid: false, error: 'At least 2 subgroups are required.' };
    }

    var n = subgroups[0].length;
    if (n < 2 || n > 10) {
      return { valid: false, error: 'Subgroup size n must be between 2 and 10 (got ' + n + ').' };
    }
    for (var i = 1; i < subgroups.length; i++) {
      if (subgroups[i].length !== n) {
        return { valid: false, error: 'All subgroups must have equal size n = ' + n + '.' };
      }
    }

    var chartType = String((input && input.chartType) || 'xbar-r').trim().toLowerCase() === 'xbar-s'
      ? 'xbar-s'
      : 'xbar-r';
    var consts = SPC_CONSTANTS[n];
    var k = subgroups.length;

    var subgroupMeans = [];
    var subgroupRanges = [];
    var subgroupStds = [];
    var allValues = [];

    var meanSum = 0;
    var rSum = 0;
    var sSum = 0;

    for (var g = 0; g < k; g++) {
      var row = subgroups[g];
      var sum = 0;
      var mn = Infinity;
      var mx = -Infinity;
      for (var c = 0; c < n; c++) {
        var val = row[c];
        allValues.push(val);
        sum += val;
        if (val < mn) mn = val;
        if (val > mx) mx = val;
      }
      var xBar = sum / n;
      var rng = mx - mn;
      var ss = 0;
      for (var c2 = 0; c2 < n; c2++) {
        var diff = row[c2] - xBar;
        ss += diff * diff;
      }
      var sDev = Math.sqrt(ss / (n - 1));

      subgroupMeans.push(xBar);
      subgroupRanges.push(rng);
      subgroupStds.push(sDev);
      meanSum += xBar;
      rSum += rng;
      sSum += sDev;
    }

    var grandMean = meanSum / k;
    var rBar = rSum / k;
    var sBar = sSum / k;

    var uclX, lclX, uclDisp, lclDisp, dispCenter, sigmaWithin;
    if (chartType === 'xbar-r') {
      uclX = grandMean + consts.A2 * rBar;
      lclX = grandMean - consts.A2 * rBar;
      uclDisp = consts.D4 * rBar;
      lclDisp = consts.D3 * rBar;
      dispCenter = rBar;
      sigmaWithin = rBar / consts.d2;
    } else {
      uclX = grandMean + consts.A3 * sBar;
      lclX = grandMean - consts.A3 * sBar;
      uclDisp = consts.B4 * sBar;
      lclDisp = consts.B3 * sBar;
      dispCenter = sBar;
      sigmaWithin = sBar / consts.c4;
    }

    var totalN = allValues.length;
    var ssAll = 0;
    for (var a = 0; a < totalN; a++) {
      var dAll = allValues[a] - grandMean;
      ssAll += dAll * dAll;
    }
    var sigmaOverall = totalN >= 2 ? Math.sqrt(ssAll / (totalN - 1)) : 0;

    var oocPrimary = [];
    var oocDispersion = [];
    var dispSeries = chartType === 'xbar-r' ? subgroupRanges : subgroupStds;
    for (var p = 0; p < k; p++) {
      if (subgroupMeans[p] > uclX || subgroupMeans[p] < lclX) {
        oocPrimary.push({ index: p + 1, value: subgroupMeans[p] });
      }
      if (dispSeries[p] > uclDisp || dispSeries[p] < lclDisp) {
        oocDispersion.push({ index: p + 1, value: dispSeries[p] });
      }
    }

    var hasLsl = hasValue(input && input.lsl);
    var hasUsl = hasValue(input && input.usl);
    var lslVal = hasLsl ? Number(input.lsl) : null;
    var uslVal = hasUsl ? Number(input.usl) : null;

    var cp = null;
    var cpk = null;
    var pp = null;
    var ppk = null;
    var verdict;

    if (!hasLsl || !hasUsl) {
      verdict = 'No Spec Limits';
    } else if (uslVal <= lslVal) {
      verdict = 'Invalid Spec Limits';
    } else {
      cp = sigmaWithin > 0 ? (uslVal - lslVal) / (6 * sigmaWithin) : 0;
      cpk = sigmaWithin > 0
        ? Math.min((uslVal - grandMean) / (3 * sigmaWithin), (grandMean - lslVal) / (3 * sigmaWithin))
        : 0;
      pp = sigmaOverall > 0 ? (uslVal - lslVal) / (6 * sigmaOverall) : 0;
      ppk = sigmaOverall > 0
        ? Math.min((uslVal - grandMean) / (3 * sigmaOverall), (grandMean - lslVal) / (3 * sigmaOverall))
        : 0;
      verdict = cpk >= 1.33 ? 'Capable' : (cpk >= 1.0 ? 'Marginal' : 'Not Capable');
    }

    var stabilityRatio = sigmaWithin > 0
      ? sigmaOverall / sigmaWithin
      : (sigmaOverall === 0 ? 1 : Infinity);

    return {
      valid: true,
      chartType: chartType,
      n: n,
      k: k,
      subgroups: subgroups,
      subgroupMeans: subgroupMeans,
      subgroupRanges: subgroupRanges,
      subgroupStds: subgroupStds,
      grandMean: grandMean,
      rBar: rBar,
      sBar: sBar,
      dispCenter: dispCenter,
      uclX: uclX,
      lclX: lclX,
      uclDisp: uclDisp,
      lclDisp: lclDisp,
      sigmaWithin: sigmaWithin,
      sigmaOverall: sigmaOverall,
      stabilityRatio: stabilityRatio,
      lsl: lslVal,
      usl: uslVal,
      cp: cp,
      cpk: cpk,
      pp: pp,
      ppk: ppk,
      verdict: verdict,
      oocPrimary: oocPrimary,
      oocDispersion: oocDispersion
    };
  }

  function computeOverallCapability(values, lsl, usl) {
    var raw = Array.isArray(values)
      ? values
      : String(values || '').split(/[\s,;]+/).filter(Boolean).map(Number);
    var clean = raw.map(Number).filter(function (v) { return Number.isFinite(v); });
    if (clean.length < 2) {
      return {
        valid: false,
        n: clean.length,
        mean: 0,
        sigmaOverall: 0,
        pp: null,
        ppk: null,
        verdict: 'Insufficient Data'
      };
    }

    var n = clean.length;
    var sum = 0;
    for (var i = 0; i < n; i++) sum += clean[i];
    var mean = sum / n;

    var ss = 0;
    for (var j = 0; j < n; j++) {
      var d = clean[j] - mean;
      ss += d * d;
    }
    var sigmaOverall = Math.sqrt(ss / (n - 1));

    var hasLsl = hasValue(lsl);
    var hasUsl = hasValue(usl);
    if (!hasLsl || !hasUsl) {
      return {
        valid: true,
        n: n,
        mean: mean,
        sigmaOverall: sigmaOverall,
        pp: null,
        ppk: null,
        verdict: 'No Spec Limits'
      };
    }

    var lslVal = Number(lsl);
    var uslVal = Number(usl);
    if (uslVal <= lslVal) {
      return {
        valid: true,
        n: n,
        mean: mean,
        sigmaOverall: sigmaOverall,
        pp: null,
        ppk: null,
        verdict: 'Invalid Spec Limits'
      };
    }

    var pp = sigmaOverall > 0 ? (uslVal - lslVal) / (6 * sigmaOverall) : 0;
    var ppk = sigmaOverall > 0
      ? Math.min((uslVal - mean) / (3 * sigmaOverall), (mean - lslVal) / (3 * sigmaOverall))
      : 0;
    var verdict = ppk >= 1.33 ? 'Capable' : (ppk >= 1.0 ? 'Marginal' : 'Not Capable');

    return {
      valid: true,
      n: n,
      mean: mean,
      sigmaOverall: sigmaOverall,
      pp: pp,
      ppk: ppk,
      verdict: verdict
    };
  }

  function computeAttributeSPC(input) {
    var chartType = String((input && input.chartType) || 'p').trim().toLowerCase();
    if (chartType !== 'p' && chartType !== 'np' && chartType !== 'c' && chartType !== 'u') {
      return { valid: false, error: 'Unsupported attribute chart type "' + chartType + '".' };
    }

    var rawSamples = Array.isArray(input && input.samples) ? input.samples : [];
    if (rawSamples.length < 2) {
      return { valid: false, error: 'At least 2 samples are required.' };
    }

    var samples = [];
    var totalDefects = 0;
    var totalSize = 0;
    var firstSize = null;

    for (var i = 0; i < rawSamples.length; i++) {
      var s = rawSamples[i];
      if (!s || !hasValue(s.defects)) {
        return { valid: false, error: 'Sample ' + (i + 1) + ' is missing defects count.' };
      }
      var defects = Number(s.defects);
      if (defects < 0) {
        return { valid: false, error: 'Defects must be non-negative on sample ' + (i + 1) + '.' };
      }

      var size = null;
      if (chartType !== 'c') {
        if (!hasValue(s.size) || Number(s.size) <= 0) {
          return { valid: false, error: 'Sample size must be greater than 0 for ' + chartType + '-chart.' };
        }
        size = Number(s.size);
        if ((chartType === 'p' || chartType === 'np') && defects > size) {
          return { valid: false, error: 'Defects cannot exceed sample size for p/np charts.' };
        }
        if (chartType === 'np') {
          if (firstSize === null) firstSize = size;
          else if (Math.abs(size - firstSize) > 1e-9) {
            return { valid: false, error: 'np-chart requires constant subgroup size.' };
          }
        }
        totalSize += size;
      } else {
        size = hasValue(s.size) ? Number(s.size) : 1;
      }

      totalDefects += defects;
      samples.push({ defects: defects, size: size });
    }

    var k = samples.length;
    var avgSize = chartType === 'c' ? 1 : totalSize / k;
    var centerLine;
    if (chartType === 'p' || chartType === 'u') {
      centerLine = totalDefects / totalSize;
    } else {
      centerLine = totalDefects / k; // np-bar or c-bar
    }

    var points = [];
    var outOfControl = [];

    for (var j = 0; j < k; j++) {
      var smp = samples[j];
      var value;
      var rawUcl;
      var rawLcl;
      var ucl;
      var lcl;

      if (chartType === 'p') {
        value = smp.defects / smp.size;
        var seP = Math.sqrt((centerLine * (1 - centerLine)) / smp.size);
        rawUcl = centerLine + 3 * seP;
        rawLcl = centerLine - 3 * seP;
        ucl = Math.min(1, rawUcl);
        lcl = Math.max(0, rawLcl);
      } else if (chartType === 'np') {
        value = smp.defects;
        var pBar = totalDefects / totalSize;
        var seNp = Math.sqrt(smp.size * pBar * (1 - pBar));
        rawUcl = centerLine + 3 * seNp;
        rawLcl = centerLine - 3 * seNp;
        ucl = Math.min(smp.size, rawUcl);
        lcl = Math.max(0, rawLcl);
      } else if (chartType === 'c') {
        value = smp.defects;
        var seC = Math.sqrt(centerLine);
        ucl = centerLine + 3 * seC;
        lcl = Math.max(0, centerLine - 3 * seC);
      } else {
        // 'u'
        value = smp.defects / smp.size;
        var seU = Math.sqrt(centerLine / smp.size);
        ucl = centerLine + 3 * seU;
        lcl = Math.max(0, centerLine - 3 * seU);
      }

      var ooc = value > ucl || value < lcl;
      var pt = {
        index: j + 1,
        value: value,
        size: smp.size,
        ucl: ucl,
        lcl: lcl,
        ooc: ooc
      };
      points.push(pt);
      if (ooc) {
        outOfControl.push({ index: pt.index, value: pt.value, ucl: pt.ucl, lcl: pt.lcl });
      }
    }

    return {
      valid: true,
      chartType: chartType,
      centerLine: centerLine,
      avgSize: avgSize,
      points: points,
      outOfControl: outOfControl
    };
  }

  function computeDefectPareto(items) {
    var list = Array.isArray(items) ? items : [];
    if (list.length === 0) {
      return { valid: false, totalDefects: 0, totalCost: 0, topType: null, items: [] };
    }

    var grouped = {};
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it) continue;
      var type = String(it.type || '').trim() || 'Unspecified';
      var count = Math.max(0, num(it.count, 0));
      var unitCost = Math.max(0, num(it.unitCost, 0));
      if (count <= 0) continue;

      if (!Object.prototype.hasOwnProperty.call(grouped, type)) {
        grouped[type] = {
          type: type,
          count: 0,
          costImpact: 0,
          stations: []
        };
      }
      grouped[type].count += count;
      grouped[type].costImpact += count * unitCost;
      if (it.station) {
        var stName = String(it.station).trim();
        if (stName && grouped[type].stations.indexOf(stName) === -1) {
          grouped[type].stations.push(stName);
        }
      }
    }

    var keys = Object.keys(grouped);
    if (keys.length === 0) {
      return { valid: false, totalDefects: 0, totalCost: 0, topType: null, items: [] };
    }

    var sorted = keys.map(function (k) { return grouped[k]; }).sort(function (a, b) {
      return b.count - a.count || a.type.localeCompare(b.type);
    });

    var totalDefects = 0;
    var totalCost = 0;
    for (var j = 0; j < sorted.length; j++) {
      totalDefects += sorted[j].count;
      totalCost += sorted[j].costImpact;
    }

    var running = 0;
    var resultItems = sorted.map(function (entry, idx) {
      running += entry.count;
      var pct = totalDefects > 0 ? (entry.count / totalDefects) * 100 : 0;
      var cumPct = totalDefects > 0 ? (running / totalDefects) * 100 : 0;
      return {
        type: entry.type,
        count: entry.count,
        pct: pct,
        cumPct: cumPct,
        costImpact: entry.costImpact,
        vitalFew: idx === 0 || cumPct <= 80 + 1e-9,
        station: entry.stations.join(', ')
      };
    });

    return {
      valid: true,
      totalDefects: totalDefects,
      totalCost: totalCost,
      topType: resultItems[0].type,
      items: resultItems
    };
  }

  // -------------------------------------------------------------------------
  // R5 — 2D Spatial Floorplan & Spaghetti Diagram Mapping
  // -------------------------------------------------------------------------
  function computeSpaghettiFlow(input) {
    if (!input || !Array.isArray(input.paths) || input.paths.length === 0) {
      return {
        valid: false,
        error: 'At least one flow path is required.',
        pathResults: [],
        totalTripDistance: 0,
        totalShiftDistance: 0,
        operatorDistance: 0,
        materialDistance: 0,
        forkliftDistance: 0,
        totalTravelMin: 0,
        totalSlpScore: 0,
        idealMinDistance: 0,
        flowWasteDistance: 0,
        flowWastePct: 0
      };
    }

    var rawStations = Array.isArray(input.stations) ? input.stations : [];
    var stationMap = {};
    for (var s = 0; s < rawStations.length; s++) {
      var st = rawStations[s];
      if (!st || st.id == null) continue;
      stationMap[String(st.id).trim()] = {
        id: String(st.id).trim(),
        name: st.name != null ? String(st.name) : String(st.id),
        x: num(st.x, 0),
        y: num(st.y, 0)
      };
    }

    var walkSpeedMps = Math.max(0.01, num(input.walkSpeedMps, 1.2));
    var forkliftSpeedMps = Math.max(0.01, num(input.forkliftSpeedMps, 2.0));
    var costPerMeter = Math.max(0, num(input.costPerMeter, 1));

    var pathResults = [];
    var totalTripDistance = 0;
    var totalShiftDistance = 0;
    var operatorDistance = 0;
    var materialDistance = 0;
    var forkliftDistance = 0;
    var totalTravelMin = 0;
    var totalSlpScore = 0;
    var computedIdealSum = 0;

    for (var p = 0; p < input.paths.length; p++) {
      var path = input.paths[p];
      if (!path || typeof path !== 'object') continue;
      var rawFlowType = String(path.flowType || 'operator').trim().toLowerCase();
      var flowType = (rawFlowType === 'material' || rawFlowType === 'forklift') ? rawFlowType : 'operator';
      var metric = String(path.distanceMetric || 'euclidean').trim().toLowerCase() === 'rectilinear'
        ? 'rectilinear'
        : 'euclidean';
      var tripsPerShift = Math.max(0, num(path.tripsPerShift, 0));
      var rawWaypoints = Array.isArray(path.waypoints) ? path.waypoints : [];

      var resolved = [];
      for (var w = 0; w < rawWaypoints.length; w++) {
        var wp = rawWaypoints[w];
        if (!wp) continue;
        if (wp.stationId != null && String(wp.stationId).trim() !== '') {
          var sid = String(wp.stationId).trim();
          var found = stationMap[sid];
          if (found) {
            resolved.push({ stationId: found.id, name: found.name, x: found.x, y: found.y });
          } else if (hasValue(wp.x) && hasValue(wp.y)) {
            resolved.push({ stationId: sid, name: sid, x: num(wp.x, 0), y: num(wp.y, 0) });
          } else {
            return {
              valid: false,
              error: 'Path "' + (path.label || path.id || (p + 1)) + '" references unknown stationId "' + sid + '".',
              pathResults: []
            };
          }
        } else if (hasValue(wp.x) && hasValue(wp.y)) {
          resolved.push({ stationId: null, name: null, x: num(wp.x, 0), y: num(wp.y, 0) });
        }
      }

      var segments = [];
      var tripDistance = 0;
      for (var seg = 1; seg < resolved.length; seg++) {
        var a = resolved[seg - 1];
        var b = resolved[seg];
        var dx = b.x - a.x;
        var dy = b.y - a.y;
        var segDist = metric === 'rectilinear'
          ? (Math.abs(dx) + Math.abs(dy))
          : Math.sqrt(dx * dx + dy * dy);
        tripDistance += segDist;
        segments.push({ from: a, to: b, distance: segDist });
      }

      var shiftDistance = tripDistance * tripsPerShift;
      var speed = flowType === 'forklift' ? forkliftSpeedMps : walkSpeedMps;
      var travelMin = speed > 0 ? (shiftDistance / speed) / 60 : 0;
      var slpCost = shiftDistance * costPerMeter;

      if (resolved.length >= 2) {
        var firstWp = resolved[0];
        var lastWp = resolved[resolved.length - 1];
        var idxDx = lastWp.x - firstWp.x;
        var idxDy = lastWp.y - firstWp.y;
        computedIdealSum += Math.sqrt(idxDx * idxDx + idxDy * idxDy) * tripsPerShift;
      }

      totalTripDistance += tripDistance;
      totalShiftDistance += shiftDistance;
      if (flowType === 'operator') operatorDistance += shiftDistance;
      else if (flowType === 'material') materialDistance += shiftDistance;
      else forkliftDistance += shiftDistance;

      totalTravelMin += travelMin;
      totalSlpScore += slpCost;

      pathResults.push({
        id: path.id != null ? String(path.id) : ('path-' + (p + 1)),
        flowType: flowType,
        label: path.label != null ? String(path.label) : (path.id != null ? String(path.id) : ('Path ' + (p + 1))),
        distanceMetric: metric,
        tripsPerShift: tripsPerShift,
        waypoints: resolved,
        segments: segments,
        tripDistance: tripDistance,
        shiftDistance: shiftDistance,
        travelMin: travelMin,
        slpCost: slpCost
      });
    }

    if (pathResults.length === 0) {
      return {
        valid: false,
        error: 'No valid paths provided.',
        pathResults: [],
        totalTripDistance: 0,
        totalShiftDistance: 0,
        operatorDistance: 0,
        materialDistance: 0,
        forkliftDistance: 0,
        totalTravelMin: 0,
        totalSlpScore: 0,
        idealMinDistance: 0,
        flowWasteDistance: 0,
        flowWastePct: 0
      };
    }

    var idealMinDistance = hasValue(input.baselineIdealDist)
      ? Math.max(0, num(input.baselineIdealDist, 0))
      : computedIdealSum;
    var flowWasteDistance = Math.max(0, totalShiftDistance - idealMinDistance);
    var flowWastePct = totalShiftDistance > 0 ? (flowWasteDistance / totalShiftDistance) * 100 : 0;

    return {
      valid: true,
      pathResults: pathResults,
      totalTripDistance: totalTripDistance,
      totalShiftDistance: totalShiftDistance,
      operatorDistance: operatorDistance,
      materialDistance: materialDistance,
      forkliftDistance: forkliftDistance,
      totalTravelMin: totalTravelMin,
      totalSlpScore: totalSlpScore,
      idealMinDistance: idealMinDistance,
      flowWasteDistance: flowWasteDistance,
      flowWastePct: flowWastePct
    };
  }

  // -------------------------------------------------------------------------
  // Exports
  // -------------------------------------------------------------------------
  var exported = {
    SPC_CONSTANTS: SPC_CONSTANTS,
    computeLapStatistics: computeLapStatistics,
    exportLapsToBottleneck: exportLapsToBottleneck,
    exportLapsToRPW: exportLapsToRPW,
    exportLapsToSMED: exportLapsToSMED,
    evaluateStationBalance: evaluateStationBalance,
    computeMixedModelBalance: computeMixedModelBalance,
    computeExactLineBalance: computeExactLineBalance,
    compareExactVsRPW: compareExactVsRPW,
    computeFJSP: computeFJSP,
    computeSubgroupSPC: computeSubgroupSPC,
    computeOverallCapability: computeOverallCapability,
    computeAttributeSPC: computeAttributeSPC,
    computeDefectPareto: computeDefectPareto,
    computeSpaghettiFlow: computeSpaghettiFlow
  };

  global.LineDiagCalcV2 = exported;

  if (global.LineDiagCalc && typeof global.LineDiagCalc === 'object') {
    var keys = Object.keys(exported);
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      if (!Object.prototype.hasOwnProperty.call(global.LineDiagCalc, key)) {
        global.LineDiagCalc[key] = exported[key];
      }
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
