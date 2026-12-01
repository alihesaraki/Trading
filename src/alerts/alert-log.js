/* ---------- Event log (one entry per notification, expiry and stop), newest first ---------- */
export const alertLogEntries = () => alertLog.slice(0, MAX_ALERT_LOG_ENTRIES);
export function appendAlertLogEntries(entries) {
    const known = new Set(alertLog.map(e => e.eventKey).filter(Boolean));
    const fresh = entries.filter(e => !known.has(e.eventKey));
    alertLog = [...fresh.reverse(), ...alertLog].slice(0, MAX_ALERT_LOG_ENTRIES);
}
function keepNewestFiredAlerts() {
    const keep = new Set(firedAlerts().slice(0, MAX_FIRED_ALERTS).map(a => a.id));
    alerts = alerts.filter(a => !a.fired || keep.has(a.id));
}
export const newAlertId = () => 'a' + Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36);
const alertEventBase = (a, reason, now, eventKey) => ({ id: newAlertId(), eventKey, alertId: a.id, s: a.s, kind: a.kind || 'price', reason, time: now });
const stopEventText = (a, reason) => (reason === 'expired'
    ? `Expired: ${alertConditionSummary(a, alertPriceText)} was not reached within ${a.candles} candles (${a.candleInterval})`
    : reason === 'missed' ? 'Stopped: the vertical line passed while the alert engine was offline.'
    : `Stopped: the drawing of this alert was deleted · ${alertConditionSummary(a, alertPriceText)}`);
/* active/paused -> stopped. -> { alert, event } for commitAlertEntries */
export function stopAlert(a, reason, now) {
    a.fired = now; a.endReason = reason; delete a.paused;
    return { alert: a, event: { ...alertEventBase(a, reason, now, `${a.id}:${reason}:${now}`), title: alertDisplayTitle(a, alertPriceText), text: stopEventText(a, reason) } };
}
function rebaseMovingAlert(a, price, now) {
    a.base = price; a.price = price; /* the next move is measured from where this one was reported */
    if (hasCandleWindow(a)) a.windowStartBar = alertCandleWindowStart(a.candleInterval, now);
}
/* Records one notification on the alert and returns { alert, event }. The text is written BEFORE the reference moves, so {{price}} and
   {{condition}} describe the alert that fired, not the one that is waiting now. `extra` = more fields to set (an indicator's lastBar). */
export function fireAlert(a, price, now, extra = {}) {
    const count = (a.triggerCount || 0) + 1;
    const view = { ...a, ...extra, hit: price, lastTriggered: now, triggerCount: count };
    const event = {
        ...alertEventBase(a, 'triggered', now, `${a.id}:${count}`), hit: price,
        title: alertDisplayTitle(view, alertPriceText), text: alertNotificationText(view, alertPriceText, now),
    };
    Object.assign(a, extra);
    a.hit = price; a.lastTriggered = now; a.triggerCount = count;
    if (a.trigger === 'every') { if (isMovingCondition(a.condition) && !a.moveInterval) rebaseMovingAlert(a, price, now); }
    else { a.fired = now; a.endReason = 'triggered'; delete a.paused; }
    return { alert: a, event };
}
/* Cross-tab claim. When another context changed the stored alerts since this one last read or wrote them, the stored state decides:
   an entry is dropped when the alert was deleted, stopped or (for a trigger) paused elsewhere, or when that trigger was already
   announced (its sequence number is stored). The accepted entries are merged into the STORED list, so nothing another tab saved is
   overwritten. When nothing changed elsewhere (the normal case) there is nothing to claim against and no storage is read. */
function claimAlertEntries(entries) {
    if (!alertListChangedElsewhere()) return entries;
    const stored = readStoredAlerts();
    if (stored.unreadable) return entries;
    const byId = new Map(stored.alerts.map(a => [a.id, a])), known = new Map(alerts.map(a => [a.id, a]));
    const accepted = [];
    for (const entry of entries) {
        const current = byId.get(entry.alert.id), triggered = entry.event.reason === 'triggered';
        if (!current || current.fired || (triggered && current.paused)) continue;
        if (triggered && (current.triggerCount || 0) >= entry.alert.triggerCount) continue;
        byId.set(current.id, entry.alert);
        accepted.push(entry);
    }
    alerts = [...byId.values()].map(a => { const mine = known.get(a.id); if (mine && mine !== a && mine.lastPrice !== undefined && a.lastPrice === undefined) { a.lastPrice = mine.lastPrice; a.lastTime = mine.lastTime; } return a; });
    alertLog = readStoredAlertLog();
    return accepted;
}
/* One save and one announcement for everything that happened in this tick */
export function commitAlertEntries(entries) {
    if (!entries.length) return;
    const accepted = claimAlertEntries(entries);
    invalidateAlertIndex();
    if (!accepted.length) { markAlertStorageSeen(); emitAlertsChanged(); return; }
    appendAlertLogEntries(accepted.map(e => e.event));
    keepNewestFiredAlerts();
    if (!persistAlerts().ok) { reloadAlertsFromStorage(); return; }
    notifyAlertsFired(accepted.filter(e => e.event.reason === 'triggered'));
}

