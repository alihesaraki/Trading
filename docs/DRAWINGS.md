# Drawing tools

Implementation: `src/drawings/`, assembled into `dist/drawings.js` (one strict-mode IIFE) by `scripts/build.mjs` in the order declared in `scripts/manifest.mjs`.

## Structure

- `core/` (`types`, `math`, `tool-common`, `finance`): shared types and helpers.
- `tools/` (`lines`, `fib`, `shapes`, `annotations`, `position`, `measure`, `volume-profile`): tool families. Each tool declares its `hotkey`.
- `runtime/registry.js`: registers tools for exactly two toolbar tabs, **Lines** and **Tools**.
- `runtime/` (`store`, `coords`, `primitives`, `controller` plus `controller-input`, `-gestures`, `-edit`, `-render`): storage with undo/redo history, coordinate conversion, rendering primitives and interaction. The `controller-*` fragments extend `Controller.prototype` and must load after `controller.js`.
- `ui/` (`icons`, `wall-time`, `panel`, `panel-floating`, `panel-settings`) and `index.js` (`initDrawings`, `window.DR`): toolbar, floating bar, settings window, initialisation.

## Behaviour

- Drawings are stored as `{time, price}` anchors, persisted per symbol under `dr:v1:<SYMBOL>`. A save emits `tv-drawings-saved`; the same coin shown in another chart reloads through the `storage` event.
- Because anchors are real prices and times, switching the price scale between linear and log does not rewrite them (see [PRICE_SCALE.md](PRICE_SCALE.md)).
- The overlay refreshes when the chart-view signature changes, which keeps drawings aligned during pan, zoom and live updates.
- Arrow keys nudge selected, unlocked drawings: left/right one bar, up/down a few pixels of price.
- Alertable types: horizontal line, horizontal ray, trend line, vertical line, rectangle, parallel channel (see [ALERTS.md](ALERTS.md)).
- Shortcuts are listed in [KEYBOARD_SHORTCUTS.md](KEYBOARD_SHORTCUTS.md).

## Changing drawings

Edit the source fragments, run the build, and validate creation, selection, dragging, hit-testing, undo/redo, persistence and chart pan/zoom **in a browser**: the drawing controller has no unit tests (`store`, `registry`, `math`, `finance` and `wall-time` do).
