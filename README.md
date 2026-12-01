# trading-chart

A Trading-style candlestick chart for Binance USDT-M Futures. Plain browser JavaScript: no framework, no bundler at runtime, no backend, and no npm runtime dependencies. Charts use the self-hosted Lightweight Charts 5.3.0 (`assets/vendor/`).

Features: live candles (WebSocket), watchlist, indicators, drawing tools, price and indicator alerts, bar replay, multi-chart (up to 4 panes), and a mobile layout.

Node.js 26 LTS is needed only for the build and tests. Run `nvm install` and `nvm use` in the project root to match GitHub Actions.

---

## Layout

```
tview-chart/
├── index.html            Entry page: skeleton loader, CSP meta tag, loads assets/js/loader.js and dist/min/* (classic scripts)
├── package.json          npm scripts (build, test, lint); no runtime deps
├── eslint.config.mjs     ESLint config
├── assets/
│   ├── images/           favicons, long/short position icons
│   ├── js/early-fetch.js starts the coin-list downloads before the bundles are parsed (reply is picked up by core/http.js)
│   ├── js/loader.js      loads the chart library (local copy, then CDNs) and then the app bundles
│   └── vendor/           lightweight-charts.standalone.production.js
├── dist/                 GENERATED bundles (never hand-edit); dist/min/ is not committed
│   ├── app.js            from manifest bundle "app"
│   ├── indicators.js     from manifest bundle "indicators"
│   ├── drawings.js       from manifest bundle "drawings" (ESM → IIFE)
│   └── style.css         from manifest bundle "styles"
├── src/                  ALL source (JS + CSS), grouped by feature
├── scripts/              build, minify, checks, test selector, registry
├── tests/                integration, e2e, helpers, test-registry.json
├── docs/                 design docs (see Documentation below)
└── .github/workflows/    ci.yml, deploy.yml
```

### `src/` by feature

| Folder | Files (main) | Role |
|---|---|---|
| `core/` | `bootstrap.js` (KEYS, store, constants), `events.js` (appEvents), `exchange.js` (Binance endpoints), `http.js`, `dom.js`, `app-state.js`, `state.js`, `time-format.js`, `startup.js` | Foundation, boot, state |
| `core/styles/` | `tokens.css`, `base.css` | Theme tokens and base styles |
| `chart/` | `chart.js`, `chart-type.js`, `candle-colors.js`, `background.js`, `cache.js`, `fit.js`, `header.js`, `countdown.js`, `price-scale.js`, `color-palette.js`, `context-menu.js` | Chart creation, types, scale, header |
| `chart/styles/` | `chart-overlays.css`, `settings.css` | Chart CSS |
| `data/` | `history.js`, `history-sync.js`, `older-history.js`, `candle-updates.js`, `candle-rollover.js`, `websocket.js`, `watchdog.js`, `daily-open.js`, `ticker-data.js`, `market-caps.js`, `symbol-switch.js` | Candle history, live updates, connection health |
| `watchlist/` | `core.js`, `sections.js`, `drag-drop.js`, `columns.js`, `panel.js` | Coin list |
| `watchlist/styles/` | `watchlist.css` | Watchlist CSS |
| `alerts/` | `alert-conditions.js`, `alert-storage.js`, `alert-state.js`, `alert-normalize.js`, `alert-eval.js`, `alert-leader.js`, `alert-actions.js`, `alert-indicator.js`, `alert-chart-lines.js`, `alert-dialog.js`, `alert-panel-*.js`, `alert-rows.js`, `alert-toolbar.js`, `alert-sound.js`, `alert-notify.js`, `alert-log.js`, `alert-common.js` | Alert rules, storage, evaluation, UI |
| `alerts/styles/` | `alerts.css` | Alert CSS |
| `indicators/core/` | `kit.js` (INDREG/INDKIT), `engine.js` (window.IND), `engine-menu.js`, `engine-settings-panel.js`, `engine-oscillator-drag.js`, `alert-signals.js` | Indicator engine |
| `indicators/shared/` | `ma-base.js`, `rsi-core.js` | Shared calc code |
| `indicators/modules/` | `sma.js`, `ema.js`, `smma.js`, `rsi.js`, `dmi.js`, `halftrend.js`, `volume.js` (+ `*.test.mjs`) | One file per indicator |
| `indicators/styles/` | `indicator-settings.css` | Indicator CSS |
| `drawings/` | `index.js` (window.DR), `host.js` | Drawing engine entry |
| `drawings/core/` | `types.js`, `math.js`, `finance.js`, `tool-common.js` | Geometry and finance helpers |
| `drawings/tools/` | `lines.js`, `fib.js`, `shapes.js`, `annotations.js`, `position.js`, `measure.js`, `volume-profile.js` | Drawing tool definitions |
| `drawings/runtime/` | `registry.js`, `store.js`, `coords.js`, `primitives.js`, `controller.js`, `controller-input.js`, `controller-gestures.js`, `controller-edit.js`, `controller-render.js` | Interaction, rendering, storage |
| `drawings/ui/` | `icons.js`, `panel.js`, `panel-floating.js`, `panel-settings.js`, `wall-time.js` | Drawing UI |
| `drawings/styles/` | `drawing-tools.css` | Drawing CSS |
| `replay/` | `replay.js` | Bar replay |
| `replay/styles/` | `replay.css` | Replay CSS |
| `multichart/` | `multichart.js` (window.MC), `pane-bridge.js`, `pane-mode.js` | Multi-chart coordinator and iframe panes |
| `multichart/styles/` | `multichart.css` | Multi-chart CSS |
| `ui/` | `toolbar.js`, `context-menu.js`, `confirm-dialog.js`, `mobile-nav.js` | Shared UI |
| `ui/styles/` | `topbar.css`, `menus.css`, `forms.css`, `color-picker.css`, `responsive.css`, `mobile.css`, `confirm.css` | UI CSS |

