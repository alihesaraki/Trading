/* ---------- Drag: move the panel by its header; the position is remembered and kept inside the viewport ---------- */
const ALERT_POS_KEY = KEYS.alertPanelPos, ALERT_PANEL_MARGIN = 8, ALERT_PANEL_MIN_VISIBLE_PX = 48;
function placeAlertPanel(left, top) {
    const r = alertPanel.getBoundingClientRect();
    const x = Math.min(Math.max(left, ALERT_PANEL_MARGIN), Math.max(ALERT_PANEL_MARGIN, innerWidth - r.width - ALERT_PANEL_MARGIN));
    const y = Math.min(Math.max(top, ALERT_PANEL_MARGIN), Math.max(ALERT_PANEL_MARGIN, innerHeight - ALERT_PANEL_MIN_VISIBLE_PX));
    alertPanel.classList.add('al-moved'); /* switches off the default (button-anchored / mobile sheet) placement */
    alertPanel.style.left = x + 'px'; alertPanel.style.top = y + 'px';
    return { left: x, top: y };
}
function restoreAlertPanelPosition() {
    const pos = store.get(ALERT_POS_KEY, null);
    if (pos && Number.isFinite(pos.left) && Number.isFinite(pos.top)) placeAlertPanel(pos.left, pos.top);
}
alertPanel.addEventListener('pointerdown', e => {
    const head = e.target.closest('.al-tabs');
    /* The narrow grip area at the top of the tabs is the drag handle; tab buttons remain clickable. */
    if (!head || e.target.closest('button') || e.button > 0 || e.isPrimary === false) return;
    e.preventDefault();
    const r = alertPanel.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    let last = null;
    const move = ev => { last = placeAlertPanel(ev.clientX - dx, ev.clientY - dy); };
    const stop = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop);
        alertPanel.classList.remove('al-dragging');
        if (last) store.set(ALERT_POS_KEY, last);
    };
    alertPanel.classList.add('al-dragging');
    addEventListener('pointermove', move); addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
});
addEventListener('resize', () => { if (!alertPanel.hidden && alertPanel.classList.contains('al-moved')) { const r = alertPanel.getBoundingClientRect(); placeAlertPanel(r.left, r.top); } });

function openAlertPanel() {
    alertPanel.hidden = false;
    btnAlert.setAttribute('aria-expanded', 'true');
    renderAlertPanel();
    /* Measure only after showing/rendering; hidden panels report a zero-sized rect. */
    restoreAlertPanelPosition();
}
export function closeAlertPanel() {
    alertPanel.hidden = true;
    btnAlert.setAttribute('aria-expanded', 'false');
}
btnAlert.onclick = () => (alertPanel.hidden ? openAlertPanel() : closeAlertPanel());
window.openAlertManager = openAlertPanel;
window.getDrawingAlertSummaries = (drawingId, symbol = sym) => pendingAlerts().filter(a => isDrawingAlert(a) && a.drawingId === drawingId && a.s === symbol).map(a => ({ id: a.id, symbol: a.s, summary: alertSummaryText(a), status: a.paused ? 'Paused' : 'Active' }));
window.getIndicatorAlertSummaries = (indicator, settings) => pendingAlerts().filter(a => isIndicatorAlert(a) && a.indicator === indicator && JSON.stringify(a.settings || {}) === JSON.stringify(settings || {})).map(a => ({ id: a.id, symbol: a.s, summary: alertSummaryText(a), status: a.paused ? 'Paused' : 'Active', interval: a.interval }));
/* On macOS, Option+A types "å", so e.key is not "a": the physical key (e.code) is matched too. e.key stays accepted so layouts
   where Alt+A already worked (e.g. AZERTY) keep working. */
const isOpenAlertDialogShortcut = e => e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyA' || e.key.toLowerCase() === 'a');
addEventListener('keydown', e => { if (isOpenAlertDialogShortcut(e) && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) { e.preventDefault(); openAlertDialog(); } });
addEventListener('keydown', e => { if (e.key === 'Escape' && !alertPanel.hidden) { closeAlertPanel(); btnAlert.focus(); } });
document.addEventListener('pointerdown', e => {
    if (alertPanel.hidden || !e.isTrusted) return; /* a script-made click (the export download link) is not the person clicking outside */
    /* A control can re-render the panel during its click handler, detaching the original target
       before this document listener runs. composedPath() still identifies that click as internal. */
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const insideDialog = path.some(node => node && node.id === ALERT_DIALOG_ID);
    if (path.includes(alertPanel) || alertPanel.contains(e.target) || btnAlert.contains(e.target) || insideDialog) return;
    closeAlertPanel();
}, true);
/* many changes in one tick (a burst of triggers, a bulk action) redraw once, on the next frame */
let alertUiRefreshFrame = 0;
alertListeners.push(() => {
    if (alertUiRefreshFrame) return;
    alertUiRefreshFrame = requestAnimationFrame(() => { alertUiRefreshFrame = 0; renderAlertLines(); renderAlertPanel(); window.dispatchEvent(new Event('alerts-ui-updated')); });
});
addEventListener('tzchange', renderAlertPanel);
renderAlertPanel();
