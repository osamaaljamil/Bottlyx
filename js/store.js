(function (global) {
  'use strict';

  var DB_NAME = 'LineDiagDB';
  var DB_VERSION = 1;
  var FALLBACK_STORAGE_KEY = 'line_diagnostic_db_fallback_v1';
  var STORES = {
    SNAPSHOTS: 'snapshots',
    WORK_ORDERS: 'workOrders',
    CAPAS: 'capaRecords'
  };

  function num(val, fallback) {
    var n = Number(val);
    return Number.isFinite(n) ? n : (fallback === undefined ? 0 : fallback);
  }

  function hasValue(val) {
    return val !== undefined && val !== null && val !== '' && Number.isFinite(Number(val));
  }

  function cloneRecord(obj) {
    if (obj === null || typeof obj !== 'object') return obj;
    try {
      return JSON.parse(JSON.stringify(obj));
    } catch (e) {
      if (Array.isArray(obj)) return obj.slice();
      return Object.assign({}, obj);
    }
  }

  function generateId(prefix) {
    var rand = Math.floor(Math.random() * 0xffffff).toString(16);
    while (rand.length < 6) rand = '0' + rand;
    return (prefix || 'rec') + '_' + Date.now() + '_' + rand;
  }

  function parseTimestampMs(ts) {
    if (!ts) return NaN;
    var ms = Date.parse(ts);
    return Number.isFinite(ms) ? ms : NaN;
  }

  function sortChronologicalAsc(items, field) {
    var key = field || 'timestamp';
    return (items || [])
      .map(function (item, idx) {
        return { item: item, idx: idx, ms: parseTimestampMs(item && item[key]) };
      })
      .sort(function (a, b) {
        var aValid = Number.isFinite(a.ms);
        var bValid = Number.isFinite(b.ms);
        if (aValid && bValid && a.ms !== b.ms) return a.ms - b.ms;
        if (aValid !== bValid) return aValid ? -1 : 1;
        return a.idx - b.idx;
      })
      .map(function (entry) { return entry.item; });
  }

  function sortNewestFirst(items, field) {
    var key = field || 'createdAt';
    return (items || [])
      .map(function (item, idx) {
        return { item: item, idx: idx, ms: parseTimestampMs(item && item[key]) };
      })
      .sort(function (a, b) {
        var aValid = Number.isFinite(a.ms);
        var bValid = Number.isFinite(b.ms);
        if (aValid && bValid && a.ms !== b.ms) return b.ms - a.ms;
        if (aValid !== bValid) return aValid ? -1 : 1;
        return b.idx - a.idx;
      })
      .map(function (entry) { return entry.item; });
  }

  // -------------------------------------------------------------------------
  // Storage Backends: IndexedDB -> localStorage -> In-Memory Map
  // -------------------------------------------------------------------------
  var memoryStores = {
    snapshots: new Map(),
    workOrders: new Map(),
    capaRecords: new Map()
  };

  var idbInstance = null;
  var backendInitPromise = null;
  var activeBackendMode = null; // 'indexeddb' | 'localstorage' | 'memory'

  function getSafeLocalStorage() {
    try {
      var ls = global.localStorage;
      if (!ls || typeof ls.getItem !== 'function' || typeof ls.setItem !== 'function') {
        return null;
      }
      var probeKey = '__linediag_probe__';
      ls.setItem(probeKey, '1');
      ls.removeItem(probeKey);
      return ls;
    } catch (e) {
      return null;
    }
  }

  function readLocalStorageBundle() {
    var empty = { snapshots: {}, workOrders: {}, capaRecords: {} };
    var ls = getSafeLocalStorage();
    if (!ls) return null;
    try {
      var raw = ls.getItem(FALLBACK_STORAGE_KEY);
      if (!raw) return empty;
      var parsed = JSON.parse(raw);
      return {
        snapshots: (parsed && parsed.snapshots && typeof parsed.snapshots === 'object') ? parsed.snapshots : {},
        workOrders: (parsed && parsed.workOrders && typeof parsed.workOrders === 'object') ? parsed.workOrders : {},
        capaRecords: (parsed && parsed.capaRecords && typeof parsed.capaRecords === 'object') ? parsed.capaRecords : {}
      };
    } catch (e) {
      return empty;
    }
  }

  function writeLocalStorageBundle(bundle) {
    var ls = getSafeLocalStorage();
    if (!ls) return false;
    try {
      ls.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(bundle));
      return true;
    } catch (e) {
      return false;
    }
  }

  function syncBundleToMemory(bundle) {
    if (!bundle) return;
    [STORES.SNAPSHOTS, STORES.WORK_ORDERS, STORES.CAPAS].forEach(function (storeName) {
      var map = memoryStores[storeName];
      map.clear();
      var bucket = bundle[storeName] || {};
      Object.keys(bucket).forEach(function (k) {
        map.set(k, cloneRecord(bucket[k]));
      });
    });
  }

  function createFallbackBackend(preferLocalStorage) {
    var lsOk = preferLocalStorage ? !!getSafeLocalStorage() : false;
    activeBackendMode = lsOk ? 'localstorage' : 'memory';

    return {
      mode: activeBackendMode,
      put: function (storeName, record) {
        var copy = cloneRecord(record);
        memoryStores[storeName].set(copy.id, copy);
        if (activeBackendMode === 'localstorage') {
          var bundle = readLocalStorageBundle();
          if (bundle) {
            bundle[storeName][copy.id] = copy;
            if (!writeLocalStorageBundle(bundle)) {
              activeBackendMode = 'memory';
            }
          } else {
            activeBackendMode = 'memory';
          }
        }
        return Promise.resolve(cloneRecord(copy));
      },
      get: function (storeName, id) {
        if (activeBackendMode === 'localstorage') {
          var bundle = readLocalStorageBundle();
          if (bundle && bundle[storeName]) {
            var item = bundle[storeName][id];
            return Promise.resolve(item ? cloneRecord(item) : null);
          }
        }
        var memItem = memoryStores[storeName].get(id);
        return Promise.resolve(memItem ? cloneRecord(memItem) : null);
      },
      getAll: function (storeName) {
        if (activeBackendMode === 'localstorage') {
          var bundle = readLocalStorageBundle();
          if (bundle && bundle[storeName]) {
            var list = Object.keys(bundle[storeName]).map(function (k) {
              return cloneRecord(bundle[storeName][k]);
            });
            return Promise.resolve(list);
          }
        }
        var out = [];
        memoryStores[storeName].forEach(function (val) {
          out.push(cloneRecord(val));
        });
        return Promise.resolve(out);
      },
      remove: function (storeName, id) {
        memoryStores[storeName].delete(id);
        if (activeBackendMode === 'localstorage') {
          var bundle = readLocalStorageBundle();
          if (bundle && bundle[storeName]) {
            delete bundle[storeName][id];
            writeLocalStorageBundle(bundle);
          }
        }
        return Promise.resolve(true);
      },
      clearAll: function () {
        memoryStores[STORES.SNAPSHOTS].clear();
        memoryStores[STORES.WORK_ORDERS].clear();
        memoryStores[STORES.CAPAS].clear();
        if (activeBackendMode === 'localstorage') {
          var ls = getSafeLocalStorage();
          if (ls) {
            try {
              ls.removeItem(FALLBACK_STORAGE_KEY);
            } catch (e) {}
          }
        }
        return Promise.resolve(true);
      }
    };
  }

  function ensureObjectStores(db) {
    if (!db.objectStoreNames.contains(STORES.SNAPSHOTS)) {
      var snapStore = db.createObjectStore(STORES.SNAPSHOTS, { keyPath: 'id' });
      snapStore.createIndex('timestamp', 'timestamp', { unique: false });
      snapStore.createIndex('scenarioId', 'scenarioId', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORES.WORK_ORDERS)) {
      var woStore = db.createObjectStore(STORES.WORK_ORDERS, { keyPath: 'id' });
      woStore.createIndex('status', 'status', { unique: false });
      woStore.createIndex('station', 'station', { unique: false });
      woStore.createIndex('createdAt', 'createdAt', { unique: false });
    }
    if (!db.objectStoreNames.contains(STORES.CAPAS)) {
      var capaStore = db.createObjectStore(STORES.CAPAS, { keyPath: 'id' });
      capaStore.createIndex('status', 'status', { unique: false });
      capaStore.createIndex('owner', 'owner', { unique: false });
      capaStore.createIndex('createdAt', 'createdAt', { unique: false });
    }
  }

  function openIndexedDB() {
    return new Promise(function (resolve, reject) {
      var idbFactory = null;
      try {
        idbFactory = global.indexedDB || null;
      } catch (e) {
        idbFactory = null;
      }
      if (!idbFactory || typeof idbFactory.open !== 'function') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }

      var settled = false;
      var timer = null;
      function finish(err, db) {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (err) reject(err);
        else resolve(db);
      }

      try {
        timer = setTimeout(function () {
          finish(new Error('IndexedDB open timeout'));
        }, 2000);

        var req = idbFactory.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = function (evt) {
          try {
            ensureObjectStores(evt.target.result);
          } catch (upgradeErr) {
            finish(upgradeErr);
          }
        };
        req.onsuccess = function (evt) {
          var db = evt.target.result;
          db.onversionchange = function () {
            try { db.close(); } catch (e) {}
            idbInstance = null;
            backendInitPromise = null;
          };
          finish(null, db);
        };
        req.onerror = function (evt) {
          finish((evt && evt.target && evt.target.error) || new Error('IndexedDB open error'));
        };
        req.onblocked = function () {
          finish(new Error('IndexedDB open blocked'));
        };
      } catch (openErr) {
        finish(openErr);
      }
    });
  }

  function createIndexedDBBackend(db) {
    idbInstance = db;
    activeBackendMode = 'indexeddb';

    function runTx(storeName, mode, op) {
      return new Promise(function (resolve, reject) {
        try {
          var tx = idbInstance.transaction(storeName, mode);
          var store = tx.objectStore(storeName);
          var req = op(store);
          var result;
          var hasReqResult = false;
          if (req) {
            req.onsuccess = function (evt) {
              hasReqResult = true;
              result = evt.target.result;
            };
            req.onerror = function (evt) {
              reject((evt && evt.target && evt.target.error) || new Error('IndexedDB request error'));
            };
          }
          tx.oncomplete = function () {
            resolve(hasReqResult ? result : true);
          };
          tx.onerror = function (evt) {
            reject((evt && evt.target && evt.target.error) || new Error('IndexedDB transaction error'));
          };
          tx.onabort = function (evt) {
            reject((evt && evt.target && evt.target.error) || new Error('IndexedDB transaction aborted'));
          };
        } catch (err) {
          reject(err);
        }
      });
    }

    function withFallback(fn) {
      return fn().catch(function () {
        idbInstance = null;
        backendInitPromise = null;
        var fb = createFallbackBackend(true);
        return fb;
      });
    }

    return {
      mode: 'indexeddb',
      put: function (storeName, record) {
        var copy = cloneRecord(record);
        return runTx(storeName, 'readwrite', function (store) {
          return store.put(copy);
        }).then(function () {
          return cloneRecord(copy);
        }).catch(function () {
          return withFallback(function () { return Promise.reject(new Error('IDB fallback')); })
            .then(function (fb) { return fb.put(storeName, copy); });
        });
      },
      get: function (storeName, id) {
        return runTx(storeName, 'readonly', function (store) {
          return store.get(id);
        }).then(function (res) {
          return res ? cloneRecord(res) : null;
        }).catch(function () {
          return withFallback(function () { return Promise.reject(new Error('IDB fallback')); })
            .then(function (fb) { return fb.get(storeName, id); });
        });
      },
      getAll: function (storeName) {
        return runTx(storeName, 'readonly', function (store) {
          return store.getAll();
        }).then(function (rows) {
          return Array.isArray(rows) ? rows.map(cloneRecord) : [];
        }).catch(function () {
          return withFallback(function () { return Promise.reject(new Error('IDB fallback')); })
            .then(function (fb) { return fb.getAll(storeName); });
        });
      },
      remove: function (storeName, id) {
        return runTx(storeName, 'readwrite', function (store) {
          return store.delete(id);
        }).then(function () {
          return true;
        }).catch(function () {
          return withFallback(function () { return Promise.reject(new Error('IDB fallback')); })
            .then(function (fb) { return fb.remove(storeName, id); });
        });
      },
      clearAll: function () {
        return new Promise(function (resolve, reject) {
          try {
            var names = [STORES.SNAPSHOTS, STORES.WORK_ORDERS, STORES.CAPAS];
            var tx = idbInstance.transaction(names, 'readwrite');
            names.forEach(function (name) {
              tx.objectStore(name).clear();
            });
            tx.oncomplete = function () { resolve(true); };
            tx.onerror = function (evt) {
              reject((evt && evt.target && evt.target.error) || new Error('IndexedDB clear error'));
            };
            tx.onabort = function (evt) {
              reject((evt && evt.target && evt.target.error) || new Error('IndexedDB clear aborted'));
            };
          } catch (err) {
            reject(err);
          }
        }).then(function () {
          // Also clear any prior fallback data cleanly
          createFallbackBackend(true).clearAll();
          activeBackendMode = 'indexeddb';
          return true;
        }).catch(function () {
          idbInstance = null;
          backendInitPromise = null;
          return createFallbackBackend(true).clearAll();
        });
      }
    };
  }

  function getBackend() {
    if (backendInitPromise) return backendInitPromise;
    backendInitPromise = openIndexedDB()
      .then(function (db) {
        return createIndexedDBBackend(db);
      })
      .catch(function () {
        var existing = readLocalStorageBundle();
        if (existing) syncBundleToMemory(existing);
        return createFallbackBackend(true);
      });
    return backendInitPromise;
  }

  // -------------------------------------------------------------------------
  // Pure Synchronous Logic Helpers (Zero DOM Coupling)
  // -------------------------------------------------------------------------
  function createSnapshotFromState(state, calcBundle, shiftLabel) {
    var st = state || {};
    var bundle = calcBundle || {};
    var oeeRes = bundle.oeeRes || bundle.oee || {};
    var bnRes = bundle.bnRes || bundle.bottleneck || bundle.bn || {};
    var dynBnRes = bundle.dynBnRes || {};
    var vsmRes = bundle.vsmRes || bundle.vsm || {};
    var spcRes = bundle.spcRes || bundle.spc || {};
    var subgroupSpcRes = bundle.subgroupSpcRes || {};
    var overallCapRes = bundle.overallCapRes || {};
    var dmgRes = bundle.dmgRes || bundle.damageRes || bundle.damage || {};
    var simRes = bundle.simRes || {};
    var littlesLawRes = bundle.littlesLawRes || bundle.littlesLaw || {};

    var oeePct = hasValue(bundle.oeePct)
      ? num(bundle.oeePct, 0)
      : (hasValue(oeeRes.oeePct)
        ? num(oeeRes.oeePct, 0)
        : (hasValue(oeeRes.OEE) ? num(oeeRes.OEE, 0) * 100 : 0));

    var availabilityPct = hasValue(bundle.availabilityPct)
      ? num(bundle.availabilityPct, 0)
      : (hasValue(oeeRes.availabilityPct)
        ? num(oeeRes.availabilityPct, 0)
        : (hasValue(oeeRes.A) ? num(oeeRes.A, 0) * 100 : 0));

    var performancePct = hasValue(bundle.performancePct)
      ? num(bundle.performancePct, 0)
      : (hasValue(oeeRes.performancePct)
        ? num(oeeRes.performancePct, 0)
        : (hasValue(oeeRes.P) ? num(oeeRes.P, 0) * 100 : 0));

    var qualityPct = hasValue(bundle.qualityPct)
      ? num(bundle.qualityPct, 0)
      : (hasValue(oeeRes.qualityPct)
        ? num(oeeRes.qualityPct, 0)
        : (hasValue(oeeRes.Q) ? num(oeeRes.Q, 0) * 100 : 0));

    var cpk = null;
    if (hasValue(bundle.cpk)) cpk = num(bundle.cpk, 0);
    else if (hasValue(spcRes.cpk)) cpk = num(spcRes.cpk, 0);
    else if (hasValue(subgroupSpcRes.cpk)) cpk = num(subgroupSpcRes.cpk, 0);

    var ppk = null;
    if (hasValue(bundle.ppk)) ppk = num(bundle.ppk, 0);
    else if (hasValue(overallCapRes.ppk)) ppk = num(overallCapRes.ppk, 0);
    else if (hasValue(subgroupSpcRes.ppk)) ppk = num(subgroupSpcRes.ppk, 0);
    else if (hasValue(spcRes.ppk)) ppk = num(spcRes.ppk, 0);

    var leadTimeSec = 0;
    if (hasValue(bundle.leadTimeSec)) {
      leadTimeSec = num(bundle.leadTimeSec, 0);
    } else if (hasValue(vsmRes.currentLeadTimeSec)) {
      leadTimeSec = num(vsmRes.currentLeadTimeSec, 0);
    } else if (hasValue(littlesLawRes.leadTimeSec)) {
      leadTimeSec = num(littlesLawRes.leadTimeSec, 0);
    } else if (hasValue(littlesLawRes.leadTime)) {
      leadTimeSec = num(littlesLawRes.leadTime, 0) * 3600;
    }

    var bottleneckStation = 'Unknown';
    if (bundle.bottleneckStation) {
      bottleneckStation = String(bundle.bottleneckStation);
    } else if (dynBnRes && dynBnRes.effectiveBottleneck && dynBnRes.effectiveBottleneck.name) {
      bottleneckStation = String(dynBnRes.effectiveBottleneck.name);
    } else if (bnRes && bnRes.bottleneck && bnRes.bottleneck.name) {
      bottleneckStation = String(bnRes.bottleneck.name);
    }

    var bottleneckUtilPct = 0;
    if (hasValue(bundle.bottleneckUtilPct)) {
      bottleneckUtilPct = num(bundle.bottleneckUtilPct, 0);
    } else if (dynBnRes && dynBnRes.effectiveBottleneck && hasValue(dynBnRes.effectiveBottleneck.effectiveUtilPct)) {
      bottleneckUtilPct = num(dynBnRes.effectiveBottleneck.effectiveUtilPct, 0);
    } else if (bnRes && bnRes.bottleneck && hasValue(bnRes.bottleneck.utilPct)) {
      bottleneckUtilPct = num(bnRes.bottleneck.utilPct, 0);
    }

    var throughputPerHr = 0;
    if (hasValue(bundle.throughputPerHr)) {
      throughputPerHr = num(bundle.throughputPerHr, 0);
    } else if (simRes && simRes.throughputCI && hasValue(simRes.throughputCI.mean)) {
      throughputPerHr = num(simRes.throughputCI.mean, 0);
    } else if (simRes && hasValue(simRes.throughputPerHour)) {
      throughputPerHr = num(simRes.throughputPerHour, 0);
    } else if (littlesLawRes && hasValue(littlesLawRes.throughput)) {
      throughputPerHr = num(littlesLawRes.throughput, 0);
    } else if (bnRes && hasValue(bnRes.shiftCapacity)) {
      var availSec = num(bnRes.availableTimeSec, num(st.bnAvailableSec, 27000));
      var shiftHours = availSec > 0 ? availSec / 3600 : 8;
      throughputPerHr = num(bnRes.shiftCapacity, 0) / shiftHours;
    } else if (hasValue(oeeRes.goodUnits)) {
      var oeeShiftHours = num(st.oee && st.oee.shiftMin, 480) / 60;
      if (oeeShiftHours <= 0) oeeShiftHours = 8;
      throughputPerHr = num(oeeRes.goodUnits, 0) / oeeShiftHours;
    }

    var shiftLossDollars = 0;
    if (hasValue(bundle.shiftLossDollars)) {
      shiftLossDollars = num(bundle.shiftLossDollars, 0);
    } else if (dmgRes && dmgRes.base && hasValue(dmgRes.base.totalShiftLoss)) {
      shiftLossDollars = num(dmgRes.base.totalShiftLoss, 0);
    } else if (hasValue(dmgRes.totalShiftLoss)) {
      shiftLossDollars = num(dmgRes.totalShiftLoss, 0);
    }

    var label = (shiftLabel !== undefined && shiftLabel !== null && String(shiftLabel).trim() !== '')
      ? String(shiftLabel).trim()
      : 'Shift Snapshot';

    var scenarioId = (st.activeScenario || st.scenarioId || bundle.scenarioId || 'custom');

    return {
      id: bundle.id || generateId('snap'),
      timestamp: bundle.timestamp || new Date().toISOString(),
      shiftLabel: label,
      scenarioId: String(scenarioId),
      oeePct: oeePct,
      availabilityPct: availabilityPct,
      performancePct: performancePct,
      qualityPct: qualityPct,
      cpk: cpk,
      ppk: ppk,
      leadTimeSec: leadTimeSec,
      throughputPerHr: throughputPerHr,
      bottleneckStation: bottleneckStation,
      bottleneckUtilPct: bottleneckUtilPct,
      shiftLossDollars: shiftLossDollars
    };
  }

  function computeSnapshotTrends(snapshots) {
    var list = Array.isArray(snapshots) ? snapshots.filter(function (s) { return s && typeof s === 'object'; }) : [];
    if (list.length === 0) {
      return {
        count: 0,
        latest: null,
        previous: null,
        deltas: {
          oeePct: 0,
          cpk: null,
          leadTimeSec: 0,
          throughputPerHr: 0
        },
        series: {
          labels: [],
          oeePct: [],
          cpk: [],
          leadTimeSec: []
        }
      };
    }

    var sorted = sortChronologicalAsc(list, 'timestamp').map(cloneRecord);
    var latest = sorted[sorted.length - 1];
    var previous = sorted.length >= 2 ? sorted[sorted.length - 2] : null;

    var deltas;
    if (previous) {
      deltas = {
        oeePct: num(latest.oeePct, 0) - num(previous.oeePct, 0),
        cpk: (hasValue(latest.cpk) && hasValue(previous.cpk)) ? (num(latest.cpk) - num(previous.cpk)) : null,
        leadTimeSec: num(latest.leadTimeSec, 0) - num(previous.leadTimeSec, 0),
        throughputPerHr: num(latest.throughputPerHr, 0) - num(previous.throughputPerHr, 0)
      };
    } else {
      deltas = {
        oeePct: 0,
        cpk: null,
        leadTimeSec: 0,
        throughputPerHr: 0
      };
    }

    var series = {
      labels: sorted.map(function (s, idx) {
        return s.shiftLabel || (s.timestamp ? String(s.timestamp).slice(0, 16) : ('Snap ' + (idx + 1)));
      }),
      oeePct: sorted.map(function (s) { return num(s.oeePct, 0); }),
      cpk: sorted.map(function (s) { return hasValue(s.cpk) ? num(s.cpk) : null; }),
      leadTimeSec: sorted.map(function (s) { return num(s.leadTimeSec, 0); })
    };

    return {
      count: sorted.length,
      latest: latest,
      previous: previous,
      deltas: deltas,
      series: series
    };
  }

  function buildWorkOrderFromFinding(finding, context) {
    var f = finding || {};
    var ctx = context || {};
    var sourceFindingId = f.id || f.triggerType || 'manual-finding';

    var station = f.station ||
      ctx.station ||
      (ctx.bnRes && ctx.bnRes.bottleneck && ctx.bnRes.bottleneck.name) ||
      ctx.bottleneckStation ||
      'Line-Wide';

    var rawPriority = f.priority || f.severity || 'MEDIUM';
    var priority = String(rawPriority).toUpperCase();

    var targetMetric = ctx.targetMetric || f.targetMetric || null;
    var baselineValue = hasValue(ctx.baselineValue)
      ? num(ctx.baselineValue)
      : (hasValue(f.baselineValue) ? num(f.baselineValue) : null);

    if (!targetMetric) {
      if (sourceFindingId === 'bottleneck-overload' || sourceFindingId === 'SHIFTING_BOTTLENECK') {
        targetMetric = 'bottleneckUtilPct';
        if (baselineValue === null) {
          if (ctx.bnRes && ctx.bnRes.bottleneck && hasValue(ctx.bnRes.bottleneck.utilPct)) {
            baselineValue = num(ctx.bnRes.bottleneck.utilPct);
          } else if (hasValue(ctx.bottleneckUtilPct)) {
            baselineValue = num(ctx.bottleneckUtilPct);
          }
        }
      } else if (sourceFindingId === 'oee-availability' || sourceFindingId === 'AVAILABILITY_DRIFT') {
        targetMetric = 'availabilityPct';
        if (baselineValue === null) {
          if (ctx.oeeRes && hasValue(ctx.oeeRes.A)) baselineValue = num(ctx.oeeRes.A) * 100;
          else if (hasValue(ctx.availabilityPct)) baselineValue = num(ctx.availabilityPct);
        }
      } else if (sourceFindingId === 'oee-quality') {
        targetMetric = 'qualityPct';
        if (baselineValue === null && ctx.oeeRes && hasValue(ctx.oeeRes.Q)) {
          baselineValue = num(ctx.oeeRes.Q) * 100;
        }
      } else if (sourceFindingId === 'oee-performance') {
        targetMetric = 'performancePct';
        if (baselineValue === null && ctx.oeeRes && hasValue(ctx.oeeRes.P)) {
          baselineValue = num(ctx.oeeRes.P) * 100;
        }
      } else if (sourceFindingId === 'BUFFER_SATURATION' || sourceFindingId === 'WIP_SURGE') {
        targetMetric = 'avgWip';
        if (baselineValue === null && ctx.simRes && hasValue(ctx.simRes.avgWip)) {
          baselineValue = num(ctx.simRes.avgWip);
        }
      } else if (sourceFindingId === 'rpw-imbalance') {
        targetMetric = 'balanceDelayPct';
        if (baselineValue === null && ctx.rpwRes && hasValue(ctx.rpwRes.balanceDelay)) {
          baselineValue = num(ctx.rpwRes.balanceDelay) * 100;
        }
      } else if (sourceFindingId === 'toc-margin-trap') {
        targetMetric = 'throughputDollars';
        if (baselineValue === null && ctx.tocRes && ctx.tocRes.marginTrap && hasValue(ctx.tocRes.marginTrap.totalT)) {
          baselineValue = num(ctx.tocRes.marginTrap.totalT);
        }
      } else {
        targetMetric = 'oeePct';
        if (baselineValue === null) {
          if (ctx.oeeRes && hasValue(ctx.oeeRes.OEE)) baselineValue = num(ctx.oeeRes.OEE) * 100;
          else if (hasValue(ctx.oeePct)) baselineValue = num(ctx.oeePct);
        }
      }
    }

    var notes = '';
    if (ctx.notes !== undefined && ctx.notes !== null) {
      notes = String(ctx.notes);
    } else {
      var parts = [];
      if (f.evidence) parts.push(String(f.evidence));
      else if (f.message) parts.push(String(f.message));
      if (f.doNext) parts.push('Action: ' + String(f.doNext));
      else if (f.recommendedAction) parts.push('Action: ' + String(f.recommendedAction));
      notes = parts.join(' | ');
    }

    return {
      id: ctx.id || generateId('wo'),
      createdAt: ctx.createdAt || new Date().toISOString(),
      station: String(station),
      title: String(f.title || f.message || f.triggerType || 'Corrective Maintenance Work Order'),
      sourceFindingId: String(sourceFindingId),
      priority: priority,
      status: 'OPEN',
      owner: ctx.owner != null ? String(ctx.owner) : '',
      targetMetric: targetMetric,
      baselineValue: baselineValue,
      postFixValue: null,
      notes: notes
    };
  }

  function formatSigned(val, decimals) {
    var d = decimals === undefined ? 1 : decimals;
    var n = num(val, 0);
    return (n >= 0 ? '+' : '') + n.toFixed(d);
  }

  function verifyPostFixDelta(baselineSnap, postFixSnap) {
    if (!baselineSnap || typeof baselineSnap !== 'object' || !postFixSnap || typeof postFixSnap !== 'object') {
      return {
        valid: false,
        oeeDeltaPct: 0,
        cpkDelta: null,
        leadTimeDeltaSec: 0,
        verifiedImproved: false,
        summary: 'Baseline and post-fix snapshots are required.'
      };
    }

    var oeeDeltaPct = num(postFixSnap.oeePct, 0) - num(baselineSnap.oeePct, 0);
    var cpkDelta = (hasValue(postFixSnap.cpk) && hasValue(baselineSnap.cpk))
      ? (num(postFixSnap.cpk) - num(baselineSnap.cpk))
      : null;
    var leadTimeDeltaSec = num(postFixSnap.leadTimeSec, 0) - num(baselineSnap.leadTimeSec, 0);

    var oeeImproved = oeeDeltaPct > 1e-6;
    var cpkImproved = cpkDelta !== null && cpkDelta > 1e-6;
    var leadTimeImproved = leadTimeDeltaSec < -1e-6;

    var verifiedImproved = oeeImproved || cpkImproved || leadTimeImproved;

    var summaryParts = [
      'OEE ' + formatSigned(oeeDeltaPct, 1) + '%',
      'Lead Time ' + formatSigned(leadTimeDeltaSec, 0) + 's'
    ];
    if (cpkDelta !== null) {
      summaryParts.push('Cpk ' + formatSigned(cpkDelta, 2));
    }
    var summary = summaryParts.join(' | ') + (verifiedImproved ? ' (Verified Improvement)' : ' (No Confirmed Improvement)');

    return {
      valid: true,
      oeeDeltaPct: oeeDeltaPct,
      cpkDelta: cpkDelta,
      leadTimeDeltaSec: leadTimeDeltaSec,
      verifiedImproved: verifiedImproved,
      summary: summary
    };
  }

  // -------------------------------------------------------------------------
  // Normalization Helpers for Persistence
  // -------------------------------------------------------------------------
  function normalizeCapaRecord(input, existing) {
    var src = input || {};
    var prev = existing || {};
    var now = new Date().toISOString();
    var allowedStatuses = { OPEN: true, SIGNED_OFF: true, VERIFIED: true };
    var status = src.status || prev.status || 'OPEN';
    if (!allowedStatuses[status]) status = 'OPEN';

    return {
      id: src.id || prev.id || generateId('capa'),
      createdAt: src.createdAt || prev.createdAt || now,
      updatedAt: now,
      workOrderId: src.workOrderId !== undefined ? (src.workOrderId || null) : (prev.workOrderId || null),
      station: String(src.station !== undefined ? src.station : (prev.station || 'Line-Wide')),
      problemStatement: String(src.problemStatement !== undefined ? src.problemStatement : (prev.problemStatement || '')),
      rootCause: String(src.rootCause !== undefined ? src.rootCause : (prev.rootCause || '')),
      correctiveAction: String(src.correctiveAction !== undefined ? src.correctiveAction : (prev.correctiveAction || '')),
      owner: String(src.owner !== undefined ? src.owner : (prev.owner || '')),
      status: status,
      signedOffBy: src.signedOffBy !== undefined ? (src.signedOffBy || null) : (prev.signedOffBy || null),
      signedOffAt: src.signedOffAt !== undefined ? (src.signedOffAt || null) : (prev.signedOffAt || null),
      baselineSnapshotId: src.baselineSnapshotId !== undefined ? (src.baselineSnapshotId || null) : (prev.baselineSnapshotId || null),
      postFixSnapshotId: src.postFixSnapshotId !== undefined ? (src.postFixSnapshotId || null) : (prev.postFixSnapshotId || null),
      verificationDelta: src.verificationDelta !== undefined ? (src.verificationDelta ? cloneRecord(src.verificationDelta) : null) : (prev.verificationDelta ? cloneRecord(prev.verificationDelta) : null)
    };
  }

  // -------------------------------------------------------------------------
  // Async CRUD & Workflow APIs
  // -------------------------------------------------------------------------
  function saveSnapshot(snapshot) {
    var src = cloneRecord(snapshot || {});
    if (!src.id) src.id = generateId('snap');
    if (!src.timestamp) src.timestamp = new Date().toISOString();
    if (!src.scenarioId) src.scenarioId = 'custom';
    if (!src.shiftLabel) src.shiftLabel = 'Shift Snapshot';

    return getBackend().then(function (backend) {
      return backend.put(STORES.SNAPSHOTS, src);
    });
  }

  function listSnapshots(scenarioId) {
    return getBackend().then(function (backend) {
      return backend.getAll(STORES.SNAPSHOTS);
    }).then(function (rows) {
      var filtered = rows;
      if (scenarioId !== undefined && scenarioId !== null && String(scenarioId) !== '') {
        var target = String(scenarioId);
        filtered = rows.filter(function (r) {
          return r && String(r.scenarioId) === target;
        });
      }
      return sortChronologicalAsc(filtered, 'timestamp');
    });
  }

  function deleteSnapshot(id) {
    if (!id) return Promise.resolve(false);
    return getBackend().then(function (backend) {
      return backend.remove(STORES.SNAPSHOTS, id);
    });
  }

  function saveWorkOrder(wo) {
    var src = cloneRecord(wo || {});
    var now = new Date().toISOString();
    if (!src.id) src.id = generateId('wo');
    if (!src.createdAt) src.createdAt = now;
    src.updatedAt = now;
    if (!src.status) src.status = 'OPEN';

    return getBackend().then(function (backend) {
      return backend.put(STORES.WORK_ORDERS, src);
    });
  }

  function listWorkOrders() {
    return getBackend().then(function (backend) {
      return backend.getAll(STORES.WORK_ORDERS);
    }).then(function (rows) {
      return sortNewestFirst(rows, 'createdAt');
    });
  }

  function updateWorkOrder(id, patch) {
    if (!id) return Promise.reject(new Error('Work order id is required.'));
    return getBackend().then(function (backend) {
      return backend.get(STORES.WORK_ORDERS, id).then(function (existing) {
        if (!existing) {
          return Promise.reject(new Error('Work order not found: ' + id));
        }
        var updated = Object.assign({}, existing, cloneRecord(patch || {}), {
          id: existing.id,
          createdAt: existing.createdAt,
          updatedAt: new Date().toISOString()
        });
        return backend.put(STORES.WORK_ORDERS, updated);
      });
    });
  }

  function saveCapa(capa) {
    var src = capa || {};
    return getBackend().then(function (backend) {
      if (src.id) {
        return backend.get(STORES.CAPAS, src.id).then(function (existing) {
          var normalized = normalizeCapaRecord(src, existing);
          return backend.put(STORES.CAPAS, normalized);
        });
      }
      var normalizedNew = normalizeCapaRecord(src, null);
      return backend.put(STORES.CAPAS, normalizedNew);
    });
  }

  function listCapas() {
    return getBackend().then(function (backend) {
      return backend.getAll(STORES.CAPAS);
    }).then(function (rows) {
      return sortNewestFirst(rows, 'createdAt');
    });
  }

  function signOffCapa(id, signedOffBy, timestamp) {
    if (!id) return Promise.reject(new Error('CAPA id is required.'));
    var signer = String(signedOffBy || '').trim();
    if (!signer) return Promise.reject(new Error('signedOffBy is required.'));

    return getBackend().then(function (backend) {
      return backend.get(STORES.CAPAS, id).then(function (existing) {
        if (!existing) {
          return Promise.reject(new Error('CAPA record not found: ' + id));
        }
        var signOffTime = timestamp ? String(timestamp) : new Date().toISOString();
        var updated = normalizeCapaRecord({
          status: 'SIGNED_OFF',
          signedOffBy: signer,
          signedOffAt: signOffTime
        }, existing);
        return backend.put(STORES.CAPAS, updated);
      });
    });
  }

  function verifyCapaWithSnapshot(capaId, postFixSnapshotId) {
    if (!capaId) return Promise.reject(new Error('CAPA id is required.'));
    if (!postFixSnapshotId) return Promise.reject(new Error('postFixSnapshotId is required.'));

    return getBackend().then(function (backend) {
      return backend.get(STORES.CAPAS, capaId).then(function (capa) {
        if (!capa) {
          return Promise.reject(new Error('CAPA record not found: ' + capaId));
        }
        return backend.get(STORES.SNAPSHOTS, postFixSnapshotId).then(function (postFixSnap) {
          if (!postFixSnap) {
            return Promise.reject(new Error('Post-fix snapshot not found: ' + postFixSnapshotId));
          }
          var baselinePromise = capa.baselineSnapshotId
            ? backend.get(STORES.SNAPSHOTS, capa.baselineSnapshotId)
            : Promise.resolve(null);

          return baselinePromise.then(function (baselineSnap) {
            var delta = verifyPostFixDelta(baselineSnap, postFixSnap);
            var updated = normalizeCapaRecord({
              postFixSnapshotId: postFixSnapshotId,
              verificationDelta: delta,
              status: 'VERIFIED'
            }, capa);
            return backend.put(STORES.CAPAS, updated);
          });
        });
      });
    });
  }

  function clearAll() {
    return getBackend().then(function (backend) {
      return backend.clearAll();
    });
  }

  global.LineDiagStore = {
    DB_NAME: DB_NAME,
    DB_VERSION: DB_VERSION,
    FALLBACK_STORAGE_KEY: FALLBACK_STORAGE_KEY,
    STORES: STORES,
    saveSnapshot: saveSnapshot,
    listSnapshots: listSnapshots,
    deleteSnapshot: deleteSnapshot,
    saveWorkOrder: saveWorkOrder,
    listWorkOrders: listWorkOrders,
    updateWorkOrder: updateWorkOrder,
    saveCapa: saveCapa,
    listCapas: listCapas,
    signOffCapa: signOffCapa,
    verifyCapaWithSnapshot: verifyCapaWithSnapshot,
    clearAll: clearAll,
    createSnapshotFromState: createSnapshotFromState,
    computeSnapshotTrends: computeSnapshotTrends,
    buildWorkOrderFromFinding: buildWorkOrderFromFinding,
    verifyPostFixDelta: verifyPostFixDelta
  };
})(typeof window !== 'undefined' ? window : globalThis);
