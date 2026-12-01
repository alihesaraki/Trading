# Trading Chart (`tview-chart`)

A TradingView-style market chart for **Binance USDT-M Futures**, written in plain browser JavaScript: no framework, no ES modules, no runtime bundler, no backend, no npm dependencies. One page with a candlestick chart, watchlist, indicators, drawing tools, alerts, bar replay, multi-chart and a mobile layout.

All project documentation lives in this `docs/` folder.

## Documentation map

| Document | Read it when you… |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | need the build model, load order, runtime contracts, persistence or multi-chart design |
| [DEVELOPMENT.md](DEVELOPMENT.md) | change code: commands, recipes, rules for changes |
| [TESTING.md](TESTING.md) · [TEST_REGISTRY.md](TEST_REGISTRY.md) | run, select or add tests (the registry is generated) |
| [AGENTS.md](AGENTS.md) | are an AI agent working in this repository |
| [ALERTS.md](ALERTS.md) | touch price, drawing or indicator alerts |
| [DRAWINGS.md](DRAWINGS.md) | touch drawing tools |
| [INDICATORS.md](INDICATORS.md) | touch indicators (including RSI details) |
| [PRICE_SCALE.md](PRICE_SCALE.md) | touch linear/log scale or Reset Chart |
| [KEYBOARD_SHORTCUTS.md](KEYBOARD_SHORTCUTS.md) | look up or change a shortcut |
| [MOBILE_RESPONSIVE.md](MOBILE_RESPONSIVE.md) | touch the mobile layout |
| [PERFORMANCE.md](PERFORMANCE.md) | touch data usage, WebSocket or coin-list loading |
| [TECHNICAL_DEBT.md](TECHNICAL_DEBT.md) | want known limits and open improvement items |
| [VENDOR_LIBRARY.md](VENDOR_LIBRARY.md) | update the self-hosted Lightweight Charts |

## Features

- Candlestick chart with **Lightweight Charts 5.3.0** (self-hosted in `assets/vendor/`, CDN fallbacks with Subresource Integrity).
- Live data: Binance Futures REST (`fapi.binance.com`) for history and 24h tickers; WebSocket (`fstream.binance.com`) for prices (`aggTrade`) and the forming candle (`kline`).
- Timeframes `1m 5m 15m 1h 4h 1D 1W 1M`; older history loads on scroll-left; gap catch-up after disconnects; instant candle rollover.
- Watchlist: search, All / Favorites / flag filter, sections, drag & drop, resizable columns, movable panel.
- Indicators: SMA, EMA, SMMA, RSI, DMI/ADX, HalfTrend, Volume.
- Drawing tools: lines, Fibonacci, shapes/brush, annotations, long/short position, measure, volume profile; undo/redo; stored per symbol.
- Twelve chart types, one Settings window (symbol, canvas, time zone), Bar Replay, linear/log price scale, context menu, keyboard shortcuts.
- Alerts (price, drawing, indicator) evaluated in the open browser tab.
- Multi-chart: up to 4 charts with one timeframe, one indicator list and one drawing toolbar.
- Mobile layout: bottom tab bar, landscape rail, safe-area handling.
- Chart time zone defaults to `Asia/Tehran`; changeable in Settings → Canvas → Time zone (includes "Browser time zone").

## Quick start

Requirements: Node.js 26 LTS (see `.nvmrc`) for build and tests. Running the app needs only a static file server.

```bash
npm run build          # regenerate dist/ from src/
npm run check:syntax   # node --check on dist/*.js and scripts/*.mjs
npm test               # all unit + integration tests
```

Serve the repository root with any static server and open `index.html`. Classic scripts also work over `file://`, but multi-chart needs http(s).

## Repository layout

```text
index.html            Entry page: DOM skeleton, early data fetch, CSP meta tag, script loader
package.json          Scripts only (no dependencies)
scripts/              manifest.mjs (ORDERED file lists), build.mjs, test-select.mjs, test-registry.mjs, test-selection.mjs
src/{core,chart,data,alerts,watchlist,ui,replay,multichart}/  -> dist/app.js
src/indicators/       core/ shared/ modules/                     -> dist/indicators.js
src/drawings/         core/ tools/ runtime/ ui/ index.js         -> dist/drawings.js
src/<feature>/styles/ CSS partials (cascade order in the manifest) -> dist/style.css
dist/                 GENERATED and committed. Never edit by hand
assets/               images/ (favicons, position icons), vendor/ (Lightweight Charts)
tests/                integration/ · helpers/ · e2e/smoke.e2e.cjs · test-registry.json
src/**/*.test.mjs     unit tests, next to the source they test (node:test, no browser)
docs/                 all Markdown documentation (this folder)
.github/workflows/    ci.yml: syntax check -> rebuild dist and fail on diff -> tests
```

## Three rules to remember

1. **Edit `src/`, never `dist/`.** Run `npm run build` and commit both together; CI fails if `dist/` differs from a fresh build.
2. **`scripts/manifest.mjs` decides what is bundled and in which order.** A source file that is not listed there is never shipped.
3. **Never claim tests passed unless you ran them.** Say plainly what could not be verified without a browser.

## Disclaimer and credits

Indicators and drawings are analysis aids, not trading advice. Charts by [TradingView Lightweight Charts™](https://www.tradingview.com/) 5.3.0 (Apache-2.0; keep the license header in `assets/vendor/`). Data from Binance public APIs. Independent project, not affiliated with Binance or TradingView.
