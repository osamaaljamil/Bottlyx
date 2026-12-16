(function (global) {
  'use strict';

  function num(val, fallback) {
    var n = Number(val);
    return Number.isFinite(n) ? n : (fallback === undefined ? 0 : fallback);
  }

  function hasValue(val) {
    return val !== undefined && val !== null && val !== '' && Number.isFinite(Number(val));
  }

  // -------------------------------------------------------------------------
  // 1. OEE & Six Big Losses (Skill 24)
  // -------------------------------------------------------------------------
  function computeOEE(input) {
    var shiftMin = Math.max(0, num(input && input.shiftMin, 480));
    var plannedStopMin = Math.max(0, num(input && input.plannedStopMin, 0));
    var breakdownMin = Math.max(0, num(input && input.breakdownMin, 0));
    var changeoverMin = Math.max(0, num(input && input.changeoverMin, 0));
    var idealCycleMin = Math.max(0.0001, num(input && input.idealCycleMin, 1.0));
    var totalUnits = Math.max(0, num(input && input.totalUnits, 0));
    var defects = Math.max(0, Math.min(totalUnits, num(input && input.defects, 0)));

    var plannedTime = Math.max(0, shiftMin - plannedStopMin);
    var downtime = breakdownMin + changeoverMin;
    var runTime = Math.max(0, plannedTime - downtime);
    var netRunTime = idealCycleMin * totalUnits;
    var goodUnits = Math.max(0, totalUnits - defects);
    var fullyProdTime = idealCycleMin * goodUnits;

    var A = plannedTime > 0 ? runTime / plannedTime : 0;
    var P = runTime > 0 ? netRunTime / runTime : 0;
    var Q = totalUnits > 0 ? goodUnits / totalUnits : 0;
    var OEE = A * P * Q;

    var speedLossMin = Math.max(0, runTime - netRunTime);
    var qualityLossMin = Math.max(0, netRunTime - fullyProdTime);

    var minorStopsMin;
    var reducedSpeedMin;
    var hasMinor = hasValue(input && input.minorStopsMin);
    var hasRed = hasValue(input && input.reducedSpeedMin);
    if (hasMinor && hasRed) {
      minorStopsMin = Math.max(0, num(input.minorStopsMin, 0));
      reducedSpeedMin = Math.max(0, num(input.reducedSpeedMin, 0));
    } else if (hasMinor) {
      minorStopsMin = Math.max(0, Math.min(speedLossMin, num(input.minorStopsMin, 0)));
      reducedSpeedMin = Math.max(0, speedLossMin - minorStopsMin);
    } else if (hasRed) {
      reducedSpeedMin = Math.max(0, Math.min(speedLossMin, num(input.reducedSpeedMin, 0)));
      minorStopsMin = Math.max(0, speedLossMin - reducedSpeedMin);
    } else {
      minorStopsMin = speedLossMin * 0.4;
      reducedSpeedMin = speedLossMin - minorStopsMin;
    }

    var startupRejectsUnits;
    var productionRejectsUnits;
    var hasStartup = hasValue(input && input.startupRejects);
    var hasProdRej = hasValue(input && input.productionRejects);
    if (hasStartup && hasProdRej) {
      startupRejectsUnits = Math.max(0, num(input.startupRejects, 0));
      productionRejectsUnits = Math.max(0, num(input.productionRejects, 0));
    } else if (hasStartup) {
      startupRejectsUnits = Math.max(0, Math.min(defects, num(input.startupRejects, 0)));
      productionRejectsUnits = Math.max(0, defects - startupRejectsUnits);
    } else if (hasProdRej) {
      productionRejectsUnits = Math.max(0, Math.min(defects, num(input.productionRejects, 0)));
      startupRejectsUnits = Math.max(0, defects - productionRejectsUnits);
    } else {
      startupRejectsUnits = Math.round(defects * 0.25);
      productionRejectsUnits = Math.max(0, defects - startupRejectsUnits);
    }

    var startupRejectsMin = startupRejectsUnits * idealCycleMin;
    var productionRejectsMin = productionRejectsUnits * idealCycleMin;

    // Halving breakdowns what-if
    var recoveredMin = breakdownMin * 0.5;
    var newRunTime = Math.min(plannedTime, runTime + recoveredMin);
    var newA = plannedTime > 0 ? newRunTime / plannedTime : 0;
    var newOEE = newA * P * Q;
    var extraGoodUnits = idealCycleMin > 0 ? (recoveredMin * P * Q) / idealCycleMin : 0;

    return {
      plannedTime: plannedTime,
      downtime: downtime,
      runTime: runTime,
      netRunTime: netRunTime,
      goodUnits: goodUnits,
      fullyProdTime: fullyProdTime,
      speedLossMin: speedLossMin,
      qualityLossMin: qualityLossMin,
      A: A,
      P: P,
      Q: Q,
      OEE: OEE,
      sixBigLosses: {
        breakdownsMin: breakdownMin,
        changeoversMin: changeoverMin,
        minorStopsMin: minorStopsMin,
        reducedSpeedMin: reducedSpeedMin,
        productionRejectsMin: productionRejectsMin,
        startupRejectsMin: startupRejectsMin
      },
      recovery: {
        recoveredMin: recoveredMin,
        newA: newA,
        newOEE: newOEE,
        extraGoodUnits: extraGoodUnits
      }
    };
  }

  // -------------------------------------------------------------------------
  // 2. RFC-4180 CSV Parser & Downtime Pareto
  // -------------------------------------------------------------------------
  function parseCsvRows(text) {
    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;
    var i = 0;

    while (i < text.length) {
      var ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < text.length && text[i + 1] === '"') {
            field += '"';
            i += 2;
            continue;
          }
          inQuotes = false;
          i += 1;
          continue;
        }
        field += ch;
        i += 1;
      } else {
        if (ch === '"') {
          if (field.length > 0) {
            return { error: 'Malformed CSV: unexpected quote inside unquoted field.' };
          }
          inQuotes = true;
          i += 1;
        } else if (ch === ',') {
          row.push(field);
          field = '';
          i += 1;
        } else if (ch === '\r') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
          if (i + 1 < text.length && text[i + 1] === '\n') {
            i += 2;
          } else {
            i += 1;
          }
        } else if (ch === '\n') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
          i += 1;
        } else {
          field += ch;
          i += 1;
        }
      }
    }

    if (inQuotes) {
      return { error: 'Malformed CSV: unclosed quoted field.' };
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }

    return {
      rows: rows.filter(function (r) {
        return r.some(function (c) { return c.trim() !== ''; });
      })
    };
  }

  function parseStationCsv(csvText) {
    if (typeof csvText !== 'string' || csvText.trim() === '') {
      return { stations: [], error: 'CSV input is empty. Provide a header row and at least one station row.' };
    }

    var parsed = parseCsvRows(csvText.replace(/^\uFEFF/, ''));
    if (parsed.error) {
      return { stations: [], error: parsed.error };
    }
    if (parsed.rows.length < 2) {
      return { stations: [], error: 'CSV must include a header row and at least one data row.' };
    }

    var headers = parsed.rows[0].map(function (h) { return h.trim().toLowerCase(); });
    var required = ['station', 'cycle_time_min', 'breakdown_min', 'changeover_min', 'defects'];
    for (var r = 0; r < required.length; r++) {
      if (headers.indexOf(required[r]) === -1) {
        return {
          stations: [],
          error: 'Missing required CSV header column "' + required[r] + '". Expected: station,cycle_time_min,breakdown_min,changeover_min,defects[,downtime_reason].'
        };
      }
    }

    var idxStation = headers.indexOf('station');
    var idxCt = headers.indexOf('cycle_time_min');
    var idxBrk = headers.indexOf('breakdown_min');
    var idxChg = headers.indexOf('changeover_min');
    var idxDef = headers.indexOf('defects');
    var idxReason = headers.indexOf('downtime_reason');

    var stations = [];
    for (var i = 1; i < parsed.rows.length; i++) {
      var row = parsed.rows[i];
      var name = (row[idxStation] || '').trim();
      if (!name) {
        return { stations: [], error: 'Row ' + (i + 1) + ': station name cannot be empty.' };
      }
      var ct = Number(row[idxCt]);
      var brk = Number(row[idxBrk]);
      var chg = Number(row[idxChg]);
      var def = Number(row[idxDef]);
      if (!Number.isFinite(ct) || !Number.isFinite(brk) || !Number.isFinite(chg) || !Number.isFinite(def)) {
        return { stations: [], error: 'Row ' + (i + 1) + ' ("' + name + '"): numeric columns contain invalid non-numeric values.' };
      }
      if (ct <= 0) {
        return { stations: [], error: 'Row ' + (i + 1) + ' ("' + name + '"): cycle_time_min must be greater than 0.' };
      }
      if (brk < 0 || chg < 0 || def < 0) {
        return { stations: [], error: 'Row ' + (i + 1) + ' ("' + name + '"): breakdown_min, changeover_min, and defects must be non-negative.' };
      }

      var reason = idxReason !== -1 && row[idxReason] !== undefined ? row[idxReason].trim() : 'Unspecified';
      stations.push({
        name: name,
        cycleMin: ct,
        cycleSec: Math.round(ct * 60),
        breakdownMin: brk,
        changeoverMin: chg,
        defects: def,
        downtimeReason: reason || 'None'
      });
    }

    return { stations: stations, error: null };
  }

  function computeDowntimePareto(stations, manualOee) {
    var list = Array.isArray(stations) ? stations : [];
    var csvBrkSum = 0;
    var csvChgSum = 0;
    for (var i = 0; i < list.length; i++) {
      csvBrkSum += Math.max(0, num(list[i].breakdownMin, 0));
      csvChgSum += Math.max(0, num(list[i].changeoverMin, 0));
    }

    var targetBrk = manualOee && hasValue(manualOee.breakdownMin) ? Math.max(0, num(manualOee.breakdownMin, 0)) : csvBrkSum;
    var targetChg = manualOee && hasValue(manualOee.changeoverMin) ? Math.max(0, num(manualOee.changeoverMin, 0)) : csvChgSum;

    var brkScale = csvBrkSum > 0 ? targetBrk / csvBrkSum : 0;
    var chgScale = csvChgSum > 0 ? targetChg / csvChgSum : 0;

    var reasonTotals = {};
    for (var j = 0; j < list.length; j++) {
      var st = list[j];
      var mins = Math.max(0, num(st.breakdownMin, 0)) * brkScale + Math.max(0, num(st.changeoverMin, 0)) * chgScale;
      if (mins <= 1e-9) continue;
      var reason = (st.downtimeReason || 'Unspecified').trim();
      if (!reason || reason.toLowerCase() === 'none') {
        reason = st.name + ' Downtime';
      }
      reasonTotals[reason] = (reasonTotals[reason] || 0) + mins;
    }

    if (csvBrkSum === 0 && targetBrk > 0) {
      reasonTotals['Unplanned Breakdowns'] = (reasonTotals['Unplanned Breakdowns'] || 0) + targetBrk;
    }
    if (csvChgSum === 0 && targetChg > 0) {
      reasonTotals['Changeover / Setup'] = (reasonTotals['Changeover / Setup'] || 0) + targetChg;
    }

    var items = Object.keys(reasonTotals).map(function (r) {
      return { reason: r, minutes: Math.round(reasonTotals[r] * 100) / 100 };
    }).sort(function (a, b) {
      return b.minutes - a.minutes || a.reason.localeCompare(b.reason);
    });

    var totalDowntimeMin = items.reduce(function (s, it) { return s + it.minutes; }, 0);
    var running = 0;
    items = items.map(function (it) {
      running += it.minutes;
      return {
        reason: it.reason,
        minutes: it.minutes,
        pct: totalDowntimeMin > 0 ? (it.minutes / totalDowntimeMin) * 100 : 0,
        cumPct: totalDowntimeMin > 0 ? (running / totalDowntimeMin) * 100 : 0
      };
    });

    return {
      items: items,
      totalDowntimeMin: Math.round(totalDowntimeMin * 100) / 100
    };
  }

  // -------------------------------------------------------------------------
  // 3. Bottleneck Finder
  // -------------------------------------------------------------------------
  function computeBottleneck(input) {
    var availableTimeSec = num(input && input.availableTimeSec, 0);
    var demand = num(input && input.demand, 0);
    var rawStations = Array.isArray(input && input.stations) ? input.stations : [];

    if (availableTimeSec <= 0 || demand <= 0 || rawStations.length === 0) {
      return { valid: false, stations: [], bottleneck: null };
    }

    var taktSec = availableTimeSec / demand;
    var maxCt = -Infinity;
    var bnIdx = 0;

    var mapped = rawStations.map(function (st, idx) {
      var ct = hasValue(st.cycleSec) ? num(st.cycleSec, 0) : Math.round(num(st.cycleMin, 0) * 60);
      if (ct > maxCt) {
        maxCt = ct;
        bnIdx = idx;
      }
      return {
        stationNumber: idx + 1,
        name: st.name || ('Station ' + (idx + 1)),
        cycleSec: ct,
        utilPct: taktSec > 0 ? (ct / taktSec) * 100 : 0,
        capacity: ct > 0 ? Math.floor(availableTimeSec / ct) : 0,
        isBottleneck: false
      };
    });

    var tiedIndices = [];
    mapped.forEach(function (st, idx) {
      if (Math.abs(st.cycleSec - maxCt) < 1e-6) tiedIndices.push(idx);
    });
    var isTied = tiedIndices.length > 1;
    var isAllTied = tiedIndices.length === mapped.length;
    var isOverTakt = maxCt > taktSec + 1e-9;

    mapped.forEach(function (st, idx) {
      var atMax = Math.abs(st.cycleSec - maxCt) < 1e-6;
      st.isAtMax = atMax;
      st.isBottleneck = atMax && (!isAllTied || isOverTakt);
      st.isOverTakt = st.cycleSec > taktSec + 1e-9;
      if (st.isOverTakt && atMax) st.status = 'BOTTLENECK';
      else if (st.isOverTakt) st.status = 'OVER TAKT';
      else if (isAllTied) st.status = 'BALANCED';
      else if (atMax && isTied) st.status = 'PACING (TIE)';
      else if (atMax) st.status = 'PACING';
      else st.status = 'OK';
    });

    var bn = mapped[bnIdx];
    var shiftCapacity = bn.capacity;
    var capacityGap = demand - shiftCapacity;
    var shortfall = Math.max(0, capacityGap);

    return {
      valid: true,
      availableTimeSec: availableTimeSec,
      demand: demand,
      taktSec: taktSec,
      bottleneckStationNumber: bn.stationNumber,
      bottleneck: bn,
      isTied: isTied,
      isAllTied: isAllTied,
      isOverTakt: isOverTakt,
      tiedCount: tiedIndices.length,
      shiftCapacity: shiftCapacity,
      capacityGap: capacityGap,
      shortfall: shortfall,
      stations: mapped
    };
  }

  // -------------------------------------------------------------------------
  // 4. Helgeson-Birnie RPW Line Balancing (Skill 06)
  // -------------------------------------------------------------------------
  function computeRPW(tasksOrObj, taktSecArg) {
    var tasks;
    var taktSec;
    if (Array.isArray(tasksOrObj)) {
      tasks = tasksOrObj;
      taktSec = num(taktSecArg, 0);
    } else {
      tasks = (tasksOrObj && tasksOrObj.tasks) || [];
      taktSec = num(tasksOrObj && tasksOrObj.taktSec, 0);
    }

    if (!tasks.length || taktSec <= 0) {
      return { valid: false, stations: [], rpwList: [], sortedTasks: [], hasOverTaktTasks: false, overTaktTasks: [] };
    }

    var taskMap = {};
    var successors = {};
    var normTasks = tasks.map(function (t, idx) {
      var id = String(t.id).trim();
      var preds = Array.isArray(t.preds)
        ? t.preds.map(function (p) { return String(p).trim(); }).filter(Boolean)
        : String(t.preds || '').split(',').map(function (p) { return p.trim(); }).filter(Boolean);
      var obj = { id: id, time: Math.max(0.0001, num(t.time, 0)), preds: preds, order: idx };
      taskMap[id] = obj;
      successors[id] = [];
      return obj;
    });

    normTasks.forEach(function (t) {
      t.preds.forEach(function (p) {
        if (successors[p]) successors[p].push(t.id);
      });
    });

    var descCache = {};
    function getDesc(id, visiting) {
      if (descCache[id]) return descCache[id];
      if (visiting[id]) return {};
      visiting[id] = true;
      var desc = {};
      (successors[id] || []).forEach(function (s) {
        desc[s] = true;
        var sub = getDesc(s, visiting);
        Object.keys(sub).forEach(function (k) { desc[k] = true; });
      });
      delete visiting[id];
      descCache[id] = desc;
      return desc;
    }

    var rpwList = normTasks.map(function (t) {
      var desc = getDesc(t.id, {});
      var sum = t.time;
      Object.keys(desc).forEach(function (d) {
        if (taskMap[d]) sum += taskMap[d].time;
      });
      return { id: t.id, time: t.time, preds: t.preds, rpw: sum, order: t.order };
    });

    var sortedTasks = rpwList.slice().sort(function (a, b) {
      return b.rpw - a.rpw || b.time - a.time || a.order - b.order;
    });

    var assigned = {};
    var assignedCount = 0;
    var stations = [];
    var overTaktTasks = rpwList.filter(function (t) { return t.time > taktSec + 1e-9; });

    while (assignedCount < normTasks.length) {
      var stTasks = [];
      var remaining = taktSec;
      var progressed = true;

      while (progressed) {
        progressed = false;
        for (var i = 0; i < sortedTasks.length; i++) {
          var cand = sortedTasks[i];
          if (assigned[cand.id]) continue;
          var ready = cand.preds.every(function (p) { return !taskMap[p] || !!assigned[p]; });
          if (!ready) continue;
          if (cand.time <= remaining + 1e-9) {
            stTasks.push(cand);
            assigned[cand.id] = true;
            assignedCount += 1;
            remaining -= cand.time;
            progressed = true;
            break;
          }
        }
      }

      if (stTasks.length === 0) {
        // Assign next ready task (single task > takt) to its own dedicated station
        for (var j = 0; j < sortedTasks.length; j++) {
          var fallback = sortedTasks[j];
          if (assigned[fallback.id]) continue;
          var fReady = fallback.preds.every(function (p) { return !taskMap[p] || !!assigned[p]; });
          if (fReady) {
            stTasks.push(fallback);
            assigned[fallback.id] = true;
            assignedCount += 1;
            break;
          }
        }
      }

      if (stTasks.length === 0) break; // safety guard against cyclic input

      var load = stTasks.reduce(function (s, t) { return s + t.time; }, 0);
      stations.push({
        index: stations.length + 1,
        tasks: stTasks,
        load: load,
        idle: Math.max(0, taktSec - load),
        overTakt: load > taktSec + 1e-9
      });
    }

    var totalWork = normTasks.reduce(function (s, t) { return s + t.time; }, 0);
    var nMin = Math.ceil(totalWork / taktSec);
    var nActual = stations.length;
    var maxLoad = stations.reduce(function (m, st) { return Math.max(m, st.load); }, 0);
    var effDenom = nActual * Math.max(taktSec, maxLoad);
    var efficiency = effDenom > 0 ? totalWork / effDenom : 0;
    var balanceDelay = 1 - efficiency;
    var siSum = stations.reduce(function (s, st) { return s + Math.pow(maxLoad - st.load, 2); }, 0);
    var smoothnessIndex = Math.sqrt(siSum);

    return {
      valid: true,
      taktSec: taktSec,
      totalWork: totalWork,
      nMin: nMin,
      nActual: nActual,
      efficiency: efficiency,
      balanceDelay: balanceDelay,
      smoothnessIndex: smoothnessIndex,
      rpwList: rpwList,
      sortedTasks: sortedTasks,
      stations: stations,
      hasOverTaktTasks: overTaktTasks.length > 0,
      overTaktTasks: overTaktTasks
    };
  }

  // -------------------------------------------------------------------------
  // 5. TOC Product Mix (Skill 21)
  // -------------------------------------------------------------------------
  function allocateTocOrder(list, capMin, oe) {
    var rem = capMin;
    var totalT = 0;
    var plan = list.map(function (p) {
      var qty = 0;
      if (rem > 0 && p.unitT > 0 && p.bnMin > 0) {
        qty = Math.min(p.demandCap, rem / p.bnMin);
      }
      var mins = qty * p.bnMin;
      var t = qty * p.unitT;
      rem = Math.max(0, rem - mins);
      totalT += t;
      return { name: p.name, qty: qty, mins: mins, t: t };
    });
    return { plan: plan, totalT: totalT, netProfit: totalT - oe };
  }

  function computeTOC(input) {
    var capMin = Math.max(0, num(input && input.bottleneckCapMin, 2400));
    var oe = Math.max(0, num(input && input.operatingExpense, 0));
    var products = Array.isArray(input && input.products) ? input.products : [];

    var enriched = products.map(function (p, idx) {
      var price = num(p.price, 0);
      var mat = hasValue(p.materialCost) ? num(p.materialCost, 0) : num(p.tvc, 0);
      var bnMin = Math.max(0.0001, num(p.bnMin, 1));
      var demandCap = Math.max(0, hasValue(p.demandCap) ? num(p.demandCap, 0) : num(p.demand, 0));
      var unitT = price - mat;
      return {
        name: p.name || ('Product ' + (idx + 1)),
        price: price,
        materialCost: mat,
        unitT: unitT,
        bnMin: bnMin,
        demandCap: demandCap,
        tPerMin: unitT / bnMin,
        tRank: 0
      };
    });

    var tocSorted = enriched.slice().sort(function (a, b) {
      return b.tPerMin - a.tPerMin || b.unitT - a.unitT;
    });
    tocSorted.forEach(function (p, i) { p.tRank = i + 1; });

    var marginSorted = enriched.slice().sort(function (a, b) {
      return b.unitT - a.unitT || b.tPerMin - a.tPerMin;
    });

    var optimal = allocateTocOrder(tocSorted, capMin, oe);
    var marginTrap = allocateTocOrder(marginSorted, capMin, oe);
    var trapDiff = optimal.totalT - marginTrap.totalT;

    return {
      bottleneckCapMin: capMin,
      operatingExpense: oe,
      enriched: enriched,
      topMarginProduct: marginSorted[0] || null,
      optimal: optimal,
      marginTrap: marginTrap,
      trapDiff: trapDiff,
      plansDiffer: Math.abs(trapDiff) > 1e-6
    };
  }

  // -------------------------------------------------------------------------
  // 6. Kanban Sizing
  // -------------------------------------------------------------------------
  function computeKanban(input) {
    var demandPerHour;
    if (hasValue(input && input.demandPerHour)) {
      demandPerHour = num(input.demandPerHour, 0);
    } else {
      var shiftDemand = num(input && input.shiftDemand, 0);
      var shiftHours = num(input && input.shiftHours, 0);
      if (shiftHours <= 0) return { valid: false };
      demandPerHour = shiftDemand / shiftHours;
    }

    var leadTimeHours = num(input && input.leadTimeHours, 0);
    var binSize = num(input && input.binSize, 0);
    var safetyFactor = hasValue(input && input.safetyFactor)
      ? num(input.safetyFactor, 0)
      : num(input && input.safetyFactorPct, 0) / 100;

    if (demandPerHour < 0 || leadTimeHours < 0 || binSize <= 0 || safetyFactor < 0) {
      return { valid: false };
    }

    var rawCards = (demandPerHour * leadTimeHours * (1 + safetyFactor)) / binSize;
    var cards = rawCards > 0 ? Math.max(1, Math.ceil(rawCards - 1e-12)) : 0;

    return {
      valid: true,
      demandPerHour: demandPerHour,
      leadTimeHours: leadTimeHours,
      binSize: binSize,
      safetyFactor: safetyFactor,
      rawCards: rawCards,
      cards: cards,
      leadTimeDemandUnits: demandPerHour * leadTimeHours,
      safetyBufferUnits: demandPerHour * leadTimeHours * safetyFactor,
      maxWipUnits: cards * binSize
    };
  }

  // -------------------------------------------------------------------------
  // 7. Little's Law
  // -------------------------------------------------------------------------
  function computeLittlesLaw(input) {
    var hasW = hasValue(input && input.wip);
    var hasT = hasValue(input && input.throughput);
    var hasL = hasValue(input && input.leadTime);

    if (hasW && hasT && !hasL) {
      var th = num(input.throughput, 0);
      var w = num(input.wip, 0);
      if (th <= 0 || w < 0) return { valid: false };
      return { valid: true, solvedFor: 'leadTime', wip: w, throughput: th, leadTime: w / th };
    }
    if (hasT && hasL && !hasW) {
      var th2 = num(input.throughput, 0);
      var lt2 = num(input.leadTime, 0);
      if (th2 < 0 || lt2 < 0) return { valid: false };
      return { valid: true, solvedFor: 'wip', wip: th2 * lt2, throughput: th2, leadTime: lt2 };
    }
    if (hasW && hasL && !hasT) {
      var w3 = num(input.wip, 0);
      var lt3 = num(input.leadTime, 0);
      if (lt3 <= 0 || w3 < 0) return { valid: false };
      return { valid: true, solvedFor: 'throughput', wip: w3, throughput: w3 / lt3, leadTime: lt3 };
    }
    return { valid: false };
  }

  // -------------------------------------------------------------------------
  // 8. SMED Changeover Reduction
  // -------------------------------------------------------------------------
  function computeSMED(input) {
    var tasks = Array.isArray(input && input.tasks) ? input.tasks : [];
    var improvements = Array.isArray(input && input.improvements) ? input.improvements : [];
    var perDay = Math.max(0, num(input && input.changeoversPerDay, 0));
    var daysYr = Math.max(0, num(input && input.workingDaysPerYear, 0));

    var impMap = {};
    improvements.forEach(function (imp) {
      if (imp && imp.taskName) {
        impMap[String(imp.taskName).trim().toLowerCase()] = Math.max(0, num(imp.newMinutes, 0));
      }
    });

    var totalBeforeMin = 0;
    var externalCount = 0;
    var afterConversionMin = 0;
    var afterImprovementsMin = 0;

    var breakdown = tasks.map(function (t, idx) {
      var mins = Math.max(0, num(t.minutes, 0));
      var isExt = String(t.tag || 'Internal').toLowerCase() === 'external';
      totalBeforeMin += mins;
      if (isExt) {
        externalCount += 1;
        return { index: idx + 1, name: t.name, beforeMin: mins, tag: 'External', netInternalMin: 0 };
      }
      afterConversionMin += mins;
      var key = String(t.name || '').trim().toLowerCase();
      var netInt = Object.prototype.hasOwnProperty.call(impMap, key) ? Math.min(mins, impMap[key]) : mins;
      afterImprovementsMin += netInt;
      return { index: idx + 1, name: t.name, beforeMin: mins, tag: 'Internal', netInternalMin: netInt };
    });

    var totalTasks = tasks.length;
    var externalPct = totalTasks > 0 ? (externalCount / totalTasks) * 100 : 0;
    var minutesSaved = Math.max(0, totalBeforeMin - afterImprovementsMin);
    var percentSaved = totalBeforeMin > 0 ? (minutesSaved / totalBeforeMin) * 100 : 0;
    var hoursRecoveredPerYear = (minutesSaved * perDay * daysYr) / 60;
    var epqReductionPct = totalBeforeMin > 0
      ? (1 - Math.sqrt(afterImprovementsMin / totalBeforeMin)) * 100
      : 0;

    return {
      totalBeforeMin: totalBeforeMin,
      externalCount: externalCount,
      totalTasks: totalTasks,
      externalPct: externalPct,
      afterConversionMin: afterConversionMin,
      afterImprovementsMin: afterImprovementsMin,
      minutesSaved: minutesSaved,
      percentSaved: percentSaved,
      hoursRecoveredPerYear: hoursRecoveredPerYear,
      epqReductionPct: epqReductionPct,
      taskBreakdown: breakdown
    };
  }

  // -------------------------------------------------------------------------
  // 9. Value Stream Math (VSM — Step 8)
  // -------------------------------------------------------------------------
  function computeVSM(input) {
    var dailyDemand = num(input && input.dailyDemand, 0);
    var availableSecPerDay = num(input && input.availableSecPerDay, 0);
    var unitCost = Math.max(0, num(input && input.unitCost, 0));
    var rawStages = Array.isArray(input && input.stages) ? input.stages : [];
    var fifoHours = Math.max(0, num(input && input.fifoHours, 4));

    if (dailyDemand <= 0 || availableSecPerDay <= 0 || rawStages.length === 0) {
      return { valid: false, stages: [] };
    }

    var totalInventoryDays = 0;
    var totalVaSec = 0;

    var stages = rawStages.map(function (st, idx) {
      var vaSec = Math.max(0, num(st.vaCycleSec, 0));
      var wip = Math.max(0, num(st.wipUnits, 0));
      var days = wip / dailyDemand;
      totalInventoryDays += days;
      totalVaSec += vaSec;
      return {
        index: idx,
        name: st.name || ('Stage ' + (idx + 1)),
        vaCycleSec: vaSec,
        wipUnits: wip,
        daysOfSupply: days
      };
    });

    var currentLeadTimeSec = totalInventoryDays * availableSecPerDay + totalVaSec;
    var currentPcePct = currentLeadTimeSec > 0 ? (totalVaSec / currentLeadTimeSec) * 100 : 0;

    // Resolve target FIFO stage (by index or name)
    var targetIdx = 0;
    if (typeof input.fifoStageIndex === 'number' && input.fifoStageIndex >= 0 && input.fifoStageIndex < stages.length) {
      targetIdx = input.fifoStageIndex;
    } else if (typeof input.fifoStageName === 'string') {
      var match = stages.findIndex(function (s) {
        return s.name.toLowerCase() === input.fifoStageName.toLowerCase();
      });
      if (match !== -1) targetIdx = match;
    }

    var availableHoursPerDay = availableSecPerDay / 3600;
    var laneUnits = (fifoHours / availableHoursPerDay) * dailyDemand;
    var targetStage = stages[targetIdx];
    var unitsFreed = targetStage.wipUnits - laneUnits;
    var cashFreed = unitsFreed * unitCost;
    var futureLaneDays = laneUnits / dailyDemand;

    var futureStages = stages.map(function (st, idx) {
      var fWip = idx === targetIdx ? laneUnits : st.wipUnits;
      var fDays = idx === targetIdx ? futureLaneDays : st.daysOfSupply;
      return {
        index: st.index,
        name: st.name,
        vaCycleSec: st.vaCycleSec,
        wipUnits: fWip,
        daysOfSupply: fDays
      };
    });

    var futureTotalInventoryDays = totalInventoryDays - targetStage.daysOfSupply + futureLaneDays;
    var futureLeadTimeSec = futureTotalInventoryDays * availableSecPerDay + totalVaSec;
    var futurePcePct = futureLeadTimeSec > 0 ? (totalVaSec / futureLeadTimeSec) * 100 : 0;

    return {
      valid: true,
      dailyDemand: dailyDemand,
      availableSecPerDay: availableSecPerDay,
      availableHoursPerDay: availableHoursPerDay,
      unitCost: unitCost,
      stages: stages,
      totalInventoryDays: totalInventoryDays,
      totalVaSec: totalVaSec,
      currentLeadTimeSec: currentLeadTimeSec,
      currentPcePct: currentPcePct,
      futureState: {
        targetStageIndex: targetIdx,
        targetStageName: targetStage.name,
        originalWipUnits: targetStage.wipUnits,
        fifoHours: fifoHours,
        laneUnits: laneUnits,
        unitsFreed: unitsFreed,
        cashFreed: cashFreed,
        futureTotalInventoryDays: futureTotalInventoryDays,
        futureLeadTimeSec: futureLeadTimeSec,
        futurePcePct: futurePcePct,
        stages: futureStages
      }
    };
  }


  // -------------------------------------------------------------------------
  // 10. Risk Control: FMEA (RPN & Action Priority)
  // -------------------------------------------------------------------------
  function computeFMEA(items) {
    var list = Array.isArray(items) ? items : [];
    var rows = list.map(function (it, idx) {
      var s = Math.max(1, Math.min(10, Math.round(num(it.severity, 1))));
      var o = Math.max(1, Math.min(10, Math.round(num(it.occurrence, 1))));
      var d = Math.max(1, Math.min(10, Math.round(num(it.detection, 1))));
      var rpn = s * o * d;
      var priority = (s >= 9 || rpn >= 200 || (s >= 7 && o >= 7))
        ? 'HIGH'
        : ((rpn >= 100 || s >= 7) ? 'MEDIUM' : 'LOW');
      return {
        index: idx,
        station: it.station || ('Station ' + (idx + 1)),
        mode: it.mode || 'Failure Mode',
        severity: s,
        occurrence: o,
        detection: d,
        rpn: rpn,
        priority: priority,
        action: it.action || ''
      };
    });
    var ranked = rows.slice().sort(function (a, b) {
      return b.rpn - a.rpn || b.severity - a.severity;
    });
    var highCount = ranked.filter(function (r) { return r.priority === 'HIGH'; }).length;
    var maxRpn = ranked.length ? ranked[0].rpn : 0;
    return { rows: rows, ranked: ranked, highCount: highCount, maxRpn: maxRpn };
  }

  // -------------------------------------------------------------------------
  // 11. Risk Control: SPC Individuals Chart & Process Capability (Cp / Cpk)
  // -------------------------------------------------------------------------
  function computeSPC(input) {
    var usl = num(input && input.usl, 10.1);
    var lsl = num(input && input.lsl, 9.9);
    var raw = Array.isArray(input && input.values)
      ? input.values
      : String((input && input.values) || '').split(/[\s,;]+/).filter(Boolean).map(Number);
    var values = raw.filter(function (v) { return Number.isFinite(v); });
    if (values.length < 2 || usl <= lsl) {
      return { valid: false, values: values, outOfControl: [] };
    }
    var n = values.length;
    var mean = values.reduce(function (s, v) { return s + v; }, 0) / n;
    var mrSum = 0;
    for (var i = 1; i < n; i++) {
      mrSum += Math.abs(values[i] - values[i - 1]);
    }
    var mrBar = mrSum / (n - 1);
    var d2 = 1.128; // Standard Individuals (n=2) moving range constant
    var sigmaWithin = mrBar / d2;
    var ucl = mean + 3 * sigmaWithin;
    var lcl = mean - 3 * sigmaWithin;

    var cp = sigmaWithin > 0 ? (usl - lsl) / (6 * sigmaWithin) : 0;
    var cpu = sigmaWithin > 0 ? (usl - mean) / (3 * sigmaWithin) : 0;
    var cpl = sigmaWithin > 0 ? (mean - lsl) / (3 * sigmaWithin) : 0;
    var cpk = Math.min(cpu, cpl);

    var outOfControl = [];
    values.forEach(function (v, idx) {
      if (v > ucl || v < lcl) outOfControl.push({ index: idx + 1, value: v });
    });

    function erfApprox(x) {
      var sign = x >= 0 ? 1 : -1;
      var ax = Math.abs(x);
      var t = 1 / (1 + 0.3275911 * ax);
      var y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
      return sign * y;
    }
    function normCdf(z) { return 0.5 * (1 + erfApprox(z / Math.SQRT2)); }
    var ppmUpper = sigmaWithin > 0 ? (1 - normCdf((usl - mean) / sigmaWithin)) * 1e6 : 0;
    var ppmLower = sigmaWithin > 0 ? normCdf((lsl - mean) / sigmaWithin) * 1e6 : 0;
    var ppmDefects = ppmUpper + ppmLower;

    var verdict = cpk >= 1.33 ? 'Capable' : (cpk >= 1.0 ? 'Marginal' : 'Not Capable');
    return {
      valid: true,
      values: values,
      usl: usl,
      lsl: lsl,
      mean: mean,
      mrBar: mrBar,
      sigmaWithin: sigmaWithin,
      ucl: ucl,
      lcl: lcl,
      cp: cp,
      cpk: cpk,
      ppmDefects: ppmDefects,
      outOfControl: outOfControl,
      verdict: verdict
    };
  }

  // -------------------------------------------------------------------------
  // 12. Demand Forecasting (Holt's Linear Trend Exponential Smoothing)
  // -------------------------------------------------------------------------
  function computeForecast(input) {
    var raw = Array.isArray(input && input.demands)
      ? input.demands
      : String((input && input.demands) || '').split(/[\s,;]+/).filter(Boolean).map(Number);
    var demands = raw.filter(function (v) { return Number.isFinite(v) && v >= 0; });
    var alpha = Math.max(0.01, Math.min(1, num(input && input.alpha, 0.3)));
    var beta = Math.max(0, Math.min(1, num(input && input.beta, 0.2)));
    var horizon = Math.max(1, Math.min(12, Math.round(num(input && input.horizon, 3))));

    if (demands.length < 2) {
      return { valid: false, demands: demands, fitted: [], future: [] };
    }

    var level = demands[0];
    var trend = demands[1] - demands[0];
    var fitted = [demands[0]];
    var absErrSum = 0;
    var pctErrSum = 0;
    var pctCount = 0;
    var cfe = 0;

    for (var t = 1; t < demands.length; t++) {
      var f = level + trend;
      fitted.push(f);
      var err = demands[t] - f;
      cfe += err;
      absErrSum += Math.abs(err);
      if (demands[t] > 0) {
        pctErrSum += Math.abs(err) / demands[t];
        pctCount += 1;
      }
      var nextLevel = alpha * demands[t] + (1 - alpha) * (level + trend);
      var nextTrend = beta * (nextLevel - level) + (1 - beta) * trend;
      level = nextLevel;
      trend = nextTrend;
    }

    var evalN = demands.length - 1;
    var mad = evalN > 0 ? absErrSum / evalN : 0;
    var mapePct = pctCount > 0 ? (pctErrSum / pctCount) * 100 : 0;
    var trackingSignal = mad > 1e-9 ? cfe / mad : 0;
    var biasAlert = Math.abs(trackingSignal) > 4.0;

    var future = [];
    for (var h = 1; h <= horizon; h++) {
      future.push(Math.max(0, level + h * trend));
    }

    return {
      valid: true,
      demands: demands,
      alpha: alpha,
      beta: beta,
      horizon: horizon,
      level: level,
      trend: trend,
      fitted: fitted,
      future: future,
      mad: mad,
      mapePct: mapePct,
      cfe: cfe,
      trackingSignal: trackingSignal,
      biasAlert: biasAlert
    };
  }

  // -------------------------------------------------------------------------
  // 13. Statistical Safety Stock & Reorder Point (Combined Demand + LT Risk)
  // -------------------------------------------------------------------------
  var SERVICE_Z = {
    90: 1.2816,
    95: 1.6449,
    98: 2.0537,
    99: 2.3263
  };

  function computeSafetyStock(input) {
    var avgDemand = Math.max(0, num(input && input.avgDemand, 400));
    var stdDemand = Math.max(0, num(input && input.stdDemand, 30));
    var avgLeadTime = Math.max(0, num(input && input.avgLeadTime, 4));
    var stdLeadTime = Math.max(0, num(input && input.stdLeadTime, 0.5));
    var serviceLevelPct = Math.round(num(input && input.serviceLevelPct, 95));
    var z = SERVICE_Z[serviceLevelPct] || 1.6449;

    var combinedStd = Math.sqrt(avgLeadTime * stdDemand * stdDemand + avgDemand * avgDemand * stdLeadTime * stdLeadTime);
    var safetyStockRaw = z * combinedStd;
    var safetyStock = Math.ceil(safetyStockRaw);
    var cycleDemand = avgDemand * avgLeadTime;
    var rop = Math.ceil(cycleDemand + safetyStock);

    return {
      valid: true,
      avgDemand: avgDemand,
      stdDemand: stdDemand,
      avgLeadTime: avgLeadTime,
      stdLeadTime: stdLeadTime,
      serviceLevelPct: serviceLevelPct,
      z: z,
      combinedStd: combinedStd,
      safetyStockRaw: safetyStockRaw,
      safetyStock: safetyStock,
      cycleDemand: cycleDemand,
      rop: rop
    };
  }

  // -------------------------------------------------------------------------
  // 14. Financial Damage Control (COPQ, Downtime Bleed & 3-Scenario Stress Test)
  // -------------------------------------------------------------------------
  function computeDamageControl(input) {
    var oeeInput = (input && input.oeeInput) || {};
    var bnAvailableSec = Math.max(1, num(input && input.bnAvailableSec, 27000));
    var baseDemand = Math.max(1, num(input && input.shiftDemand, 600));
    var bnStations = Array.isArray(input && input.bnStations) ? input.bnStations : [];
    var marginPerUnit = Math.max(0, num(input && input.marginPerUnit, 60));
    var scrapCostPerUnit = Math.max(0, num(input && input.scrapCostPerUnit, 40));
    var overheadPerHour = Math.max(0, num(input && input.overheadPerHour, 250));
    var shiftsPerYear = Math.max(1, num(input && input.shiftsPerYear, 500));

    function evalScenario(label, demMult, brkMult, scrapMult) {
      var sOeeIn = Object.assign({}, oeeInput, {
        breakdownMin: num(oeeInput.breakdownMin, 0) * brkMult,
        defects: Math.min(num(oeeInput.totalUnits, 0), Math.round(num(oeeInput.defects, 0) * scrapMult))
      });
      var oeeRes = computeOEE(sOeeIn);
      var dem = Math.round(baseDemand * demMult);
      var bnRes = computeBottleneck({ availableTimeSec: bnAvailableSec, demand: dem, stations: bnStations });

      var downtimeMin = oeeRes.downtime;
      var idealCt = Math.max(0.01, num(oeeInput.idealCycleMin, 1.2));
      var downtimeBurn = (downtimeMin / 60) * overheadPerHour;
      var lostUnitsFromDowntime = downtimeMin / idealCt;
      var lostMarginFromDowntime = lostUnitsFromDowntime * marginPerUnit;
      var copqScrap = sOeeIn.defects * (scrapCostPerUnit + marginPerUnit);
      var totalShiftLoss = downtimeBurn + lostMarginFromDowntime + copqScrap;

      return {
        label: label,
        demand: dem,
        oeePct: oeeRes.OEE * 100,
        bottleneckUtilPct: bnRes.valid && bnRes.bottleneck ? bnRes.bottleneck.utilPct : 0,
        capacityGap: bnRes.valid ? bnRes.capacityGap : 0,
        downtimeBurn: downtimeBurn,
        lostMarginFromDowntime: lostMarginFromDowntime,
        copqScrap: copqScrap,
        totalShiftLoss: totalShiftLoss,
        annualizedExposure: totalShiftLoss * shiftsPerYear
      };
    }

    var base = evalScenario('Base Case', 1.0, 1.0, 1.0);
    var stress = evalScenario('Stress (+15% Dem, +25% Brk)', 1.15, 1.25, 1.2);
    var worst = evalScenario('Worst (+25% Dem, 2x Brk, +50% Scrap)', 1.25, 2.0, 1.5);

    return {
      valid: true,
      shiftsPerYear: shiftsPerYear,
      base: base,
      stress: stress,
      worst: worst,
      scenarios: [base, stress, worst]
    };
  }


  // -------------------------------------------------------------------------
  // 15. Skill 04: Bullwhip Variance Amplification & Risk Pooling
  // -------------------------------------------------------------------------
  function computeBullwhipAndPooling(input) {
    var demandStd = Math.max(0.0001, num(input && input.demandStd, 50));
    var orderStd = Math.max(0, num(input && input.orderStd, 120));
    var warehousesBefore = Math.max(1, Math.round(num(input && input.warehousesBefore, 4)));
    var warehousesAfter = Math.max(1, Math.round(num(input && input.warehousesAfter, 1)));
    var baseSafetyStock = Math.max(0, num(input && input.baseSafetyStock, 2000));

    var bullwhipRatio = (orderStd * orderStd) / (demandStd * demandStd);
    var poolFactor = Math.sqrt(warehousesAfter / warehousesBefore);
    var pooledSafetyStock = baseSafetyStock * poolFactor;
    var reductionPct = (1 - poolFactor) * 100;

    return {
      valid: true,
      bullwhipRatio: bullwhipRatio,
      poolFactor: poolFactor,
      pooledSafetyStock: pooledSafetyStock,
      reductionPct: reductionPct,
      unitsSaved: baseSafetyStock - pooledSafetyStock
    };
  }

  // -------------------------------------------------------------------------
  // 16. Skill 05: PMTS / GSD / SAM Derivation (1 TMU = 0.036 sec)
  // -------------------------------------------------------------------------
  function computeSAM(input) {
    var totalTmu = Math.max(0, num(input && input.totalTmu, 1200));
    var pfdPct = Math.max(0, num(input && input.pfdPct, 15));
    var shiftHours = Math.max(0.1, num(input && input.shiftHours, 8));
    var lineEffPct = Math.max(1, num(input && input.lineEffPct, 85));

    var basicSec = totalTmu * 0.036;
    var basicMin = basicSec / 60;
    var sam = basicMin * (1 + pfdPct / 100);
    var hourlyTarget100 = sam > 0 ? 60 / sam : 0;
    var shiftTargetAtEff = sam > 0 ? ((shiftHours * 60) / sam) * (lineEffPct / 100) : 0;

    return {
      valid: totalTmu > 0,
      totalTmu: totalTmu,
      basicSec: basicSec,
      basicMin: basicMin,
      sam: sam,
      hourlyTarget100: hourlyTarget100,
      shiftTargetAtEff: shiftTargetAtEff
    };
  }

  // -------------------------------------------------------------------------
  // 17. Skill 11: Gage R&R (Repeatability EV, Reproducibility AV, %GRR, ndc)
  // -------------------------------------------------------------------------
  function computeGageRR(input) {
    var ev = Math.max(0, num(input && input.ev, 0.008));
    var av = Math.max(0, num(input && input.av, 0.006));
    var pv = Math.max(0.0001, num(input && input.pv, 0.095));

    var grr = Math.sqrt(ev * ev + av * av);
    var tv = Math.sqrt(grr * grr + pv * pv);
    var pctGrr = tv > 0 ? (grr / tv) * 100 : 0;
    var ndc = grr > 0 ? Math.max(1, Math.floor(1.41 * (pv / grr))) : 99;
    var verdict = pctGrr < 10 ? 'Acceptable' : (pctGrr <= 30 ? 'Marginal' : 'Unacceptable');
    var dominant = ev >= av ? 'Repeatability (Gage/Equipment)' : 'Reproducibility (Operator/Method)';

    return { valid: true, ev: ev, av: av, pv: pv, grr: grr, tv: tv, pctGrr: pctGrr, ndc: ndc, verdict: verdict, dominant: dominant };
  }

  // -------------------------------------------------------------------------
  // 18. Skill 12: 2^3 Full Factorial DOE (Main Effects & Optimal Combination)
  // -------------------------------------------------------------------------
  function computeDOE2x3(yields) {
    // Standard order: (-,-,-), (+,-,-), (-,+,-), (+,+,-), (-,-,+), (+,-,+), (-,+,+), (+,+,+)
    var y = Array.isArray(yields) ? yields.map(Number) : [];
    if (y.length !== 8 || y.some(function (v) { return !Number.isFinite(v); })) {
      return { valid: false };
    }
    var signA = [-1, 1, -1, 1, -1, 1, -1, 1];
    var signB = [-1, -1, 1, 1, -1, -1, 1, 1];
    var signC = [-1, -1, -1, -1, 1, 1, 1, 1];

    function effect(signs) {
      var s = 0;
      for (var i = 0; i < 8; i++) s += signs[i] * y[i];
      return s / 4;
    }
    var effA = effect(signA);
    var effB = effect(signB);
    var effC = effect(signC);
    var effAB = effect(signA.map(function (a, i) { return a * signB[i]; }));
    var effAC = effect(signA.map(function (a, i) { return a * signC[i]; }));
    var effBC = effect(signB.map(function (b, i) { return b * signC[i]; }));

    var maxIdx = 0;
    for (var j = 1; j < 8; j++) if (y[j] > y[maxIdx]) maxIdx = j;

    return {
      valid: true,
      effA: effA,
      effB: effB,
      effC: effC,
      effAB: effAB,
      effAC: effAC,
      effBC: effBC,
      bestRunIndex: maxIdx + 1,
      bestYield: y[maxIdx],
      bestSettings: { A: signA[maxIdx] > 0 ? '+' : '-', B: signB[maxIdx] > 0 ? '+' : '-', C: signC[maxIdx] > 0 ? '+' : '-' }
    };
  }

  // -------------------------------------------------------------------------
  // 19. Skill 18: CapEx 5-Year DCF Financial Model (NPV, IRR, Payback)
  // -------------------------------------------------------------------------
  function computeCapexDCF(input) {
    var capex = Math.max(1, num(input && input.capex, 3000000));
    var annualCashFlow = num(input && input.annualCashFlow, 900000);
    var years = Math.max(1, Math.min(20, Math.round(num(input && input.years, 5))));
    var discountRatePct = Math.max(0, num(input && input.discountRatePct, 12));
    var r = discountRatePct / 100;

    function npvAt(rate) {
      var val = -capex;
      for (var t = 1; t <= years; t++) {
        val += annualCashFlow / Math.pow(1 + rate, t);
      }
      return val;
    }

    var npv = npvAt(r);
    var simplePayback = annualCashFlow > 0 ? capex / annualCashFlow : Infinity;

    // Bisection IRR solver
    var irrPct = null;
    if (annualCashFlow * years > capex) {
      var lo = -0.5, hi = 5.0;
      for (var iter = 0; iter < 60; iter++) {
        var mid = (lo + hi) / 2;
        if (npvAt(mid) > 0) lo = mid; else hi = mid;
      }
      irrPct = ((lo + hi) / 2) * 100;
    }

    return {
      valid: true,
      capex: capex,
      annualCashFlow: annualCashFlow,
      years: years,
      discountRatePct: discountRatePct,
      npv: npv,
      irrPct: irrPct,
      simplePaybackYears: simplePayback,
      approved: npv > 0
    };
  }

  // -------------------------------------------------------------------------
  // 20. Skill 20: Facility Layout Rectilinear Material Handling Score
  // -------------------------------------------------------------------------
  function computeLayoutScore(flows) {
    // flows: [{ from, to, freq, costPerUnitDist, x1, y1, x2, y2 }]
    var list = Array.isArray(flows) ? flows : [];
    var totalScore = 0;
    var rows = list.map(function (f) {
      var dist = Math.abs(num(f.x2, 0) - num(f.x1, 0)) + Math.abs(num(f.y2, 0) - num(f.y1, 0));
      var score = num(f.freq, 0) * num(f.costPerUnitDist, 1) * dist;
      totalScore += score;
      return { from: f.from, to: f.to, freq: num(f.freq, 0), dist: dist, score: score };
    });
    return { valid: rows.length > 0, totalScore: totalScore, rows: rows };
  }

  // -------------------------------------------------------------------------
  // 21. Skill 25: Job-Shop Scheduling (SPT/EDD & Johnson's Rule 2-Machine)
  // -------------------------------------------------------------------------
  function evalSingleMachineRule(jobs) {
    var t = 0;
    var flowSum = 0;
    var tardySum = 0;
    var tardyCount = 0;
    jobs.forEach(function (j) {
      t += num(j.proc, 0);
      flowSum += t;
      var tardy = Math.max(0, t - num(j.due, 0));
      tardySum += tardy;
      if (tardy > 0) tardyCount += 1;
    });
    var n = jobs.length || 1;
    return {
      sequence: jobs.map(function (j) { return j.id; }),
      meanFlowTime: flowSum / n,
      avgTardiness: tardySum / n,
      tardyJobs: tardyCount
    };
  }

  function computeScheduling(jobs) {
    var list = Array.isArray(jobs) ? jobs.slice() : [];
    if (!list.length) return { valid: false };
    var spt = evalSingleMachineRule(list.slice().sort(function (a, b) { return a.proc - b.proc; }));
    var edd = evalSingleMachineRule(list.slice().sort(function (a, b) { return a.due - b.due; }));
    var cr = evalSingleMachineRule(list.slice().sort(function (a, b) { return (a.due / Math.max(0.1, a.proc)) - (b.due / Math.max(0.1, b.proc)); }));
    return { valid: true, spt: spt, edd: edd, cr: cr };
  }

  function computeJohnsonsRule(jobs) {
    // jobs: [{ id, m1, m2 }]
    var rem = (Array.isArray(jobs) ? jobs : []).map(function (j) {
      return { id: j.id, m1: Math.max(0, num(j.m1, 0)), m2: Math.max(0, num(j.m2, 0)) };
    });
    if (!rem.length) return { valid: false };
    var front = [];
    var back = [];
    while (rem.length > 0) {
      var bestIdx = 0;
      var bestVal = Infinity;
      var onM1 = true;
      for (var i = 0; i < rem.length; i++) {
        if (rem[i].m1 < bestVal) { bestVal = rem[i].m1; bestIdx = i; onM1 = true; }
        if (rem[i].m2 < bestVal) { bestVal = rem[i].m2; bestIdx = i; onM1 = false; }
      }
      var picked = rem.splice(bestIdx, 1)[0];
      if (onM1) front.push(picked); else back.unshift(picked);
    }
    var seq = front.concat(back);
    var m1End = 0;
    var m2End = 0;
    var m2Idle = 0;
    seq.forEach(function (j) {
      m1End += j.m1;
      if (m1End > m2End) {
        m2Idle += (m1End - m2End);
        m2End = m1End;
      }
      m2End += j.m2;
    });
    return {
      valid: true,
      sequence: seq.map(function (j) { return j.id; }),
      makespan: m2End,
      m2IdleTime: m2Idle
    };
  }

  // -------------------------------------------------------------------------
  // 22. Skill 26: ISO 2859-1 Acceptance Sampling & AQL Lookup
  // -------------------------------------------------------------------------
  function computeAQLPlan(input) {
    var lotSize = Math.max(2, Math.round(num(input && input.lotSize, 4500)));
    var aqlMajor = num(input && input.aqlMajor, 1.5);
    var aqlMinor = num(input && input.aqlMinor, 4.0);

    // General Inspection Level II (ISO 2859-1 Table 1 & Table 2-A Normal)
    var code = 'L', n = 200;
    if (lotSize <= 90) { code = 'E'; n = 13; }
    else if (lotSize <= 150) { code = 'F'; n = 20; }
    else if (lotSize <= 280) { code = 'G'; n = 32; }
    else if (lotSize <= 500) { code = 'H'; n = 50; }
    else if (lotSize <= 1200) { code = 'J'; n = 80; }
    else if (lotSize <= 3200) { code = 'K'; n = 125; }
    else if (lotSize <= 10000) { code = 'L'; n = 200; }
    else if (lotSize <= 35000) { code = 'M'; n = 315; }
    else { code = 'N'; n = 500; }

    // Standard Normal Inspection Ac lookup table for common AQLs (1.0, 1.5, 2.5, 4.0)
    var acTable = {
      E: { '1': 0, '1.5': 0, '2.5': 1, '4': 1 },
      F: { '1': 0, '1.5': 1, '2.5': 1, '4': 2 },
      G: { '1': 1, '1.5': 1, '2.5': 2, '4': 3 },
      H: { '1': 1, '1.5': 2, '2.5': 3, '4': 5 },
      J: { '1': 2, '1.5': 3, '2.5': 5, '4': 7 },
      K: { '1': 3, '1.5': 5, '2.5': 7, '4': 10 },
      L: { '1': 5, '1.5': 7, '2.5': 10, '4': 14 },
      M: { '1': 7, '1.5': 10, '2.5': 14, '4': 21 },
      N: { '1': 10, '1.5': 14, '2.5': 21, '4': 21 }
    };

    function lookupAc(aql) {
      var key = String(aql);
      var row = acTable[code] || acTable.L;
      return Object.prototype.hasOwnProperty.call(row, key) ? row[key] : Math.max(0, Math.round(n * (aql / 100) * 1.8));
    }

    var acMajor = lookupAc(aqlMajor);
    var acMinor = lookupAc(aqlMinor);
    return {
      valid: true,
      lotSize: lotSize,
      codeLetter: code,
      sampleSize: n,
      major: { aql: aqlMajor, ac: acMajor, re: acMajor + 1 },
      minor: { aql: aqlMinor, ac: acMinor, re: acMinor + 1 }
    };
  }

  // -------------------------------------------------------------------------
  // 23. Skill 28: ABC-XYZ 9-Cell Inventory Classification
  // -------------------------------------------------------------------------
  function computeABCXYZ(items) {
    // items: [{ sku, annualQty, unitCost, meanDemand, stdDemand }]
    var list = (Array.isArray(items) ? items : []).map(function (it) {
      var auv = Math.max(0, num(it.annualQty, 0)) * Math.max(0, num(it.unitCost, 0));
      var mean = Math.max(0.0001, num(it.meanDemand, 1));
      var cv = Math.max(0, num(it.stdDemand, 0)) / mean;
      var xyz = cv < 0.25 ? 'X' : (cv <= 0.50 ? 'Y' : 'Z');
      return { sku: it.sku, auv: auv, cv: cv, xyz: xyz, abc: 'C', cell: 'CZ' };
    });
    if (!list.length) return { valid: false, items: [] };
    list.sort(function (a, b) { return b.auv - a.auv; });
    var totalAuv = list.reduce(function (s, x) { return s + x.auv; }, 0) || 1;
    var cum = 0;
    list.forEach(function (it) {
      var prevPct = (cum / totalAuv) * 100;
      cum += it.auv;
      it.abc = prevPct < 80 ? 'A' : (prevPct < 95 ? 'B' : 'C');
      it.cell = it.abc + it.xyz;
    });
    return { valid: true, totalAuv: totalAuv, items: list };
  }

  // -------------------------------------------------------------------------
  // 24. Skill 29: Standard Costing Variances (MPV/MUV) & Make-or-Buy
  // -------------------------------------------------------------------------
  function computeCostVarianceAndMakeBuy(input) {
    var units = Math.max(1, num(input && input.units, 1000));
    var stdQtyPerUnit = Math.max(0, num(input && input.stdQtyPerUnit, 2.5));
    var stdPrice = Math.max(0, num(input && input.stdPrice, 220));
    var actualQty = Math.max(0, num(input && input.actualQty, 2680));
    var actualPrice = Math.max(0, num(input && input.actualPrice, 212));

    var sq = units * stdQtyPerUnit;
    var mpv = actualQty * (actualPrice - stdPrice);
    var muv = stdPrice * (actualQty - sq);

    var buyPrice = Math.max(0, num(input && input.buyPrice, 450));
    var inHouseFixed = Math.max(0, num(input && input.inHouseFixed, 1200000));
    var inHouseVar = Math.max(0, num(input && input.inHouseVar, 290));
    var breakEvenQty = buyPrice > inHouseVar ? inHouseFixed / (buyPrice - inHouseVar) : Infinity;

    return {
      valid: true,
      sq: sq,
      mpv: mpv,
      mpvLabel: mpv <= 0 ? 'Favorable (Procurement)' : 'Unfavorable (Procurement)',
      muv: muv,
      muvLabel: muv <= 0 ? 'Favorable (Production)' : 'Unfavorable (Production)',
      totalMaterialVariance: mpv + muv,
      breakEvenQty: breakEvenQty
    };
  }

  // -------------------------------------------------------------------------
  // 25. Skill 30: NIOSH Lifting Equation (RWL & Lifting Index)
  // -------------------------------------------------------------------------
  function computeNIOSH(input) {
    var loadKg = Math.max(0, num(input && input.loadKg, 18));
    var H = Math.max(25, num(input && input.H, 40));
    var V = Math.max(0, num(input && input.V, 75));
    var D = Math.max(25, num(input && input.D, 25));
    var A = Math.max(0, Math.min(135, num(input && input.A, 45)));
    var FM = Math.max(0.01, Math.min(1, num(input && input.FM, 0.75)));
    var CM = Math.max(0.9, Math.min(1, num(input && input.CM, 1.0)));

    var LC = 23.0;
    var HM = Math.min(1.0, 25.0 / H);
    var VM = Math.max(0, 1.0 - 0.003 * Math.abs(V - 75.0));
    var DM = Math.min(1.0, 0.82 + 4.5 / D);
    var AM = Math.max(0, 1.0 - 0.0032 * A);
    var RWL = LC * HM * VM * DM * AM * FM * CM;
    var LI = RWL > 0 ? loadKg / RWL : Infinity;
    var risk = LI <= 1.0 ? 'Safe' : (LI <= 3.0 ? 'Elevated Risk' : 'High Injury Risk');

    var mults = [
      { name: 'HM (Horizontal)', val: HM },
      { name: 'VM (Vertical)', val: VM },
      { name: 'DM (Distance)', val: DM },
      { name: 'AM (Asymmetry)', val: AM },
      { name: 'FM (Frequency)', val: FM },
      { name: 'CM (Coupling)', val: CM }
    ].sort(function (a, b) { return a.val - b.val; });

    return {
      valid: true,
      LC: LC, HM: HM, VM: VM, DM: DM, AM: AM, FM: FM, CM: CM,
      RWL: RWL, LI: LI, risk: risk,
      lowestMultiplier: mults[0]
    };
  }

  global.LineDiagCalc = {
    computeOEE: computeOEE,
    parseStationCsv: parseStationCsv,
    computeDowntimePareto: computeDowntimePareto,
    computeBottleneck: computeBottleneck,
    computeRPW: computeRPW,
    computeTOC: computeTOC,
    computeKanban: computeKanban,
    computeLittlesLaw: computeLittlesLaw,
    computeSMED: computeSMED,
    computeVSM: computeVSM,
    computeFMEA: computeFMEA,
    computeSPC: computeSPC,
    computeForecast: computeForecast,
    computeSafetyStock: computeSafetyStock,
    computeDamageControl: computeDamageControl,
    computeBullwhipAndPooling: computeBullwhipAndPooling,
    computeSAM: computeSAM,
    computeGageRR: computeGageRR,
    computeDOE2x3: computeDOE2x3,
    computeCapexDCF: computeCapexDCF,
    computeLayoutScore: computeLayoutScore,
    computeScheduling: computeScheduling,
    computeJohnsonsRule: computeJohnsonsRule,
    computeAQLPlan: computeAQLPlan,
    computeABCXYZ: computeABCXYZ,
    computeCostVarianceAndMakeBuy: computeCostVarianceAndMakeBuy,
    computeNIOSH: computeNIOSH
  };
})(typeof window !== 'undefined' ? window : globalThis);
