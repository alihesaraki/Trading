/* ---------- Panel state ---------- */
export const ALERT_GROUP_KEY = KEYS.alertGroupBySymbol;
/* alertSearch, alertSort, alertTab, alertMenuOpen, alertSearchOpen, alertStatusFilter, alertGroupBySymbol live in core/state.js */
/* Ids ticked for bulk delete. Pruned in renderAlertPanel() so it never holds an alert that no longer exists. */
export const alertSelection = new Set();
let undoAlertTimer = 0;
export const ALERT_SORTS = [
    ['symbol-asc', '↑≡', 'Symbol (A to Z)'], ['symbol-desc', '↓≡', 'Symbol (Z to A)'],
    ['name-asc', '↑≡', 'Name (A to Z)'], ['name-desc', '↓≡', 'Name (Z to A)'],
    ['message-asc', '↑≡', 'Condition (A to Z)'], ['message-desc', '↓≡', 'Condition (Z to A)'],
    ['created-asc', '↑≡', 'Date created (oldest first)'], ['created-desc', '↓≡', 'Date created (newest first)'],
    ['triggered-asc', '↑≡', 'Time triggering (oldest first)'], ['triggered-desc', '↓≡', 'Time triggering (newest first)'],
];
export const ALERT_STATUS_FILTERS = [['all', 'All alerts'], ['active', 'Active'], ['paused', 'Paused']];
const alertSortText = a => alertSummaryText(a).toLowerCase();
const alertDisplayName = a => alertDisplayTitle(a, alertPriceText);

/* Sorts in place. `alertSort` is "<key>-<asc|desc>"; an unknown key falls back to creation time. */
export function sortAlertRows(rows) {
    const [key, dir] = alertSort.split('-'), sign = dir === 'asc' ? 1 : -1;
    return rows.sort((a, b) => {
        if (key === 'symbol') return sign * a.s.localeCompare(b.s);
        if (key === 'name') return sign * alertDisplayName(a).localeCompare(alertDisplayName(b));
        if (key === 'message') return sign * alertSortText(a).localeCompare(alertSortText(b));
        if (key === 'triggered') return sign * ((a.lastTriggered || 0) - (b.lastTriggered || 0));
        return sign * (a.created - b.created);
    });
}
const alertStatusText = a => (a.paused ? 'paused' : 'active');
/* Case-insensitive substring match over everything a row shows (symbol, title, condition text, message, status) */
export function alertMatchesSearch(a) {
    const q = alertSearch.trim().toLowerCase();
    return !q || [a.s, a.title || '', alertSummaryText(a), a.message || '', alertStatusText(a)].some(value => String(value).toLowerCase().includes(q));
}
export const alertMatchesStatus = a => alertStatusFilter === 'all' || alertStatusText(a) === alertStatusFilter;
export const logEntryMatchesSearch = e => { const q = alertSearch.trim().toLowerCase(); return !q || [e.s, e.text, e.title].some(value => String(value).toLowerCase().includes(q)); };

/* ---------- Export / import ---------- */
/* The object URL is revoked on the next tick: the click has already started the download by then */
export function downloadAlertsFile() {
    const blob = new Blob([exportAlertsJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = Object.assign(document.createElement('a'), { href: url, download: `tview-alerts-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
}
/* A detached <input type=file> is enough: nothing is uploaded, the file is parsed in the browser (importAlertsJson validates it) */
export function pickAlertsFile() {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/json,.json' });
    input.onchange = async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        const result = importAlertsJson(await file.text());
        showAlertToast(result.ok ? `Imported ${result.added} alert${result.added === 1 ? '' : 's'}${result.skipped ? `, skipped ${result.skipped}` : ''}` : result.error);
    };
    input.click();
}
export const reportAlertResult = result => {
    if (!result.ok) showAlertToast(result.error);
    else if (result.expired) showAlertToast(`${Number(result.expired)} alert(s) expired because their candle window ended.`);
};
/* Every destructive action takes JSON copies of the alerts first; Undo re-inserts them. Only one undo toast exists at a time
   and it disappears after 8 s, so Undo is a short grace period, not history. */
function showAlertUndo(snapshots, label = 'Alert deleted') {
    clearTimeout(undoAlertTimer);
    document.querySelector('.al-undo-toast')?.remove();
    const toast = alertEl('div', 'al-toast al-undo-toast');
    const body = alertEl('div', 'al-toast-body', label);
    const undo = alertTextButton('al-undo-action', 'Undo', () => {
        const result = restoreAlertSnapshots(snapshots);
        if (!result.ok) showAlertToast(result.error);
        toast.remove();
    });
    const close = alertTextButton('al-toast-x', '×', () => toast.remove());
    close.setAttribute('aria-label', 'Dismiss');
    toast.append(body, undo, close);
    alertToasts.append(toast);
    undoAlertTimer = setTimeout(() => toast.remove(), 8000);
}
export function deleteWatchlistWithUndo(id) {
    const members = pendingAlerts().filter(a => a.watchlistId === id).map(cloneJson);
    if (!members.length) return;
    const result = removeAlerts(members.map(a => a.id));
    if (!result.ok) return reportAlertResult(result);
    showAlertUndo(members, 'Watchlist alert deleted');
}
export function deleteAlertWithUndo(id) {
    const snapshot = alerts.find(a => a.id === id);
    if (!snapshot) return;
    const copy = JSON.parse(JSON.stringify(snapshot));
    const removed = removeAlert(id);
    if (!removed.ok) { showAlertToast(removed.error); return; }
    alertSelection.delete(id);
    showAlertUndo([copy]);
}
export function clearActiveAlertsWithUndo() {
    const snapshots = pendingAlerts().map(a => JSON.parse(JSON.stringify(a)));
    if (!snapshots.length) return;
    askConfirm(`Remove all ${snapshots.length} active alerts? You can undo this for a few seconds.`, () => {
        const result = removeAlerts(snapshots.map(a => a.id));
        if (!result.ok) return reportAlertResult(result);
        if (!result.removed) return;
        alertSelection.clear(); showAlertUndo(snapshots, `${snapshots.length} alerts removed`);
    }, { title: 'Remove all alerts', okLabel: 'Remove all' });
}
export function deleteSelectedAlerts() {
    const snapshots = [...alertSelection].map(id => alerts.find(a => a.id === id)).filter(Boolean).map(a => JSON.parse(JSON.stringify(a)));
    if (!snapshots.length) return;
    askConfirm(`Delete ${snapshots.length} selected alert${snapshots.length === 1 ? '' : 's'}? You can undo this for a few seconds.`, () => {
        const result = removeAlerts(snapshots.map(a => a.id));
        if (!result.ok) return reportAlertResult(result);
        if (!result.removed) return;
        alertSelection.clear();
        showAlertUndo(snapshots, `${snapshots.length} alerts deleted`);
        renderAlertPanel();
    }, { title: 'Delete alerts' });
}

