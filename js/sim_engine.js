(function (global) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Numeric & Statistical Helpers
  // ---------------------------------------------------------------------------
  function num(val, fallback) {
    var n = Number(val);
    return Number.isFinite(n) ? n : (fallback === undefined ? 0 : fallback);
  }

  function hasValue(val) {
    return val !== undefined && val !== null && val !== '' && Number.isFinite(Number(val));
  }

  // Exact Student-t 97.5th percentile critical values t_{0.975, df} for df = 1..30
  var T_CRIT_975 = [
    0,
    12.706204736432095,
    4.302652729911275,
    3.182446305284263,
    2.7764451051977987,
    2.5705818366147395,
    2.4469118487916806,
    2.3646242510102993,
    2.3060041350333704,
    2.2621571627409915,
    2.2281388519649385,
    2.200985160082949,
    2.1788128296634177,
    2.1603686564610127,
    2.1447866879169273,
    2.131449545559323,
    2.1199052992210112,
    2.1098155778331806,
    2.10092204024096,
    2.093024054408263,
    2.0859634472658364,
    2.079613844727662,
    2.0738730679040147,
    2.0686576104190406,
    2.0638985616280205,
    2.059538552753294,
    2.055529438642871,
    2.0518305164802833,
    2.048407141795244,
    2.045229642132703,
    2.0422724563012373
  ];

  function tCrit(df) {
    var d = Math.floor(num(df, 0));
    if (d < 1) return 0;
    if (d <= 30) return T_CRIT_975[d];
    var z = 1.959963984540054;
    var z2 = z * z;
    var z3 = z2 * z;
    var z5 = z3 * z2;
    return z + (z3 + z) / (4 * d) + (5 * z5 + 16 * z3 + 3 * z) / (96 * d * d);
  }

  function computeCI(values) {
    var arr = Array.isArray(values) ? values : [];
    var n = arr.length;
    if (n === 0) {
      return { mean: 0, halfWidth: 0, lower: 0, upper: 0 };
    }
    var sum = 0;
    for (var i = 0; i < n; i++) sum += arr[i];
    var mean = sum / n;
    if (n < 2) {
      return { mean: mean, halfWidth: 0, lower: mean, upper: mean };
    }
    var sq = 0;
    for (var j = 0; j < n; j++) {
      var diff = arr[j] - mean;
      sq += diff * diff;
    }
    var std = Math.sqrt(sq / (n - 1));
    var hw = tCrit(n - 1) * std / Math.sqrt(n);
    return {
      mean: mean,
      halfWidth: hw,
      lower: mean - hw,
      upper: mean + hw
    };
  }

  // ---------------------------------------------------------------------------
  // Seeded Mulberry32 PRNG & Variates
  // ---------------------------------------------------------------------------
  function createRng(seed) {
    var a = (seed === undefined || seed === null) ? 42 : (Number(seed) >>> 0);
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function sampleExponential(mean, rng) {
    if (!(mean > 0)) return 0;
    return -mean * Math.log(Math.max(1e-12, 1 - rng()));
  }

  function sampleLognormal(mean, cv, rng) {
    if (!(mean > 0)) return 0;
    var c = Math.max(1e-6, num(cv, 0.15));
    var sigma = Math.sqrt(Math.log(1 + c * c));
    var mu = Math.log(mean) - 0.5 * sigma * sigma;
    var u1 = rng();
    var u2 = rng();
    var z = Math.sqrt(-2 * Math.log(Math.max(1e-12, 1 - u1))) * Math.cos(2 * Math.PI * u2);
    return Math.exp(mu + sigma * z);
  }

  function sampleCycleTime(stationCfg, rng) {
    if (stationCfg.distribution === 'fixed') {
      return stationCfg.meanCycleSec;
    }
    return Math.max(1e-9, sampleLognormal(stationCfg.meanCycleSec, stationCfg.cv, rng));
  }

  // ---------------------------------------------------------------------------
  // Binary Min-Heap Event Queue
  // ---------------------------------------------------------------------------
  var EVENT_PRIORITY = {
    REPAIR_DONE: 1,
    PROC_DONE: 2,
    SAMPLE: 3
  };

  function EventHeap() {
    this.items = [];
  }

  function compareEvents(a, b) {
    if (a.time !== b.time) return a.time - b.time;
    var pa = EVENT_PRIORITY[a.type] || 9;
    var pb = EVENT_PRIORITY[b.type] || 9;
    if (pa !== pb) return pa - pb;
    return a.seq - b.seq;
  }

  EventHeap.prototype.push = function (ev) {
    var arr = this.items;
    arr.push(ev);
    var idx = arr.length - 1;
    while (idx > 0) {
      var parent = (idx - 1) >> 1;
      if (compareEvents(arr[idx], arr[parent]) < 0) {
        var tmp = arr[idx];
        arr[idx] = arr[parent];
        arr[parent] = tmp;
        idx = parent;
      } else {
        break;
      }
    }
  };

  EventHeap.prototype.peek = function () {
    return this.items.length > 0 ? this.items[0] : null;
  };

  EventHeap.prototype.pop = function () {
    var arr = this.items;
    var len = arr.length;
    if (len === 0) return null;
    var top = arr[0];
    var last = arr.pop();
    if (len > 1) {
      arr[0] = last;
      var idx = 0;
      var half = (len - 1) >> 1;
      while (idx < half) {
        var left = (idx << 1) + 1;
        var right = left + 1;
        var smallest = left;
        if (right < arr.length && compareEvents(arr[right], arr[left]) < 0) {
          smallest = right;
        }
        if (compareEvents(arr[smallest], arr[idx]) < 0) {
          var tmp = arr[idx];
          arr[idx] = arr[smallest];
          arr[smallest] = tmp;
          idx = smallest;
        } else {
          break;
        }
      }
    }
    return top;
  };

  function overlapAfterWarmup(start, end, warmupSec) {
    if (end <= warmupSec || end <= start) return 0;
    return end - (start > warmupSec ? start : warmupSec);
  }

  function olsSlope(xs, ys) {
    var n = xs.length;
    if (n < 2) return 0;
    var xSum = 0;
    var ySum = 0;
    for (var i = 0; i < n; i++) {
      xSum += xs[i];
      ySum += ys[i];
    }
    var xMean = xSum / n;
    var yMean = ySum / n;
    var numSum = 0;
    var denSum = 0;
    for (var j = 0; j < n; j++) {
      var dx = xs[j] - xMean;
      numSum += dx * (ys[j] - yMean);
      denSum += dx * dx;
    }
    return denSum > 1e-12 ? numSum / denSum : 0;
  }

  // ---------------------------------------------------------------------------
  // R3: Discrete-Event / Finite-Buffer Serial Line Simulator
  // ---------------------------------------------------------------------------
  function runSerialLineOnce(config) {
    if (!config || !Array.isArray(config.stations) || config.stations.length < 2) {
      return { valid: false, error: 'At least 2 stations are required.', stationStats: [], bufferStats: [], wipProfile: [] };
    }
    var rawStations = config.stations;
    var n = rawStations.length;
    var rawBuffers = config.bufferCapacities;
    if (!Array.isArray(rawBuffers) || rawBuffers.length !== n - 1) {
      return { valid: false, error: 'bufferCapacities length must equal stations.length - 1.', stationStats: [], bufferStats: [], wipProfile: [] };
    }

    var bufferCaps = [];
    for (var b = 0; b < rawBuffers.length; b++) {
      var capRaw = Number(rawBuffers[b]);
      if (!Number.isFinite(capRaw) || capRaw < 1) {
        return { valid: false, error: 'All buffer capacities must be >= 1.', stationStats: [], bufferStats: [], wipProfile: [] };
      }
      bufferCaps.push(Math.floor(capRaw));
    }

    var stations = [];
    for (var s = 0; s < n; s++) {
      var st = rawStations[s] || {};
      var meanCycleSec = Number(st.meanCycleSec);
      if (!Number.isFinite(meanCycleSec) || meanCycleSec <= 0) {
        return { valid: false, error: 'All station meanCycleSec values must be > 0.', stationStats: [], bufferStats: [], wipProfile: [] };
      }
      var dist = st.distribution ? String(st.distribution).toLowerCase() : 'fixed';
      if (dist !== 'fixed' && dist !== 'lognormal') {
        return { valid: false, error: 'Unsupported distribution: ' + st.distribution, stationStats: [], bufferStats: [], wipProfile: [] };
      }
      var mtbfSec = hasValue(st.mtbfSec) ? Number(st.mtbfSec) : null;
      var mttrSec = hasValue(st.mttrSec) ? Number(st.mttrSec) : null;
      var hasBreakdowns = mtbfSec !== null && mttrSec !== null && mtbfSec > 0 && mttrSec > 0;
      stations.push({
        name: st.name ? String(st.name) : ('Station ' + (s + 1)),
        meanCycleSec: meanCycleSec,
        distribution: dist,
        cv: hasValue(st.cv) ? Math.max(1e-6, Number(st.cv)) : 0.15,
        mtbfSec: hasBreakdowns ? mtbfSec : null,
        mttrSec: hasBreakdowns ? mttrSec : null,
        hasBreakdowns: hasBreakdowns
      });
    }

    var simHours = hasValue(config.simHours) ? Number(config.simHours) : 10.0;
    var warmupHours = hasValue(config.warmupHours) ? Number(config.warmupHours) : 1.0;
    if (!Number.isFinite(simHours) || !Number.isFinite(warmupHours) || warmupHours < 0 || simHours <= warmupHours) {
      return { valid: false, error: 'Require 0 <= warmupHours < simHours.', stationStats: [], bufferStats: [], wipProfile: [] };
    }

    var sampleIntervalSec = hasValue(config.sampleIntervalSec) && Number(config.sampleIntervalSec) > 0
      ? Number(config.sampleIntervalSec)
      : 60.0;

    var seed = (config.seed === undefined || config.seed === null) ? 42 : (Number(config.seed) >>> 0);
    var rng = createRng(seed);

    var totalSec = simHours * 3600.0;
    var warmupSec = warmupHours * 3600.0;
    var obsSec = totalSec - warmupSec;
    var obsHours = obsSec / 3600.0;

    var heap = new EventHeap();
    var nextSeq = 1;

    // Station runtime state
    var stStates = [];
    for (var i = 0; i < n; i++) {
      stStates.push({
        state: 'INIT',
        stateStart: 0,
        remProc: 0,
        willFailAfterChunk: false,
        timeToFail: stations[i].hasBreakdowns ? sampleExponential(stations[i].mtbfSec, rng) : Infinity,
        busyTime: 0,
        starveTime: 0,
        blockTime: 0,
        downTime: 0
      });
    }

    // Buffer runtime state
    var buffers = [];
    for (var k = 0; k < n - 1; k++) {
      buffers.push({
        index: k,
        label: 'B' + (k + 1) + ' (' + stations[k].name + ' -> ' + stations[k + 1].name + ')',
        capacity: bufferCaps[k],
        count: 0,
        lastT: 0,
        occArea: 0,
        maxOccupancy: 0,
        fullTime: 0,
        emptyTime: 0
      });
    }

    var currentWip = 0;
    var wipArea = 0;
    var lastWipT = 0;
    var maxWip = 0;
    var completedUnits = 0;
    var wipProfile = [];

    function pushEvent(time, type, stationIdx) {
      heap.push({
        time: time,
        seq: nextSeq++,
        type: type,
        stationIdx: stationIdx
      });
    }

    function recordWipChange(delta, now) {
      var dt = overlapAfterWarmup(lastWipT, now, warmupSec);
      if (dt > 0) {
        wipArea += currentWip * dt;
        if (currentWip > maxWip) maxWip = currentWip;
      }
      lastWipT = now;
      currentWip += delta;
    }

    function setBufferCount(bufIdx, newCount, now) {
      var buf = buffers[bufIdx];
      var dt = overlapAfterWarmup(buf.lastT, now, warmupSec);
      if (dt > 0) {
        buf.occArea += buf.count * dt;
        if (buf.count > buf.maxOccupancy) buf.maxOccupancy = buf.count;
        if (buf.count === buf.capacity) buf.fullTime += dt;
        if (buf.count === 0) buf.emptyTime += dt;
      }
      buf.lastT = now;
      buf.count = newCount;
    }

    function setStationState(idx, newState, now) {
      var st = stStates[idx];
      var dt = overlapAfterWarmup(st.stateStart, now, warmupSec);
      if (dt > 0) {
        if (st.state === 'BUSY') st.busyTime += dt;
        else if (st.state === 'STARVED') st.starveTime += dt;
        else if (st.state === 'BLOCKED') st.blockTime += dt;
        else if (st.state === 'DOWN') st.downTime += dt;
      }
      st.state = newState;
      st.stateStart = now;
    }

    function scheduleNextWorkStep(idx, now) {
      var st = stStates[idx];
      var cfg = stations[idx];
      if (st.remProc <= 1e-12) {
        st.remProc = 0;
        releasePart(idx, now);
        return;
      }
      if (cfg.hasBreakdowns && st.remProc >= st.timeToFail) {
        var runChunk = st.timeToFail;
        setStationState(idx, 'BUSY', now);
        st.remProc -= runChunk;
        st.willFailAfterChunk = true;
        pushEvent(now + runChunk, 'PROC_DONE', idx);
      } else {
        var procDur = st.remProc;
        setStationState(idx, 'BUSY', now);
        if (cfg.hasBreakdowns) {
          st.timeToFail -= procDur;
        }
        st.remProc = 0;
        st.willFailAfterChunk = false;
        pushEvent(now + procDur, 'PROC_DONE', idx);
      }
    }

    function startProcessing(idx, now) {
      stStates[idx].remProc = sampleCycleTime(stations[idx], rng);
      scheduleNextWorkStep(idx, now);
    }

    function acquireAndCascade(startIdx, now) {
      var idx = startIdx;
      while (idx >= 0) {
        if (idx === 0) {
          recordWipChange(1, now);
          startProcessing(0, now);
          break;
        }
        var upBuf = buffers[idx - 1];
        if (upBuf.count > 0) {
          setBufferCount(idx - 1, upBuf.count - 1, now);
          startProcessing(idx, now);
          if (stStates[idx - 1].state === 'BLOCKED') {
            setBufferCount(idx - 1, upBuf.count + 1, now);
            idx = idx - 1;
            continue;
          }
          break;
        } else {
          setStationState(idx, 'STARVED', now);
          break;
        }
      }
    }

    function releasePart(idx, now) {
      if (idx < n - 1) {
        var downBuf = buffers[idx];
        if (downBuf.count < downBuf.capacity) {
          setBufferCount(idx, downBuf.count + 1, now);
          acquireAndCascade(idx, now);
          if (stStates[idx + 1].state === 'STARVED' && downBuf.count > 0) {
            acquireAndCascade(idx + 1, now);
          }
        } else {
          setStationState(idx, 'BLOCKED', now);
        }
      } else {
        recordWipChange(-1, now);
        if (now >= warmupSec) {
          completedUnits += 1;
        }
        acquireAndCascade(idx, now);
      }
    }

    // Initialize simulation at t = 0
    for (var j = 1; j < n; j++) {
      setStationState(j, 'STARVED', 0);
    }
    acquireAndCascade(0, 0);

    var sampleIdx = 1;
    var firstSampleT = sampleIdx * sampleIntervalSec;
    if (firstSampleT <= totalSec) {
      pushEvent(firstSampleT, 'SAMPLE', -1);
    }

    // Main DES Event Loop
    while (true) {
      var nextEv = heap.peek();
      if (!nextEv || nextEv.time > totalSec) break;
      heap.pop();
      var now = nextEv.time;
      var sIdx = nextEv.stationIdx;

      if (nextEv.type === 'PROC_DONE') {
        var st = stStates[sIdx];
        if (st.willFailAfterChunk) {
          st.willFailAfterChunk = false;
          var repair = sampleExponential(stations[sIdx].mttrSec, rng);
          setStationState(sIdx, 'DOWN', now);
          pushEvent(now + repair, 'REPAIR_DONE', sIdx);
        } else {
          releasePart(sIdx, now);
        }
      } else if (nextEv.type === 'REPAIR_DONE') {
        stStates[sIdx].timeToFail = sampleExponential(stations[sIdx].mtbfSec, rng);
        scheduleNextWorkStep(sIdx, now);
      } else if (nextEv.type === 'SAMPLE') {
        var levels = [];
        for (var bi = 0; bi < buffers.length; bi++) {
          levels.push(buffers[bi].count);
        }
        wipProfile.push({
          timeMin: now / 60.0,
          totalWip: currentWip,
          bufferLevels: levels
        });
        sampleIdx += 1;
        var nextSampleT = sampleIdx * sampleIntervalSec;
        if (nextSampleT <= totalSec) {
          pushEvent(nextSampleT, 'SAMPLE', -1);
        }
      }
    }

    // Finalize all open intervals up to totalSec
    var finalWipDt = overlapAfterWarmup(lastWipT, totalSec, warmupSec);
    if (finalWipDt > 0) {
      wipArea += currentWip * finalWipDt;
      if (currentWip > maxWip) maxWip = currentWip;
    }

    var stationStats = [];
    for (var si = 0; si < n; si++) {
      setStationState(si, stStates[si].state, totalSec);
      var stEnd = stStates[si];
      stationStats.push({
        name: stations[si].name,
        utilizationPct: (stEnd.busyTime / obsSec) * 100.0,
        starvingPct: (stEnd.starveTime / obsSec) * 100.0,
        blockingPct: (stEnd.blockTime / obsSec) * 100.0,
        downtimePct: (stEnd.downTime / obsSec) * 100.0
      });
    }

    var bufferStats = [];
    for (var bk = 0; bk < buffers.length; bk++) {
      var bufEnd = buffers[bk];
      setBufferCount(bk, bufEnd.count, totalSec);
      bufferStats.push({
        index: bufEnd.index,
        label: bufEnd.label,
        capacity: bufEnd.capacity,
        avgOccupancy: bufEnd.occArea / obsSec,
        maxOccupancy: bufEnd.maxOccupancy,
        fullPct: (bufEnd.fullTime / obsSec) * 100.0,
        emptyPct: (bufEnd.emptyTime / obsSec) * 100.0
      });
    }

    // Compute WIP growth per hour (OLS slope over post-warmup wipProfile)
    var postXs = [];
    var postYs = [];
    var warmupMin = warmupHours * 60.0;
    for (var wi = 0; wi < wipProfile.length; wi++) {
      if (wipProfile[wi].timeMin >= warmupMin - 1e-9) {
        postXs.push(wipProfile[wi].timeMin / 60.0);
        postYs.push(wipProfile[wi].totalWip);
      }
    }
    var wipGrowthPerHour = postXs.length >= 2 ? olsSlope(postXs, postYs) : 0;

    return {
      valid: true,
      seed: seed,
      simHours: simHours,
      warmupHours: warmupHours,
      obsHours: obsHours,
      completedUnits: completedUnits,
      throughputPerHour: completedUnits / obsHours,
      avgWip: wipArea / obsSec,
      maxWip: maxWip,
      wipGrowthPerHour: wipGrowthPerHour,
      stationStats: stationStats,
      bufferStats: bufferStats,
      wipProfile: wipProfile
    };
  }

  function runSerialLineSim(config) {
    var replications = hasValue(config && config.replications) ? Math.floor(Number(config.replications)) : 10;
    if (!Number.isFinite(replications) || replications < 1) {
      return { valid: false, error: 'replications must be >= 1.', stationMeans: [], bufferMeans: [], representativeRun: null };
    }
    var baseSeed = (config && config.baseSeed !== undefined && config.baseSeed !== null)
      ? (Number(config.baseSeed) >>> 0)
      : 42;

    var runs = [];
    var throughputs = [];
    var avgWips = [];

    for (var r = 0; r < replications; r++) {
      var repSeed = (baseSeed + r) >>> 0;
      var repCfg = {
        stations: config.stations,
        bufferCapacities: config.bufferCapacities,
        simHours: config.simHours,
        warmupHours: config.warmupHours,
        sampleIntervalSec: config.sampleIntervalSec,
        seed: repSeed
      };
      var res = runSerialLineOnce(repCfg);
      if (!res.valid) {
        return { valid: false, error: res.error, stationMeans: [], bufferMeans: [], representativeRun: null };
      }
      runs.push(res);
      throughputs.push(res.throughputPerHour);
      avgWips.push(res.avgWip);
    }

    var throughputCI = computeCI(throughputs);
    var avgWipCI = computeCI(avgWips);

    var nStations = runs[0].stationStats.length;
    var stationMeans = [];
    for (var si = 0; si < nStations; si++) {
      var uSum = 0, sSum = 0, bSum = 0, dSum = 0;
      for (var ri = 0; ri < replications; ri++) {
        var st = runs[ri].stationStats[si];
        uSum += st.utilizationPct;
        sSum += st.starvingPct;
        bSum += st.blockingPct;
        dSum += st.downtimePct;
      }
      stationMeans.push({
        name: runs[0].stationStats[si].name,
        utilizationPct: uSum / replications,
        starvingPct: sSum / replications,
        blockingPct: bSum / replications,
        downtimePct: dSum / replications
      });
    }

    var nBuffers = runs[0].bufferStats.length;
    var bufferMeans = [];
    for (var bi = 0; bi < nBuffers; bi++) {
      var occSum = 0, maxOccSum = 0, fullSum = 0, emptySum = 0;
      for (var rj = 0; rj < replications; rj++) {
        var bf = runs[rj].bufferStats[bi];
        occSum += bf.avgOccupancy;
        maxOccSum += bf.maxOccupancy;
        fullSum += bf.fullPct;
        emptySum += bf.emptyPct;
      }
      bufferMeans.push({
        index: runs[0].bufferStats[bi].index,
        label: runs[0].bufferStats[bi].label,
        capacity: runs[0].bufferStats[bi].capacity,
        avgOccupancy: occSum / replications,
        maxOccupancy: maxOccSum / replications,
        fullPct: fullSum / replications,
        emptyPct: emptySum / replications
      });
    }

    // Pick replication closest to mean throughput as representative run
    var bestIdx = 0;
    var bestDist = Infinity;
    for (var rk = 0; rk < replications; rk++) {
      var dist = Math.abs(runs[rk].throughputPerHour - throughputCI.mean);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = rk;
      }
    }

    return {
      valid: true,
      replications: replications,
      baseSeed: baseSeed,
      throughputCI: throughputCI,
      avgWipCI: avgWipCI,
      stationMeans: stationMeans,
      bufferMeans: bufferMeans,
      representativeRun: runs[bestIdx]
    };
  }

  function compareBufferScenarios(baseConfig, targetBufferIndex, candidateSizes) {
    if (!baseConfig || !Array.isArray(baseConfig.bufferCapacities) || !Array.isArray(candidateSizes)) {
      return [];
    }
    var idx = Math.floor(num(targetBufferIndex, -1));
    if (idx < 0 || idx >= baseConfig.bufferCapacities.length) {
      return [];
    }

    var baseSeed = (baseConfig.baseSeed !== undefined && baseConfig.baseSeed !== null)
      ? (Number(baseConfig.baseSeed) >>> 0)
      : 42;

    // Deduplicate and sort candidate sizes ascending
    var seen = {};
    var sizes = [];
    for (var i = 0; i < candidateSizes.length; i++) {
      var sz = Math.floor(Number(candidateSizes[i]));
      if (Number.isFinite(sz) && sz >= 1 && !seen[sz]) {
        seen[sz] = true;
        sizes.push(sz);
      }
    }
    sizes.sort(function (a, b) { return a - b; });

    var comparisons = [];
    for (var k = 0; k < sizes.length; k++) {
      var capVal = sizes[k];
      var caps = baseConfig.bufferCapacities.slice();
      caps[idx] = capVal;
      var scenarioCfg = {
        stations: baseConfig.stations,
        bufferCapacities: caps,
        simHours: baseConfig.simHours,
        warmupHours: baseConfig.warmupHours,
        sampleIntervalSec: baseConfig.sampleIntervalSec,
        replications: baseConfig.replications,
        baseSeed: baseSeed
      };
      var sim = runSerialLineSim(scenarioCfg);
      if (sim.valid) {
        comparisons.push({
          bufferSize: capVal,
          targetBufferIndex: idx,
          bufferCapacities: caps,
          throughputMean: sim.throughputCI.mean,
          throughputCI: sim.throughputCI,
          avgWipMean: sim.avgWipCI.mean,
          avgWipCI: sim.avgWipCI,
          stationMeans: sim.stationMeans,
          bufferMeans: sim.bufferMeans,
          representativeRun: sim.representativeRun
        });
      }
    }

    comparisons.sort(function (a, b) { return a.bufferSize - b.bufferSize; });
    return comparisons;
  }

  // ---------------------------------------------------------------------------
  // R6: Dynamic Bottleneck Detection & Workload Rerouting
  // ---------------------------------------------------------------------------
  function resolveCycleSec(st) {
    if (hasValue(st && st.cycleSec)) return Math.max(0, num(st.cycleSec, 0));
    if (hasValue(st && st.meanCycleSec)) return Math.max(0, num(st.meanCycleSec, 0));
    if (hasValue(st && st.cycleMin)) return Math.max(0, num(st.cycleMin, 0) * 60);
    return 0;
  }

  function sortSnapshotsChrono(snapshots) {
    if (!Array.isArray(snapshots) || snapshots.length === 0) return [];
    return snapshots.map(function (s, idx) {
      var ts = s && s.timestamp ? Date.parse(s.timestamp) : NaN;
      return { snap: s, ts: ts, idx: idx };
    }).sort(function (a, b) {
      if (Number.isFinite(a.ts) && Number.isFinite(b.ts) && a.ts !== b.ts) {
        return a.ts - b.ts;
      }
      return a.idx - b.idx;
    }).map(function (item) { return item.snap; });
  }

  function analyzeDynamicBottlenecks(input) {
    var rawStations = Array.isArray(input && input.stations) ? input.stations : [];
    var demand = num(input && input.demand, 0);
    var availableTimeSec = num(input && input.availableTimeSec, 0);

    if (rawStations.length === 0 || demand <= 0 || availableTimeSec <= 0) {
      return {
        valid: false,
        error: 'stations, demand > 0, and availableTimeSec > 0 are required.',
        nominalBottleneck: null,
        effectiveBottleneck: null,
        isShifting: false,
        leadTimeToBreachShifts: null,
        alerts: [],
        stationEffective: []
      };
    }

    var taktSec = availableTimeSec / demand;
    var stationEffective = [];
    var nomIdx = 0;
    var effIdx = 0;

    for (var i = 0; i < rawStations.length; i++) {
      var st = rawStations[i] || {};
      var name = st.name ? String(st.name) : ('Station ' + (i + 1));
      var nominalCycleSec = resolveCycleSec(st);
      var mtbfSec = hasValue(st.mtbfSec) ? Number(st.mtbfSec) : 0;
      var mttrSec = hasValue(st.mttrSec) ? Number(st.mttrSec) : 0;
      var breakdownMin = hasValue(st.breakdownMin) ? Math.max(0, Number(st.breakdownMin)) : 0;
      var changeoverMin = hasValue(st.changeoverMin) ? Math.max(0, Number(st.changeoverMin)) : 0;

      var availFactor = 1.0;
      if (mtbfSec > 0 && mttrSec > 0) {
        availFactor = mtbfSec / (mtbfSec + mttrSec);
      } else if ((breakdownMin > 0 || changeoverMin > 0) && availableTimeSec > 0) {
        availFactor = Math.max(0.1, 1.0 - ((breakdownMin + changeoverMin) * 60.0) / availableTimeSec);
      }

      var effectiveCycleSec = nominalCycleSec / availFactor;
      var effectiveUtilPct = taktSec > 0 ? (effectiveCycleSec / taktSec) * 100.0 : 0;
      var bufferCap = hasValue(st.bufferCap) ? Number(st.bufferCap) : 0;
      var wipUpstream = hasValue(st.wipUpstream) ? Math.max(0, Number(st.wipUpstream)) : 0;
      var wipPressurePct = bufferCap > 0 ? (wipUpstream / bufferCap) * 100.0 : 0;

      var rec = {
        name: name,
        nominalCycleSec: nominalCycleSec,
        effectiveCycleSec: effectiveCycleSec,
        effectiveUtilPct: effectiveUtilPct,
        wipPressurePct: wipPressurePct
      };
      stationEffective.push(rec);

      if (nominalCycleSec > stationEffective[nomIdx].nominalCycleSec) {
        nomIdx = i;
      }
      if (effectiveCycleSec > stationEffective[effIdx].effectiveCycleSec) {
        effIdx = i;
      }
    }

    var nominalBottleneck = {
      name: stationEffective[nomIdx].name,
      index: nomIdx,
      nominalCycleSec: stationEffective[nomIdx].nominalCycleSec,
      effectiveCycleSec: stationEffective[nomIdx].effectiveCycleSec,
      effectiveUtilPct: stationEffective[nomIdx].effectiveUtilPct
    };

    var effectiveBottleneck = {
      name: stationEffective[effIdx].name,
      index: effIdx,
      nominalCycleSec: stationEffective[effIdx].nominalCycleSec,
      effectiveCycleSec: stationEffective[effIdx].effectiveCycleSec,
      effectiveUtilPct: stationEffective[effIdx].effectiveUtilPct
    };

    // Snapshot-based leadTimeToBreachShifts calculation
    var snapshots = sortSnapshotsChrono(input && input.snapshots);
    var leadTimeToBreachShifts = null;
    var bnUtil = effectiveBottleneck.effectiveUtilPct;

    if (bnUtil >= 100.0) {
      leadTimeToBreachShifts = 0;
    } else if (snapshots.length >= 2) {
      var snapXs = [];
      var snapYs = [];
      for (var si = 0; si < snapshots.length; si++) {
        if (hasValue(snapshots[si] && snapshots[si].bottleneckUtilPct)) {
          snapXs.push(snapXs.length);
          snapYs.push(Number(snapshots[si].bottleneckUtilPct));
        }
      }
      if (snapXs.length >= 2) {
        var slopePerShift = olsSlope(snapXs, snapYs);
        if (slopePerShift > 1e-6) {
          leadTimeToBreachShifts = (100.0 - bnUtil) / slopePerShift;
        }
      }
    }

    var alerts = [];
    var alertSeq = 1;
    var simResult = input && input.simResult ? input.simResult : null;
    var simStations = simResult
      ? (Array.isArray(simResult.stationMeans) ? simResult.stationMeans : (Array.isArray(simResult.stationStats) ? simResult.stationStats : null))
      : null;

    // 1. SHIFTING_BOTTLENECK
    var simTopUtil = null;
    var simTopImpact = null;
    if (simStations && simStations.length > 0) {
      for (var ssi = 0; ssi < simStations.length; ssi++) {
        var ss = simStations[ssi];
        if (!simTopUtil || num(ss.utilizationPct, 0) > num(simTopUtil.utilizationPct, 0)) {
          simTopUtil = ss;
        }
        var activeAndDown = num(ss.utilizationPct, 0) + num(ss.downtimePct, 0);
        if (!simTopImpact || activeAndDown > (num(simTopImpact.utilizationPct, 0) + num(simTopImpact.downtimePct, 0))) {
          simTopImpact = ss;
        }
      }
    }

    var effectiveShifted = effectiveBottleneck.name !== nominalBottleneck.name;
    var simShifted = false;
    var simShiftStation = null;
    if (simTopUtil && num(simTopUtil.utilizationPct, 0) > 0 && simTopUtil.name !== nominalBottleneck.name) {
      simShifted = true;
      simShiftStation = simTopUtil.name;
    } else if (simTopImpact && num(simTopImpact.downtimePct, 0) > 0 && simTopImpact.name !== nominalBottleneck.name) {
      // Check if downtime + utilization makes another station the effective constraint or starves downstream
      var nomSim = null;
      for (var nsi = 0; nsi < simStations.length; nsi++) {
        if (simStations[nsi].name === nominalBottleneck.name) { nomSim = simStations[nsi]; break; }
      }
      if (nomSim && (num(simTopImpact.utilizationPct, 0) + num(simTopImpact.downtimePct, 0)) > (num(nomSim.utilizationPct, 0) + num(nomSim.downtimePct, 0)) + 1e-6) {
        simShifted = true;
        simShiftStation = simTopImpact.name;
      }
    }

    var isShifting = effectiveShifted || simShifted;
    if (isShifting) {
      var shiftTarget = effectiveShifted ? effectiveBottleneck.name : simShiftStation;
      alerts.push({
        id: 'alert-shift-' + (alertSeq++),
        severity: effectiveBottleneck.effectiveUtilPct >= 100 ? 'CRITICAL' : 'HIGH',
        triggerType: 'SHIFTING_BOTTLENECK',
        station: shiftTarget,
        message: 'Constraint shifted from nominal bottleneck "' + nominalBottleneck.name + '" (' +
          nominalBottleneck.nominalCycleSec.toFixed(1) + 's) to "' + shiftTarget + '".',
        leadTimeToBreachShifts: leadTimeToBreachShifts,
        recommendedAction: 'Offload work or stabilize reliability/changeovers at "' + shiftTarget + '" and rebalance line.'
      });
    }

    // 2. BUFFER_SATURATION
    var saturatedStations = {};
    for (var bi = 0; bi < stationEffective.length; bi++) {
      var se = stationEffective[bi];
      if (se.wipPressurePct >= 85.0) {
        saturatedStations[se.name] = true;
        alerts.push({
          id: 'alert-buf-' + (alertSeq++),
          severity: se.wipPressurePct >= 100.0 ? 'CRITICAL' : 'HIGH',
          triggerType: 'BUFFER_SATURATION',
          station: se.name,
          message: 'Upstream WIP pressure at "' + se.name + '" reached ' + se.wipPressurePct.toFixed(1) + '% of buffer capacity.',
          leadTimeToBreachShifts: leadTimeToBreachShifts,
          recommendedAction: 'Cap upstream release (CONWIP/Kanban) or expand buffer / relieve "' + se.name + '".'
        });
      }
    }
    if (simStations) {
      for (var sbi = 0; sbi < simStations.length; sbi++) {
        var sbs = simStations[sbi];
        if (num(sbs.blockingPct, 0) >= 15.0 && !saturatedStations[sbs.name]) {
          saturatedStations[sbs.name] = true;
          alerts.push({
            id: 'alert-buf-' + (alertSeq++),
            severity: num(sbs.blockingPct, 0) >= 30.0 ? 'CRITICAL' : 'HIGH',
            triggerType: 'BUFFER_SATURATION',
            station: sbs.name,
            message: 'Simulated blocking at "' + sbs.name + '" is ' + num(sbs.blockingPct, 0).toFixed(1) + '% (>= 15% threshold).',
            leadTimeToBreachShifts: leadTimeToBreachShifts,
            recommendedAction: 'Increase downstream buffer capacity or accelerate downstream cycle time after "' + sbs.name + '".'
          });
        }
      }
    }

    // 3. AVAILABILITY_DRIFT
    if (snapshots.length >= 3) {
      var nSnap = snapshots.length;
      var sA = snapshots[nSnap - 3];
      var sB = snapshots[nSnap - 2];
      var sC = snapshots[nSnap - 1];

      var hasOee = hasValue(sA && sA.oeePct) && hasValue(sB && sB.oeePct) && hasValue(sC && sC.oeePct);
      var monotonicOeeDrop = hasOee && (Number(sA.oeePct) > Number(sB.oeePct)) && (Number(sB.oeePct) > Number(sC.oeePct));

      var hasUtil = hasValue(sA && sA.bottleneckUtilPct) && hasValue(sB && sB.bottleneckUtilPct) && hasValue(sC && sC.bottleneckUtilPct);
      var latestSnapUtil = hasValue(sC && sC.bottleneckUtilPct) ? Number(sC.bottleneckUtilPct) : bnUtil;
      var risingHighUtil = hasUtil &&
        (Number(sA.bottleneckUtilPct) < Number(sB.bottleneckUtilPct)) &&
        (Number(sB.bottleneckUtilPct) < Number(sC.bottleneckUtilPct)) &&
        latestSnapUtil > 85.0;

      if (monotonicOeeDrop || risingHighUtil) {
        var driftStation = (sC && sC.bottleneckStation) ? String(sC.bottleneckStation) : effectiveBottleneck.name;
        var driftReason = monotonicOeeDrop && risingHighUtil
          ? 'Monotonic OEE decline and rising bottleneck utilization (' + latestSnapUtil.toFixed(1) + '%)'
          : (monotonicOeeDrop
            ? 'Monotonic OEE drop across last 3 shifts (' + Number(sA.oeePct).toFixed(1) + '% -> ' + Number(sC.oeePct).toFixed(1) + '%)'
            : 'Rising bottleneck utilization (' + Number(sA.bottleneckUtilPct).toFixed(1) + '% -> ' + latestSnapUtil.toFixed(1) + '%) trending toward 100%');
        alerts.push({
          id: 'alert-drift-' + (alertSeq++),
          severity: (leadTimeToBreachShifts !== null && leadTimeToBreachShifts <= 2) ? 'CRITICAL' : 'HIGH',
          triggerType: 'AVAILABILITY_DRIFT',
          station: driftStation,
          message: driftReason + ' at "' + driftStation + '".',
          leadTimeToBreachShifts: leadTimeToBreachShifts,
          recommendedAction: 'Schedule preventive maintenance inspection and create a CMMS work order for "' + driftStation + '".'
        });
      }
    }

    // 4. WIP_SURGE
    if (simResult) {
      var wipGrowth = hasValue(simResult.wipGrowthPerHour)
        ? Number(simResult.wipGrowthPerHour)
        : (simResult.representativeRun && hasValue(simResult.representativeRun.wipGrowthPerHour)
          ? Number(simResult.representativeRun.wipGrowthPerHour)
          : 0);
      var simAvgWip = hasValue(simResult.avgWip)
        ? Number(simResult.avgWip)
        : (simResult.avgWipCI && hasValue(simResult.avgWipCI.mean) ? Number(simResult.avgWipCI.mean) : 0);

      var sumBufCap = 0;
      var simBufArr = Array.isArray(simResult.bufferMeans) ? simResult.bufferMeans : (Array.isArray(simResult.bufferStats) ? simResult.bufferStats : null);
      if (simBufArr) {
        for (var bci = 0; bci < simBufArr.length; bci++) {
          sumBufCap += Math.max(0, num(simBufArr[bci].capacity, 0));
        }
      } else {
        for (var sci = 0; sci < rawStations.length; sci++) {
          sumBufCap += Math.max(0, num(rawStations[sci].bufferCap, 0));
        }
      }

      var growthExceeded = wipGrowth > 0.5;
      var wipCapExceeded = sumBufCap > 0 && simAvgWip > 1.5 * sumBufCap;

      if (growthExceeded || wipCapExceeded) {
        var surgeParts = [];
        if (growthExceeded) surgeParts.push('WIP growth ' + wipGrowth.toFixed(2) + ' u/hr (> 0.5)');
        if (wipCapExceeded) surgeParts.push('Avg WIP ' + simAvgWip.toFixed(1) + ' u > 1.5x buffer cap (' + (1.5 * sumBufCap).toFixed(1) + ')');
        alerts.push({
          id: 'alert-wip-' + (alertSeq++),
          severity: wipCapExceeded ? 'HIGH' : 'MODERATE',
          triggerType: 'WIP_SURGE',
          station: effectiveBottleneck.name,
          message: 'WIP surge detected: ' + surgeParts.join('; ') + '.',
          leadTimeToBreachShifts: leadTimeToBreachShifts,
          recommendedAction: 'Throttle line release rate to match "' + effectiveBottleneck.name + '" throughput and clear blocked WIP.'
        });
      }
    }

    return {
      valid: true,
      taktSec: taktSec,
      nominalBottleneck: nominalBottleneck,
      effectiveBottleneck: effectiveBottleneck,
      isShifting: isShifting,
      leadTimeToBreachShifts: leadTimeToBreachShifts,
      alerts: alerts,
      stationEffective: stationEffective
    };
  }

  function computeReroutingPlan(stations, alternateRoutes, demand, availableTimeSec) {
    var rawStations = Array.isArray(stations) ? stations : [];
    var routes = Array.isArray(alternateRoutes) ? alternateRoutes : [];
    var dem = Number(demand);
    var availSec = Number(availableTimeSec);

    if (rawStations.length === 0 || !Number.isFinite(dem) || dem <= 0 || !Number.isFinite(availSec) || availSec <= 0) {
      return { valid: false, error: 'Non-empty stations, demand > 0, and availableTimeSec > 0 are required.' };
    }

    var stationMap = {};
    var beforeList = [];
    for (var i = 0; i < rawStations.length; i++) {
      var st = rawStations[i] || {};
      var name = st.name ? String(st.name) : ('Station ' + (i + 1));
      if (stationMap[name] !== undefined) {
        return { valid: false, error: 'Duplicate station name: ' + name };
      }
      var ct = resolveCycleSec(st);
      if (!Number.isFinite(ct) || ct <= 0) {
        return { valid: false, error: 'All stations must have cycleSec > 0.' };
      }
      stationMap[name] = i;
      beforeList.push({ name: name, cycleSec: ct });
    }

    // Validate routes upfront
    for (var r = 0; r < routes.length; r++) {
      var rt = routes[r] || {};
      var fromName = rt.fromStation ? String(rt.fromStation) : '';
      var toName = rt.toStation ? String(rt.toStation) : '';
      if (!fromName || !toName) {
        return { valid: false, error: 'Each route must specify fromStation and toStation.' };
      }
      if (fromName === toName) {
        return { valid: false, error: 'fromStation and toStation cannot be identical (' + fromName + ').' };
      }
      if (stationMap[fromName] === undefined || stationMap[toName] === undefined) {
        return { valid: false, error: 'Route references unknown station: ' + (stationMap[fromName] === undefined ? fromName : toName) };
      }
    }

    var taktSec = availSec / dem;

    // Before state
    var oldBnIdx = 0;
    for (var bi = 1; bi < beforeList.length; bi++) {
      if (beforeList[bi].cycleSec > beforeList[oldBnIdx].cycleSec) oldBnIdx = bi;
    }
    var oldBn = {
      name: beforeList[oldBnIdx].name,
      cycleSec: beforeList[oldBnIdx].cycleSec,
      utilPct: (beforeList[oldBnIdx].cycleSec / taktSec) * 100.0
    };
    var oldShiftCapacity = oldBn.cycleSec > 0 ? Math.floor(availSec / oldBn.cycleSec) : 0;
    var oldCapacityGap = dem - oldShiftCapacity;

    // Apply workload transfers
    var afterCycles = beforeList.map(function (s) { return s.cycleSec; });
    var routesApplied = [];
    for (var rk = 0; rk < routes.length; rk++) {
      var route = routes[rk];
      var fIdx = stationMap[String(route.fromStation)];
      var tIdx = stationMap[String(route.toStation)];
      var offloadPct = Math.max(0, Math.min(100, num(route.offloadPct, 0)));
      var transferPenaltySec = Math.max(0, num(route.transferPenaltySec, 0));

      var desiredTransfer = beforeList[fIdx].cycleSec * (offloadPct / 100.0);
      var transferredSec = Math.min(afterCycles[fIdx], desiredTransfer);
      afterCycles[fIdx] = Math.max(0, afterCycles[fIdx] - transferredSec);
      afterCycles[tIdx] = afterCycles[tIdx] + transferredSec + transferPenaltySec;

      routesApplied.push({
        fromStation: beforeList[fIdx].name,
        toStation: beforeList[tIdx].name,
        offloadPct: offloadPct,
        transferPenaltySec: transferPenaltySec,
        transferredSec: transferredSec
      });
    }

    // After state
    var newBnIdx = 0;
    for (var ai = 1; ai < afterCycles.length; ai++) {
      if (afterCycles[ai] > afterCycles[newBnIdx]) newBnIdx = ai;
    }
    var newBn = {
      name: beforeList[newBnIdx].name,
      cycleSec: afterCycles[newBnIdx],
      utilPct: (afterCycles[newBnIdx] / taktSec) * 100.0
    };
    var newShiftCapacity = newBn.cycleSec > 0 ? Math.floor(availSec / newBn.cycleSec) : 0;
    var newCapacityGap = dem - newShiftCapacity;
    var capacityRecovered = newShiftCapacity - oldShiftCapacity;

    // Utilization balance summary before & after
    var beforeUtils = [];
    var afterUtils = [];
    var stationComparison = [];
    for (var ci = 0; ci < beforeList.length; ci++) {
      var bUtil = (beforeList[ci].cycleSec / taktSec) * 100.0;
      var aUtil = (afterCycles[ci] / taktSec) * 100.0;
      beforeUtils.push(bUtil);
      afterUtils.push(aUtil);
      stationComparison.push({
        name: beforeList[ci].name,
        beforeCycleSec: beforeList[ci].cycleSec,
        afterCycleSec: afterCycles[ci],
        beforeUtilPct: bUtil,
        afterUtilPct: aUtil,
        deltaCycleSec: afterCycles[ci] - beforeList[ci].cycleSec
      });
    }

    function summarizeUtils(utils, bn) {
      var maxU = -Infinity;
      var minU = Infinity;
      var sumU = 0;
      for (var u = 0; u < utils.length; u++) {
        if (utils[u] > maxU) maxU = utils[u];
        if (utils[u] < minU) minU = utils[u];
        sumU += utils[u];
      }
      var avgU = sumU / utils.length;
      var sq = 0;
      for (var v = 0; v < utils.length; v++) {
        var d = utils[v] - avgU;
        sq += d * d;
      }
      return {
        maxUtilPct: maxU,
        minUtilPct: minU,
        avgUtilPct: avgU,
        spreadPct: maxU - minU,
        stdUtilPct: Math.sqrt(sq / utils.length),
        bottleneckStation: bn.name,
        bottleneckCycleSec: bn.cycleSec
      };
    }

    return {
      valid: true,
      demand: dem,
      availableTimeSec: availSec,
      taktSec: taktSec,
      oldBottleneck: oldBn,
      newBottleneck: newBn,
      oldShiftCapacity: oldShiftCapacity,
      newShiftCapacity: newShiftCapacity,
      oldCapacityGap: oldCapacityGap,
      newCapacityGap: newCapacityGap,
      capacityRecovered: capacityRecovered,
      routesApplied: routesApplied,
      stations: stationComparison,
      utilBalanceBeforeAfter: {
        before: summarizeUtils(beforeUtils, oldBn),
        after: summarizeUtils(afterUtils, newBn),
        stations: stationComparison
      }
    };
  }

  global.LineDiagSim = {
    createRng: createRng,
    sampleExponential: sampleExponential,
    sampleLognormal: sampleLognormal,
    tCrit: tCrit,
    computeCI: computeCI,
    runSerialLineOnce: runSerialLineOnce,
    runSerialLineSim: runSerialLineSim,
    compareBufferScenarios: compareBufferScenarios,
    analyzeDynamicBottlenecks: analyzeDynamicBottlenecks,
    computeReroutingPlan: computeReroutingPlan
  };
})(typeof window !== 'undefined' ? window : globalThis);
