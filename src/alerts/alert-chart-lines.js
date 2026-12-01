/* ---------- Alerts UI: bell button, manager panel, chart price lines ----------
   Top-bar bell with a badge (pending alert count) and a small draggable panel: Alerts tab (search, filter, sort, group by symbol,
   pause / edit / duplicate / delete per row, stop-all / restart-all, export / import) and Log tab (every notification, restart).
   Creating and editing happen in alert-dialog.js; notifications in alert-notify.js; data and evaluation in alert-state.js, alert-eval.js and alert-log.js.
   Dashed price lines show active price alerts, each with a small bell badge at the left end of the line (drawings that carry an alert get one too; clicking a drawing's bell removes its alert,
   and the drawing toolbar's bell toggles it). Hovering a price alert line shows only a delete icon, centred on the line like TradingView.
   Right-click on the chart -> "Add alert at <price>" creates a quick price alert (context-menu.js calls quickPriceAlertAt). */
export const btnAlert = $('btnAlert');
export const alertPanel = document.createElement('div');
alertPanel.id = 'alertPanel';
alertPanel.setAttribute('role', 'dialog');
alertPanel.setAttribute('aria-label', 'Price alerts');
alertPanel.hidden = true;
document.body.append(alertPanel);

/* ---------- Price lines on the chart (every page, so multi-chart panes show them too) ---------- */
const ALERT_LINE_COLOR = '#f0b90b', ALERT_LINE_HIT_PX = 9, ALERT_LINE_DASHED = 2;
const alertLines = new Map();
let alertLinesSig = '';
/* [{ id, field, price, label }] for the active price alerts of the chart's symbol */
/* alertLineDrag = { id, field, price, startY, moved } while a line is being dragged; its level shows the dragged price until the pointer is released */
let alertLineDrag = null;
const chartAlertLevels = () => activeAlerts().filter(a => a.s === sym && isPriceAlert(a))
    .flatMap(a => alertChartLevels(a).map(level => ({ id: a.id, field: level.field, price: alertLineDrag && alertLineDrag.moved && alertLineDrag.id === a.id && alertLineDrag.field === level.field ? alertLineDrag.price : level.price, label: level.label })));
appEvents.on(APP_EVENTS.HEADER_UPDATED, () => renderAlertLines());
export function renderAlertLines() {
    const levels = chartAlertLevels();
    const sig = sym + '|' + levels.map(l => `${l.id}:${l.field}:${l.price}`).join(',');
    scheduleAlertBadges();
    if (sig === alertLinesSig) return;
    alertLinesSig = sig;
    const live = new Set();
    for (const level of levels) {
        const key = `${level.id}:${level.field}`, entry = alertLines.get(key);
        live.add(key);
        if (!entry) alertLines.set(key, { price: level.price, line: series.createPriceLine({ price: level.price, color: ALERT_LINE_COLOR, lineWidth: 1, lineStyle: ALERT_LINE_DASHED, axisLabelVisible: false, title: '' }) });
        else if (entry.price !== level.price) { entry.line.applyOptions({ price: level.price }); entry.price = level.price; }
    }
    for (const [key, entry] of alertLines) if (!live.has(key)) { series.removePriceLine(entry.line); alertLines.delete(key); }
}

/* ---------- Bell badges: every line that carries an active alert shows a small bell at its left end ----------
   One DOM badge per alert level (price alerts) and per drawing alert, kept on the line by a frame loop that runs only while there is
   something to show. Price-alert bells never take pointer events (the hover delete icon owns that line). A drawing's bell is a button:
   clicking it removes the alert, the same toggle the drawing toolbar's bell offers. */