Unit tests sit next to their source as `src/**/*.test.mjs`.

---

## Build model

`scripts/manifest.mjs` is the single source of truth. It lists each bundle's files in **execution order**:

| Bundle | Output | Source dir |
|---|---|---|
| `app` | `dist/app.js` | `src/` (many features) |
| `indicators` | `dist/indicators.js` | `src/indicators/**` |
| `drawings` | `dist/drawings.js` | `src/drawings/**` (strict IIFE) |
| `styles` | `dist/style.css` | CSS partials in cascade order |

Rules:
- Edit `src/`, never `dist/`. Run `npm run build` and commit `dist/` with the source change. CI fails when `dist/` differs from a fresh build.
- A new file must be added to `manifest.mjs`. Files not in the manifest are never shipped.
- Classic scripts share one global scope, so order matters. Top-level `let`/`const`/`class` must be declared before use, and no fragment may be declared twice in a bundle.
- Files in `esm` lists are real ES modules; `scripts/esm.mjs` bundles them into IIFEs and publishes their exports as globals.

### Load order (browser)

`index.html` → `assets/js/loader.js` → Lightweight Charts vendor JS → `dist/min/*.js` (`app.js`, `indicators.js`, `drawings.js`) → CSS. The loader inserts scripts in order. `index.html` references `dist/min/*`, which is produced by `npm run build:min` and not committed, so run that before opening the page.

### Multi-chart

Panes 2–4 are this same page loaded in an iframe as `index.html?pane=N` (N = 1–3). A pane shares the timeframe with the main chart, uses its own symbol, and runs its own WebSocket.

---

## Global names

| Name | Defined in | Purpose |
|---|---|---|
| `store`, `KEYS` | `core/bootstrap.js` | Safe localStorage wrapper; all storage key names |
| `EXCHANGE` | `core/exchange.js` | Binance REST/WS paths |
| `appEvents`, `APP_EVENTS` | `core/events.js` | Pub/sub event hub |
| `IND`, `INDREG`, `INDKIT` | `indicators/core/*` | Indicator engine and registry |
| `DR` | `drawings/index.js` | Drawing engine |
| `MC` | `multichart/multichart.js` | Multi-chart coordinator |

