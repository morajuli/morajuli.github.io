/* Service worker — la app funciona sin conexión. build.py actualiza VERSION y ASSETS. */
/* BEGIN-GENERATED */
const VERSION = '50194f9b11';
const ASSETS = ["./", "./index.html", "./manifest.webmanifest", "./css/styles.css", "./js/app.js", "./js/config.js", "./js/core/schema.js", "./js/core/utils.js", "./js/finance/advisor.js", "./js/finance/analytics.js", "./js/finance/ledger.js", "./js/finance/recurring.js", "./js/finance/report.js", "./js/io/backup.js", "./js/io/bank-text.js", "./js/io/categorize.js", "./js/io/demo.js", "./js/io/drive.js", "./js/io/statement.js", "./js/pwa.js", "./js/storage/adapters.js", "./js/storage/cloud.js", "./js/storage/inbox.js", "./js/storage/store.js", "./js/ui/calculator.js", "./js/ui/charts.js", "./js/ui/dom.js", "./js/ui/forms.js", "./js/ui/statement-import.js", "./js/ui/tx-form.js", "./js/ui/views/account.js", "./js/ui/views/analysis.js", "./js/ui/views/common.js", "./js/ui/views/dashboard.js", "./js/ui/views/inbox.js", "./js/ui/views/money.js", "./js/ui/views/plan.js", "./js/ui/views/report.js", "./js/ui/views/rules.js", "./js/ui/views/settings.js", "./js/ui/views/transactions.js", "./js/vendor/firebase-sdk.js", "./js/vendor/pdfjs/pdf.min.js", "./js/vendor/pdfjs/pdf.worker.min.js", "./icons/apple-touch-icon.png", "./icons/favicon-32.png", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png"];
/* END-GENERATED */
const CACHE = 'finanzas-' + VERSION;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('finanzas-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())))
  );
});