const ALERT_BADGE_SVG = '<svg viewBox="0 0 16 16" width="11" height="11" focusable="false" aria-hidden="true"><path d="M8 2.1a3.6 3.6 0 0 0-3.6 3.6c0 2.4-1.2 3.3-1.2 4h9.6c0-.7-1.2-1.6-1.2-4A3.6 3.6 0 0 0 8 2.1ZM6.6 11.2a1.5 1.5 0 0 0 2.8 0" fill="currentColor"/></svg>';
const ALERT_BADGE_SIZE_PX = 18, ALERT_BADGE_EDGE_PX = 6;
const alertBadges = new Map();
let alertBadgeFrame = 0;
const clampAlertBadgeX = (x, width) => Math.round(Math.max(ALERT_BADGE_EDGE_PX, Math.min(x, width - ALERT_BADGE_SIZE_PX - ALERT_BADGE_EDGE_PX)));
/* [{ key, y, x, drawingId? }] bells to show: y is the line's height and x the bell's left edge, both in chart pixels */
function alertBadgeTargets(width) {
    const out = [];
    for (const level of chartAlertLevels()) { const y = series.priceToCoordinate(level.price); if (y != null) out.push({ key: `p:${level.id}:${level.field}`, y, x: ALERT_BADGE_EDGE_PX }); }
    const seenDrawings = new Set();
    for (const a of activeAlerts()) {
        if (a.s !== sym || !isDrawingAlert(a) || seenDrawings.has(a.drawingId)) continue;
        const drawing = findAlertDrawing(a), points = drawing && Array.isArray(drawing.points) ? drawing.points : [];
        if (!points.length) continue;
        const ys = points.map(p => series.priceToCoordinate(p.price)).filter(v => v != null);
        if (!ys.length) continue;
        seenDrawings.add(a.drawingId);
        const y = ys.reduce((s, v) => s + v, 0) / ys.length;
        const target = { key: `d:${a.drawingId}`, y, drawingId: a.drawingId };
        /* a horizontal line spans the whole chart, so its left end is the chart edge; any other drawing starts at its left-most point */
        if (drawing.type === 'hline') { out.push({ ...target, x: ALERT_BADGE_EDGE_PX }); continue; }
        const xs = points.map(p => chart.timeScale().timeToCoordinate(p.time)).filter(v => v != null);
        if (xs.length) out.push({ ...target, x: clampAlertBadgeX(Math.min(...xs) - ALERT_BADGE_SIZE_PX - 4, width) });
    }
    return out;
}
function createAlertBadge(target) {
    const el = document.createElement('span');
    el.className = 'al-chart-bell';
    el.innerHTML = ALERT_BADGE_SVG;
    if (target.drawingId) {
        el.classList.add('is-actionable');
        el.setAttribute('role', 'button'); el.tabIndex = 0;
        el.title = 'Remove alert'; el.setAttribute('aria-label', 'Remove alert from this drawing');
        const toggleOff = event => { event.preventDefault(); event.stopPropagation(); toggleDrawingAlertById(target.drawingId); };
        el.addEventListener('click', toggleOff);
        el.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') toggleOff(event); });
        for (const type of ['pointerdown', 'mousedown', 'dblclick']) el.addEventListener(type, event => event.stopPropagation()); /* the chart must not pan or open Settings under the bell */
    } else {
        el.setAttribute('aria-hidden', 'true');
    }
    alertChartHost.append(el);
    return el;
}
function paintAlertBadges() {
    alertBadgeFrame = 0;
    if (!series || typeof series.priceToCoordinate !== 'function') return;
    const rect = alertChartHost.getBoundingClientRect(), targets = alertBadgeTargets(rect.width), live = new Set();
    for (const t of targets) {
        if (t.y < 0 || t.y > rect.height) continue;
        live.add(t.key);
        let el = alertBadges.get(t.key);
        if (!el) { el = createAlertBadge(t); alertBadges.set(t.key, el); }
        el.style.transform = `translate(${Math.round(t.x)}px, ${Math.round(t.y - ALERT_BADGE_SIZE_PX / 2)}px)`;
    }
    for (const [key, el] of alertBadges) if (!live.has(key)) { el.remove(); alertBadges.delete(key); }
    if (targets.length) alertBadgeFrame = requestAnimationFrame(paintAlertBadges); /* follow zoom, scroll and price-scale changes */
}
const scheduleAlertBadges = () => { if (!alertBadgeFrame) alertBadgeFrame = requestAnimationFrame(paintAlertBadges); };

/* ---------- Bell toggle on a drawing: an alert exists -> delete it, none exists -> create the drawing's default one ----------
   The default is the first condition the drawing supports (lines: "Crossing", shapes: "Entering") with trigger "Only once";
   the full dialog stays available from the right-click menu and the drawing's Alerts tab. */
