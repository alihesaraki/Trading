/* Loads Lightweight Charts, then the app bundles in order (they need the library at start-up).
   Sources are tried in turn: the copy hosted with the site first, then public CDNs, so one blocked CDN no longer breaks the page. */
(function () {
  var LIB = [
    'assets/vendor/lightweight-charts.standalone.production.js',
    'https://cdn.jsdelivr.net/npm/lightweight-charts@5.3.0/dist/lightweight-charts.standalone.production.js',
    'https://cdnjs.cloudflare.com/ajax/libs/lightweight-charts/5.3.0/lightweight-charts.standalone.production.js',
    'https://unpkg.com/lightweight-charts@5.3.0/dist/lightweight-charts.standalone.production.js'
  ];
  var APP = ['dist/min/app.js', 'dist/min/indicators.js', 'dist/min/drawings.js']; /* minified copies built by `npm run build` (dist/* stays the readable version) */
  /* Remote fallbacks must be byte-identical to the vendored 5.3.0 file (Subresource Integrity); a CDN copy that differs is rejected and the next source is tried.
     Regenerate with: openssl dgst -sha384 -binary assets/vendor/lightweight-charts.standalone.production.js | openssl base64 -A */
  var LIB_INTEGRITY = 'sha384-qGyrXqhWsMe1Lr86L5fJi0yolgjPNWh66KdDZpqJs28GQzwhNfqrIi26VP6NJ0EP';
  function load(src, ok, fail) {
    var s = document.createElement('script');
    s.src = src;
    /* Dynamically inserted classic scripts must execute in APP order because later bundles consume earlier globals. */
    s.async = false;
    if (/^https:/.test(src) && src.indexOf('lightweight-charts') >= 0) { s.integrity = LIB_INTEGRITY; s.crossOrigin = 'anonymous'; }
    s.onload = ok;
    s.onerror = function () { s.remove(); fail(); };
    document.head.appendChild(s);
  }
  /* Load bundles serially; a failed bundle stops startup instead of running a partially initialized app. */
  function app(i) {
    if (i >= APP.length) return;
    load(APP[i], function () { app(i + 1); }, function () { showErr('Could not load ' + APP[i]); });
  }
  function showErr(msg) {
    var e = document.getElementById('libErr');
    if (!e) return;
    if (msg) e.firstChild.nodeValue = msg;
    e.hidden = false;
    e.style.display = 'flex';
  }
  function lib(i) {
    if (window.LightweightCharts) return app(0);
    if (i >= LIB.length) return showErr();
    load(LIB[i], function () { window.LightweightCharts ? app(0) : lib(i + 1); }, function () { lib(i + 1); });
  }
  /* The alert store must finish opening before the chart bundles restore alerts and begin their own startup. */
  load('assets/js/alert-database.js', function () {
    window.openLocalAlertDB().then(function () { lib(0); }, function () { showErr('Cannot open local alert storage. Reopen this site with browser storage enabled.'); });
  }, function () { showErr('Could not load local alert storage.'); });
})();
