/* ---------- Alerts: data and evaluation (no DOM) ----------
   Storage, validation, migration and quota handling: alert-storage.js. Tab leadership: alert-leader.js. Pure rules: alert-conditions.js.
   Three kinds of alert are stored in localStorage ('alerts'):
   - price:     one or two levels (or a moving amount) on one symbol with a condition: crossing / crossing up / crossing down,
                greater / less than, entering / exiting / inside / outside a channel, moving up / down by % or by an amount.
                "Moving up %" may carry a Number of Candles: a window of real candles of the timeframe chosen at creation (see conditions).
                Alerts saved before conditions existed have no `condition`; they keep the old level-based behaviour ('level').
   - drawing:   a drawing of the symbol (horizontal line / ray, trend line, vertical line, rectangle, parallel channel). The alert
                reads the drawing from its own storage, so moving or extending the drawing moves the alert with it. When the drawing is
                deleted the alert is stopped at once ('drawing_removed') and stops counting against the active limit.
   - indicator: one condition of one indicator on one symbol AND one timeframe, both chosen by the alert. It never reads the chart: it
                keeps its own candle history per (symbol, timeframe), fed by its own kline stream (websocket.js calls
                checkSymbolIndicatorAlerts for every kline) and calculates the indicator with the settings saved in the alert.
   Trigger modes (the only two): 'once' (stops for good after its first notification) and 'every' (notifies on each fresh crossing: the
   condition must become false and true again, repeated ticks inside the condition never repeat it).
   Lifecycle, mutually exclusive: active <-> paused; active/paused -> stopped (`fired` = the time, `endReason` = why:
   'triggered' | 'expired' | 'drawing_removed'). A stopped alert never evaluates again; only an explicit restart re-arms it.
   Every notification is also written to the log ('alertLog', newest first, at most 300). The log and the stopped alerts are separate:
   clearing or trimming the log never touches alerts, and a deleted log line never comes back.
   One leader tab evaluates and notifies (alert-leader.js); a trigger is also claimed against the stored state before it is announced.
   There is no server: a tab must stay open. UI: alert-dialog.js, alert-notify.js, alert-panel-*.js, alert-rows.js, alert-chart-lines.js */
export const ALERT_SWEEP_MS = 5000, INDICATOR_ALERT_MIN_CANDLES = 300, INDICATOR_ALERT_MAX_CANDLES = 1500, INDICATOR_ALERT_TRIM_AT = 1600;
export const INDICATOR_ALERT_RETRY_MS = 15000, INDICATOR_CATCH_UP_CANDLES = 5, DRAWINGS_CACHE_MS = 1000, DRAWINGS_CACHE_MAX = 40;
const EMPTY_ALERT_LIST = Object.freeze([]);

/* "65,000.5" using the decimals of the symbol (2 when the symbol is unknown) */
export const alertPriceText = (symbol, price) => {
    const decimals = map[symbol] ? map[symbol].dec : 2;
    return Number(price).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
};
/* Exchange time: the local clock corrected by the server offset the chart already measures (candle boundaries are exchange time) */
export const alertNow = () => Date.now() + (typeof skewOk !== 'undefined' && skewOk && Number.isFinite(skew) ? skew : 0);
export const alertEngineRuns = () => !PANE && alertIsLeader();

/* ---------- State ---------- */
/* alerts, alertLog and the derived views (alertIndex, alertSymbolCache, alertStreamCache; rebuilt lazily) live in core/state.js */
export const alertListeners = [], alertFireListeners = [];
export function invalidateAlertIndex() { alertIndex = alertSymbolCache = alertStreamCache = null; }
export function emitAlertsChanged() { for (const fn of alertListeners) { try { fn(); } catch (err) { log.warn('alerts-listener', err); } } }
/* `entries` are { alert, event }: the listener gets the live alert and the event (text and title as they were at the moment of the trigger) */
export function notifyAlertsFired(entries) {
    for (const entry of entries) for (const fn of alertFireListeners) { try { fn(entry.alert, entry.event); } catch (err) { log.warn('alerts-fire-listener', err); } }
}

