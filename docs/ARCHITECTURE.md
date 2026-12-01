# Architecture

## Runtime shape

`index.html` ends with an inline loader. It loads Lightweight Charts 5.3.0 (local file first, then jsDelivr, cdnjs and unpkg, each checked by Subresource Integrity against `LIB_INTEGRITY`), then `dist/app.js`, `dist/indicators.js` and `dist/drawings.js` in that order. These are **classic scripts, not ES modules**: they share one global scope, and execution order is a runtime contract.

- `indicators.js` may use names from `app.js`. `app.js` calls the indicator engine defensively (`window.IND && IND.full()`).
- `drawings.js` only sees `window` properties (`TVDR`, `IND`, `LightweightCharts`, the DOM ids `#cw` and `#chart`), the alert helpers exposed on `window` (`openAlertForDrawing`, `canAlertOnDrawing`, `toggleDrawingAlert`, `hasDrawingAlert`, `getDrawingAlertSummaries`) and `window.PaneBridge`.
- Chart history, the live socket and the ticker list start independently. Initial REST requests use the same timeout, retry and host cooldown rules as later requests.

## Build

```
src/{core,chart,data,alerts,watchlist,ui,replay,multichart}/*.js  ->  dist/app.js         (concatenated, no wrapper)
src/indicators/**/*.js                                          ->  dist/indicators.js  (concatenated)
src/drawings/**/*.js                                            ->  dist/drawings.js    (one "use strict" IIFE)
src/<feature>/styles/*.css                                      ->  dist/style.css      (cascade order from the manifest)
```

`scripts/manifest.mjs` is the single source of truth for **which files** go into each bundle and **in what order**; `scripts/build.mjs` reads it. File names carry no numeric prefixes. An unlisted file is silently never bundled (`manifest-completeness.test.mjs` fails if one exists). `dist/` is committed so static hosting works without a build step; CI rebuilds it and fails on any diff.

## Source ownership

| Folder | Responsibility |
| --- | --- |
| `src/core/` | bootstrap (constants, `store`, `log`, `KEYS`, `PANE`), event hub, time formatting, shared state, startup |
| `src/chart/` | chart creation, chart types, candle colours, background, fit/reset, cache, countdown, price scale, header |
| `src/data/` | exchange description, candle updates, history (initial, older, sync), rollover, daily open and ticker data, WebSocket, watchdog, alert engine |
| `src/watchlist/` | watchlist core, sections, drag & drop, columns, panel |
| `src/alerts/` | alert rules, storage, evaluation, firing, alert UI |
| `src/replay/` | bar replay |
| `src/multichart/` | multi-chart layout, pane bridge, pane mode |
| `src/ui/` | context menu, toolbar, mobile navigation and pane mode |
| `src/indicators/core/` | `kit.js` (registry `INDREG`, helpers `INDKIT`, module contract), `engine.js` (legend, series lifecycle, settings logic; owns `var IND`), engine view fragments, `alert-signals.js` |
| `src/indicators/shared/` | calculation cores reused by several indicators (`ma-base`, `rsi-core`) |
| `src/indicators/modules/` | one file per indicator; each registers itself |
| `src/drawings/` | `core/` types, math, finance; `tools/` tool families; `runtime/` registry, store, coords, primitives, controller (+ `controller-*` fragments); `ui/` icons, panel, floating bar, settings; `index.js` entry (`initDrawings`, sets `window.DR`) |
| `src/<feature>/styles/` | CSS partials, one folder per feature (`styles/` inside each feature folder) |
| `scripts/` | build, manifest, test selector and registry tooling |

## Load order (summary; the manifest is authoritative)

**`dist/app.js`**