const drawingAlertIdsOf = (drawingId, symbol = sym) => pendingAlerts().filter(a => isDrawingAlert(a) && a.drawingId === drawingId && a.s === symbol).map(a => a.id);
function toggleDrawingAlertById(drawingId) {
    const ids = drawingAlertIdsOf(drawingId);
    if (!ids.length) return { ok: false, error: 'No alert on this drawing.' };
    const removed = removeAlerts(ids);
    if (!removed.ok) { showAlertToast(removed.error); return removed; }
    renderAlertLines(); renderAlertPanel();
    showAlertToast(ids.length > 1 ? 'Alerts deleted' : 'Alert deleted');
    return { ok: true, active: false };
}
/* -> { ok: true, active } with the drawing's alert state after the click, or { ok: false, error } (already shown as a toast) */
function toggleDrawingAlert(drawing) {
    if (!drawing || !isDrawingAlertable(drawing)) { const error = 'This drawing cannot trigger alerts.'; showAlertToast(error); return { ok: false, error }; }
    if (drawingAlertIdsOf(drawing.id).length) return toggleDrawingAlertById(drawing.id);
    if (PANE) { const error = 'Create drawing alerts from the main chart.'; showAlertToast(error); return { ok: false, error }; }
    const condition = drawingAlertConditions(drawing.type)[0]?.id;
    const stored = alertableDrawings(sym).find(d => d.id === drawing.id);
    if (!condition || !stored) { const error = 'This drawing cannot trigger alerts.'; showAlertToast(error); return { ok: false, error }; }
    const created = addDrawingAlert(sym, stored, condition, { trigger: 'once' });
    if (!created.ok) { showAlertToast(created.error); return created; }
    renderAlertLines(); renderAlertPanel();
    showAlertToast('Alert added');
    return { ok: true, active: true };
}
window.toggleDrawingAlert = toggleDrawingAlert;
window.hasDrawingAlert = drawing => !!drawing && drawingAlertIdsOf(drawing.id).length > 0;

/* Right-click on the chart -> a quick price alert at the clicked price ("crosses", once; the timeframe is the chart's).
   The context menu stays open while the symbol can still change (Space = next coin), so the menu passes the symbol it was
   opened on: a stale click is refused instead of creating an alert on another coin at this coin's price. */
export function quickPriceAlertAt(rawPrice, menuSymbol = sym) {
    if (menuSymbol !== sym) {
        const error = `The chart switched to ${sym} after the menu was opened, so no alert was added. Right-click again.`;
        showAlertToast(error);
        return { ok: false, error };
    }
    const level = parseAlertPrice(Number(rawPrice).toFixed(map[sym] ? map[sym].dec : 2));
    const result = addAlert(sym, level, { condition: 'crossing', trigger: 'once', interval: tf });
    if (!result.ok) { showAlertToast(result.error); return result; }
    showAlertToast(`Alert added at ${alertPriceText(sym, level)}`);
    return result;
}

