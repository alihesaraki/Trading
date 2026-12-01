# Technical debt and open items

## Constraints that are deliberate

- **Classic-script coupling (partly migrated):** every `app` and `indicators` file is already an ES module (`esm` list in `scripts/manifest.mjs`) and the `drawings` bundle is one real module graph. Modules still reach each other through `globalThis` (see `scripts/esm.mjs`), so manifest order stays a runtime contract. Late-loaded drawings are awaited with `whenDrawingsReady()` (event `tvdr:ready`) instead of polling. Remaining: a single module entry point and the two inline scripts in `index.html` (their CSP hashes must be recomputed if edited). The browser suites (`tests/e2e`) now guard such changes.
- **Committed generated files:** `dist/*` must stay in sync with `src/`; CI rebuilds and fails on a diff.
- **No minification:** plain concatenation (about 721 KB). A minifier such as esbuild would cut transfer size but needs a dev dependency and a source-map story.
- **CSS cascade:** partial order is behaviour; large restructuring needs visual validation.
- **Split files share one scope:** `controller-*.js` and `panel-*.js` extend their class through `X.prototype.name = function …` and rely on manifest order.

## Known limitations

- **CSP:** `style-src` needs `'unsafe-inline'` because many inline `style="…"` attributes are built from JS templates. Removing it means moving them to classes or the CSSOM. Scripts are locked down (no `unsafe-inline`, no `unsafe-eval`).
- **Inline-script hashes and SRI:** the CSP hashes of the two inline scripts in `index.html` and `LIB_INTEGRITY` are currently consistent with the files, but **no automated test checks them**. Re-check them after editing an inline script or the vendored library ([VENDOR_LIBRARY.md](VENDOR_LIBRARY.md)).
- **CDN fallbacks** are untested against the real CDNs; a copy whose bytes differ is rejected by SRI and the local file stays primary.
- **Alerts** need an open tab, are evaluated on the main page only, and may notify twice if two tabs are open without Web Locks (see [ALERTS.md](ALERTS.md)).
- **Verification gap:** unit and integration tests do not prove live chart rendering or drawing/indicator interaction. Only one browser smoke test exists, and untested areas include the alert engine, watchlist, replay, the drawing controller and most indicator visuals (marked in [TEST_REGISTRY.md](TEST_REGISTRY.md)).
- **No performance baseline:** runtime bottlenecks and gains are unmeasured ([PERFORMANCE.md](PERFORMANCE.md)). Multi-chart runs up to four full app instances.
- **External services:** Binance availability, rate limits and CORS are outside the app's control (watchdog and back-off handle drops). No visible "stale data" indicator exists when the WebSocket is down.
- **Lightweight Charts 5.3.0:** updated from 4.2.0 (the series and marker API changed, see [VENDOR_LIBRARY.md](VENDOR_LIBRARY.md)). The TradingView attribution logo is drawn by the library itself; a headless render showed it in the bottom-left corner of the chart. A later release than 5.3.0 has not been checked.

## Open improvement items

Carried over from the last full audit (2026-11-18), which found no critical issues. Its security and automation findings (CSP, SRI, CI, symbol validation, logging, reduced motion) have since been implemented; the items below remain open and are **not re-verified**.

| Priority | Item |
| --- | --- |
| Medium | Add ESLint (flat config, dev-only) with the cross-fragment globals listed, plus a formatter check |
| Medium | Convert important source-text tests into behaviour tests (`node:vm` with stubs) |
| Medium | Run the Playwright smoke test in CI |
| Medium | Show a "delayed / offline" badge when data is stale (the watchdog already tracks it) |
| Low | Validate Binance payload shapes (`lastPrice`, kline arrays) in `ingest()` and `history.js` |
| Low | Versioned localStorage schema and migration helper beyond alerts |
| Low | Split the largest files when next touched: `indicators/core/engine.js`, `ui/alert-dialog.js` |
| Low | Record profiling baselines before any optimisation |
| Low | Add a `LICENSE` file and a changelog |
| Optional | Settings and drawings export/import, extra indicators (Bollinger, MACD, ATR), in-app shortcut help |