Always read and write storage via `store.get(KEYS.x)` / `store.set(KEYS.x, v)`. Never hardcode a key name.

---

## Commands

```bash
npm run build          # src → dist/
npm run build:min      # build + dist/min/ (needed for index.html)
npm test               # unit + integration (node --test)
npm run test:unit      # src/**/*.test.mjs
npm run test:integration
npm run test:file -- <file.test.mjs>
npm run test:changed   # run tests impacted by changed files
npm run test:e2e       # smoke e2e (Playwright/browser)
npm run check:syntax   # node --check on dist and scripts
npm run check:dist     # build, then verify dist/ integrity
npm run check:integrity
npm run lint           # eslint .
npm run test:registry:write   # refresh tests/test-registry.json after adding modules
```

Serve the repo root with any static server, e.g. `python -m http.server 8000`, and open `http://localhost:8000`.

---

## Key contracts (enforced by tests)

| Contract | Test |
|---|---|
| Load order, no duplicate declarations | `tests/integration/load-order.test.mjs` |
| Every src file listed in the manifest once | `manifest-completeness.test.mjs` |
| dist/ matches a fresh build | `build-reproducible.test.mjs`, CI |
| Storage keys come from `KEYS` | `storage-keys.test.mjs` |
| Module boundaries and feature isolation | `module-boundaries.test.mjs`, `feature-boundaries.test.mjs` |
| Iframe/host coupling | `host-coupling.test.mjs` |
| index.html skeleton | `skeleton.test.mjs` |
| Vendor license present | `vendor-library.test.mjs` |

---

## Security

- The CSP meta tag in `index.html` limits scripts to `'self'` plus SRI-checked CDN fallbacks, and limits connections to Binance and CoinGecko endpoints.
- No secrets and no backend. Data is stored in localStorage only.

---

## Documentation

| Doc | Read for |
|---|---|
| [DOCS_HUB.md](DOCS_HUB.md) | Original documentation hub (moved from docs/README.md) |
| [docs/AGENTS.md](docs/AGENTS.md) | Rules for AI agents (read first when editing) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Build, load order, contracts, persistence |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Workflow and recipes |
| [docs/TESTING.md](docs/TESTING.md) · [TEST_REGISTRY.md](docs/TEST_REGISTRY.md) | Tests, selector, registry |
| [docs/ALERTS.md](docs/ALERTS.md) | Alerts |
| [docs/INDICATORS.md](docs/INDICATORS.md) | Indicators |
| [docs/DRAWINGS.md](docs/DRAWINGS.md) | Drawings |
| [docs/KEYBOARD_SHORTCUTS.md](docs/KEYBOARD_SHORTCUTS.md) | Shortcuts |
| [docs/PRICE_SCALE.md](docs/PRICE_SCALE.md) | Linear/log scale |
| [docs/MOBILE_RESPONSIVE.md](docs/MOBILE_RESPONSIVE.md) | Mobile layout |
| [docs/PERFORMANCE.md](docs/PERFORMANCE.md) · [TECHNICAL_DEBT.md](docs/TECHNICAL_DEBT.md) | Performance notes, known limits |
| [docs/VENDOR_LIBRARY.md](docs/VENDOR_LIBRARY.md) | Lightweight Charts and CDN fallbacks |

---

## For AI agents

1. Read `docs/AGENTS.md`, then `docs/ARCHITECTURE.md`.
2. Find the file in `scripts/manifest.mjs` and check its neighbors for load-order dependencies.
3. Edit `src/` only. Run `npm run build`, then `npm run test:changed`.
4. Update tests, `tests/test-registry.json`, and the relevant docs.

---

## Disclaimer

Indicators and drawings are analysis aids, not trading advice. Charts use TradingView Lightweight Charts™ 5.3.0 (Apache-2.0). Data comes from Binance public APIs. This is an independent project and is not affiliated with Binance or TradingView.