export const pendingAlerts = () => alerts.filter(a => !a.fired);
export const activeAlerts = () => alerts.filter(a => !a.fired && !a.paused);
export const pausedAlerts = () => alerts.filter(a => !a.fired && a.paused);
export const firedAlerts = () => alerts.filter(a => a.fired).sort((a, b) => b.fired - a.fired);
export const indicatorAlertKey = (symbol, interval) => `${symbol}|${interval}`;
export function rebuildAlertIndex() {
    alertIndex = new Map(); const streams = new Set(), symbols = new Set();
    for (const a of alerts) {
        const key = isIndicatorAlert(a) ? indicatorAlertKey(a.s, a.interval) : a.s;
        if (!alertIndex.has(key)) alertIndex.set(key, []);
        alertIndex.get(key).push(a);
        if (a.fired || a.paused) continue;
        symbols.add(a.s);
        if (isIndicatorAlert(a)) streams.add(key);
    }
    alertSymbolCache = [...symbols]; alertStreamCache = [...streams];
}
export const indexedAlerts = key => { if (!alertIndex) rebuildAlertIndex(); return alertIndex.get(key) || EMPTY_ALERT_LIST; };
/* symbols and kline streams that must stay subscribed so alerts keep working (the leader tab only: other tabs do not evaluate) */
export const alertSymbols = () => { if (!alertIndex) rebuildAlertIndex(); return alertIsLeader() ? alertSymbolCache : []; };
export const indicatorAlertStreams = () => { if (!alertIndex) rebuildAlertIndex(); return alertIsLeader() ? alertStreamCache : []; };
export const indicatorAlertsFor = (symbol, interval) => indexedAlerts(indicatorAlertKey(symbol, interval)).filter(a => !a.fired && !a.paused);

/* ---------- Loading, reloading, persisting ---------- */
export function markAlertStorageSeen() {
    rememberStoredAlerts(store.get(ALERT_KEY, []));
    rememberStoredLog(store.get(ALERT_LOG_KEY, []));
}
/* A tick baseline from a previous session is meaningless (the price may have crossed anything meanwhile): crossings start from the first live tick */
const withoutTickBaseline = a => { delete a.lastPrice; delete a.lastTime; return a; };
/* First load of the page: migrate old data (with backup), validate, set invalid entries aside */
export function loadAlertState() {
    migrateAlertStorage();
    const stored = readStoredAlerts();
    alerts = stored.alerts.map(withoutTickBaseline);
    alertLog = readStoredAlertLog();
    invalidateAlertIndex();
    markAlertStorageSeen();
    if (stored.rejected.length) { quarantineAlerts(stored.rejected); writeAlertState(alerts, alertLog); }
}
/* Adopts what another tab (or an undo) stored, keeping the tick baselines this tab already has */
export function reloadAlertsFromStorage() {
    const known = new Map(alerts.map(a => [a.id, a]));
    alerts = readStoredAlerts().alerts.map(a => { const old = known.get(a.id); if (old && old.lastPrice !== undefined) { a.lastPrice = old.lastPrice; a.lastTime = old.lastTime; } return a; });
    alertLog = readStoredAlertLog();
    invalidateAlertIndex();
    markAlertStorageSeen();
    emitAlertsChanged();
}
export function persistAlerts() {
    const written = writeAlertState(alerts, alertLog);
    if (!written.ok) return { ok: false };
    if (written.trimmed) { alerts = written.alerts; alertLog = written.log; } /* memory follows storage only when the trimmed copy really was saved */
    invalidateAlertIndex();
    pruneIndicatorAlertData();
    emitAlertsChanged();
    appEvents.emit(APP_EVENTS.STREAMS_CHANGED); /* subscribe / unsubscribe the alert symbols and kline streams */
    return { ok: written.ok };
}
const snapshotAlertState = () => ({ alerts: JSON.stringify(alerts), log: JSON.stringify(alertLog) });
function restoreAlertState(snapshot) { alerts = JSON.parse(snapshot.alerts); alertLog = JSON.parse(snapshot.log); invalidateAlertIndex(); }
/* A user action as one unit: build on the latest stored state, change it, save it; when the change is refused or cannot be saved the
   previous state is put back, so memory and storage never disagree about what was accepted. `mutate` returns { ok, ... }. */
export function runAlertTransaction(mutate) {
    if (alertListChangedElsewhere()) reloadAlertsFromStorage();
    const snapshot = snapshotAlertState();
    let result;
    try { result = mutate(); } catch (err) {
        restoreAlertState(snapshot); log.warn('alert-transaction', err);
        return { ok: false, error: 'The alert change could not be applied.' };
    }
    if (!result.ok) { restoreAlertState(snapshot); return result; }
    if (result.noop) return result; /* nothing changed: no save, no redraw, no resubscription */
    if (!persistAlerts().ok) { restoreAlertState(snapshot); emitAlertsChanged(); return { ok: false, error: ALERT_STORAGE_FULL_MESSAGE }; }
    return result;
}