/* Chart alert lines can be dragged to a new price. Hovering a line shows a single delete icon, centred on the line (TradingView style). */
const alertChartHost = $('chart');
let alertLineHover = null;
let alertLineHoverTools = null;
function ensureAlertLineHoverTools() {
    if (alertLineHoverTools) return alertLineHoverTools;
    const tools = document.createElement('div');
    tools.className = 'al-chart-line-hover-tools';
    tools.setAttribute('role', 'group');
    tools.setAttribute('aria-label', 'Active price alert');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'al-chart-line-delete';
    remove.title = 'Delete alert';
    remove.setAttribute('aria-label', 'Delete alert');
    remove.innerHTML = '<svg viewBox="0 0 16 16" width="13" height="13" focusable="false"><path d="M3.5 4.5h9M6 4.5V3h4v1.5m1.5 0-.5 8h-6l-.5-8M6.5 6.5v4m3-4v4" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    remove.addEventListener('click', event => {
        event.preventDefault(); event.stopPropagation();
        const id = alertLineHover && alertLineHover.id;
        if (!id || !alerts.some(a => a.id === id && !a.fired)) return;
        const removed = removeAlert(id);
        if (!removed.ok) { showAlertToast(removed.error); return; }
        alertLineHover = null;
        tools.classList.remove('visible');
        renderAlertLines(); renderAlertPanel();
        showAlertToast('Alert deleted');
    });
    tools.append(remove);
    alertChartHost.append(tools);
    alertLineHoverTools = tools;
    return tools;
}
function hideAlertLineHover() {
    alertLineHover = null;
    if (!alertLineDrag) alertChartHost.style.cursor = '';
    alertLineHoverTools?.classList.remove('visible');
}
function updateAlertLineHover(event) {
    if (alertLineDrag || event.target.closest?.('.al-chart-line-hover-tools')) return;
    const touch = event.pointerType === 'touch';
    if (touch && event.type === 'pointermove') return;
    const level = nearestAlertLine(event.clientY, touch ? 16 : ALERT_LINE_HIT_PX);
    if (!level) { hideAlertLineHover(); return; }
    const owner = alerts.find(a => a.id === level.id && !a.fired);
    if (!owner) { hideAlertLineHover(); return; }
    alertLineHover = level;
    alertChartHost.style.cursor = 'ns-resize';
    const tools = ensureAlertLineHoverTools();
    const rect = alertChartHost.getBoundingClientRect();
    const y = series.priceToCoordinate(level.price);
    if (y == null) { hideAlertLineHover(); return; }
    /* Centre of the plot area (not of the whole host, which includes the price scale); a fixed anchor keeps the icon from chasing the pointer. */
    const plotWidth = chart && chart.timeScale && chart.timeScale().width ? chart.timeScale().width() : rect.width;
    tools.style.left = `${Math.round(plotWidth / 2)}px`;
    tools.classList.toggle('touch', touch);
    tools.style.top = `${Math.round(touch ? Math.max(22, Math.min(rect.height - 22, y)) : y)}px`;
    tools.classList.add('visible');
}
function nearestAlertLine(clientY, radius = ALERT_LINE_HIT_PX) {
    if (!series || typeof series.priceToCoordinate !== 'function') return null;
    const rect = alertChartHost.getBoundingClientRect();
    const yPointer = clientY - rect.top;
    let nearest = null, distance = radius;
    for (const level of chartAlertLevels()) {
        const y = series.priceToCoordinate(level.price);
        if (y == null) continue;
        const d = Math.abs(y - yPointer);
        if (d < distance) { nearest = level; distance = d; }
    }
    return nearest;
}
alertChartHost.addEventListener('pointermove', updateAlertLineHover, true);
alertChartHost.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') hideAlertLineHover(); });
document.addEventListener('pointerdown', e => { if (!alertLineHoverTools?.contains(e.target)) hideAlertLineHover(); }, true);
alertChartHost.addEventListener('pointerdown', event => {
    if (event.target.closest('.al-chart-line-hover-tools')) return;
    const level = nearestAlertLine(event.clientY, event.pointerType === 'touch' ? 16 : ALERT_LINE_HIT_PX);
    if (!level || event.button !== 0 || alertLineDrag) return;
    event.preventDefault(); event.stopPropagation();
    alertLineDrag = { pointerId: event.pointerId, id: level.id, field: level.field, price: level.price, startY: event.clientY, moved: false };
    hideAlertLineHover();
    alertChartHost.style.cursor = 'ns-resize';
}, true);
const ALERT_DRAG_THRESHOLD_PX = 3;
function moveAlertLineDrag(event) {
    if (!alertLineDrag || event.pointerId !== alertLineDrag.pointerId) return;
    if (!alertLineDrag.moved && Math.abs(event.clientY - alertLineDrag.startY) < (event.pointerType === 'touch' ? 8 : ALERT_DRAG_THRESHOLD_PX)) return;
    const raw = series.coordinateToPrice(event.clientY - alertChartHost.getBoundingClientRect().top);
    if (!Number.isFinite(raw) || raw <= 0) return;
    alertLineDrag.moved = true;
    alertLineDrag.price = parseAlertPrice(raw.toFixed(map[sym] ? map[sym].dec : 2));
    renderAlertLines();
}
function endAlertLineDrag(event) {
    const drag = alertLineDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    alertLineDrag = null;
    alertChartHost.style.cursor = '';
    if (!drag.moved && event.type === 'pointerup' && event.pointerType === 'touch') { updateAlertLineHover(event); return; }
    if (drag.moved && event.type !== 'pointercancel') {
        const result = updateAlertPrice(drag.id, drag.price, drag.field); /* a rejected price leaves the alert where it was */
        if (!result.ok) showAlertToast(result.error);
    }
    renderAlertLines(); renderAlertPanel();
}
window.addEventListener('pointermove', moveAlertLineDrag);
window.addEventListener('pointerup', endAlertLineDrag);
window.addEventListener('pointercancel', endAlertLineDrag);
alertChartHost.addEventListener('contextmenu', event => {
    if (!nearestAlertLine(event.clientY)) return;
    event.preventDefault(); event.stopPropagation();
}, true);
