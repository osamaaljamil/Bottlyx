const CACHE_NAME = 'line-diagnostic-v23';
const ASSETS = [
  './',
  './index.html',
  './tests.html',
  './styles.css',
  './js/calculations.js',
  './js/rules.js',
  './js/datasets.js',
  './js/ml_engine.js',
  './js/problems_cases.js',
  './js/app.js',
  './vendor/chart.umd.min.js',
  './manifest.json',
  './icon.svg',
  './sample_data/automotive_5station_sample.csv',
  './sample_data/cnc_bar_feeder_2026_case.csv',
  './sample_data/fmcg_line_sample.csv',
  './sample_data/pharma_line_sample.csv',
  './sample_data/rmg_line_sample.csv',
  './sample_data/sample_shift_event_log.csv',
  './sample_data/shift_event_log_schema.json',
  './sample_data/smt_line_sample.csv',
  './sample_data/steel_line_sample.csv'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Network-first with cache fallback so updates load immediately while remaining 100% offline-capable
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') {
    return;
  }
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