1. core: `bootstrap`, `events`, then `core/exchange`, `chart/color-palette`, `time-format`, `state`
2. chart: `chart` (creates `chart`, `series`, `window.TVDR`), `chart-type`, `candle-colors`, `background`, `fit`, `cache`
3. candle data: `candle-updates`, `history`, `history-sync`, `older-history`, `candle-rollover`; then `chart/countdown`, `ui/context-menu`, `chart/price-scale`, `ui/toolbar`, `chart/header`, `ui/replay`
4. watchlist: `core`, `daily-open`, `sections`, `drag-drop`, `columns`, `panel`; then `data/ticker-data`
5. alert engine (no DOM): `alert-conditions` -> `alert-storage` -> `alert-leader` -> `alerts`
6. `data/websocket`, `data/watchdog`
7. alert UI: `alert-common` -> `alert-sound` -> `alert-notify` -> `alert-dialog` -> `alerts`
8. `ui/pane-bridge`, `ui/pane-mode`, `core/startup`, `ui/mobile-nav` (intentionally after startup), `ui/multichart`

**`dist/indicators.js`:** `kit` -> `shared/*` -> `modules/*` -> `engine-settings-panel`, `engine-oscillator-drag`, `engine-menu`, `alert-signals` -> `engine` (must stay last).

**`dist/drawings.js`:** `core/*` -> `tools/*` -> `runtime/{registry,store,coords,primitives,controller}` -> `controller-{input,gestures,edit,render}` (extend `Controller.prototype`, must follow `controller.js`) -> `ui/*` -> `index.js`. The registry defines exactly two toolbar tabs: **Lines** and **Tools**.

**`dist/style.css`:** `tokens, base, topbar, chart-overlays, watchlist, menus, forms, color-picker, settings, drawing-tools, responsive, replay, alerts, multichart, mobile, indicator-settings`. Do not reorder.

## Enforced contracts

| Contract | Where it lives | Enforced by |
| --- | --- | --- |
| Fragment order: no name declared twice in a bundle; no `let`/`const`/`class` read at load time before its declaration | `scripts/manifest.mjs` | `tests/integration/load-order.test.mjs` (scanner in `tests/helpers/script-scan.mjs`) |
| Every source file is listed in the manifest exactly once | `scripts/manifest.mjs` | `manifest-completeness.test.mjs` |
| `dist/` equals a fresh build | `dist/` | `build-reproducible.test.mjs`, CI |
| Exchange details (REST paths, stream names, frame envelope) | `src/core/exchange.js` (`EXCHANGE`) | `module-boundaries.test.mjs` |
| Crossing the iframe boundary (`parent`, `contentWindow`) | `src/multichart/pane-bridge.js` (`PaneBridge`) | `module-boundaries.test.mjs` |
| Cross-feature notifications (price, kline, stream open, streams changed, stream request) | `src/core/events.js` (`appEvents`, `APP_EVENTS`): the stream layer publishes, the alert engine subscribes | `module-boundaries.test.mjs` (the WebSocket layer never names the alert engine) |
| localStorage keys | `KEYS` in `src/core/bootstrap.js` | `storage-keys.test.mjs` |
| Boot of all bundles, live tick, alert firing, multi-chart pane wiring | built `dist/` served over http with Binance mocked | `tests/e2e/smoke.e2e.cjs` (`npm run test:e2e`; needs `npm i -D playwright` and Chrome, set `CHROME_PATH` if needed) |

Known gaps in these contracts: `index.html` reads `chartSelectedSymbol` and `chartSelectedTimeframe` as literals because it runs before the bundle; the drawings bundle reaches the alert engine through `window.*` facades; kline payloads are still read in their raw Binance shape by their consumers.

## Persistence

All storage goes through `store`, a safe `localStorage` wrapper that never throws. Key names live in `KEYS` (`core/bootstrap.js`). Stored values are user data: never rename a key or change a stored shape without migration code.

| Area | Keys |
| --- | --- |
| Selection and layout | `chartSelectedSymbol` (`.p<N>` suffix per pane), `chartSelectedTimeframe`, `mcLayout` |
| Chart appearance | `chartType`, `lineCfg`, `cc`, `cco`, `cs`, `stTab`, `bg`, `hdr`, `tview-price-scale-mode`, `tz` |
| Watchlist | `favs`, `flags`, `ord`, `secs`, `secOf` (+ scoped `secs_*`, `secOf_*`), `cw2`, `sw2`, `sh`, `sf`, `watchlistHidden`, `dopen` |
| Misc UI | `mobileTools`, `rpSpeed` |
| Indicators | `inds`, `indsV`, `isTab`, `lgc`, `rsiPaneHeight`, `indDef:<type>` |
| Alerts | `alerts`, `alertLog`, `alertSchema`, `alertsBackup`, `alertsRejected`, `alertLeader`, `alertGroupBySymbol`, `alertPanelPos` |
| Drawings | `dr:v1:<SYMBOL>` |

Keys marked "(sync)" in `KEYS` (`chartSelectedTimeframe`, `chartType`, `tz`, `inds`, `alertLeader` and the drawing keys) are watched through the `storage` event for cross-chart and cross-tab sync.

## Security

- A CSP `<meta>` in `index.html` allows scripts from `'self'`, two inline scripts by sha256 and the three CDN fallbacks; `connect-src` is limited to `fapi.binance.com` and `fstream.binance.com`; `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`. `style-src` still needs `'unsafe-inline'` (see [TECHNICAL_DEBT.md](TECHNICAL_DEBT.md)).
- Editing an inline `<script>` in `index.html` changes its hash: update the CSP.
- Symbols from the exchange are validated on ingest and escaped before use in markup. All stored and imported data (alerts, drawings) is treated as untrusted and validated.
- No secrets exist in the frontend; there is no backend.

## Multi-chart (up to 4 charts)

Chart 1 is the page's own chart. Charts 2-4 are **the same app inside iframes** (`index.html?pane=N`, `PANE` in `core/bootstrap.js`), so each keeps its own chart, indicators, drawings, replay and WebSocket without shared global state. The main page (`ui/multichart.js`, global `MC`) drives them; `ui/pane-mode.js` is the pane side, `ui/pane-bridge.js` the only code that crosses the iframe boundary. It works over http(s) only and on windows wider than 820 px; otherwise the app stays in single-chart mode. Pane mode is inert on the main page, and only the main page (alert leader) evaluates alerts.

| Shared | How |
| --- | --- |
| Timeframe | the main page writes `chartSelectedTimeframe`; panes follow through the `storage` event |
| Indicators | each chart saves `inds` and rebuilds from it on a `storage` event (`IND.reload()`) |
| Chart type | `chartType` key + `storage` event |
| Coin table | panes read the main page's `map` through `MC.getMap()` (no second 24h download, no daily-open requests) |
| Drawings of the same coin | `storage` event on `dr:v1:<symbol>` reloads the other chart's store |

- **Active chart:** clicking a chart activates it (`MC.activate`). The watchlist (`select()` -> `MC.routeSelect`) sets the coin of the active chart; Replay in the top bar acts on it.
- **Left drawing toolbar:** only one exists (the main page's). A second `DrawingUI` built with `Proxy` objects forwards every call to the active chart's `DR.ctl` / `DR.store`. Each chart keeps its own floating bar and settings window inside its own cell; charts notify the toolbar through `MC.barChanged`.
- **Data use:** only the active chart keeps the 100 ms `aggTrade` stream (`window.mcInactive`); the others follow the 250 ms `kline` stream.
- Each pane remembers its coin under `chartSelectedSymbol.p<N>`; the layout is stored under `mcLayout`.
- `index.html` strips the `max-width` media rules inside an iframe so a narrow cell never gets the phone layout.

## Refactoring constraints

- Never load source fragments individually in the browser.
- Treat global names and script order as internal public interfaces.
- Do not reorder CSS partials casually; cascade order is behaviour.
- After behaviour-affecting changes, validate chart interaction, live candle updates, watchlist, indicator calculations, drawing hit-testing and persistence in a browser.
