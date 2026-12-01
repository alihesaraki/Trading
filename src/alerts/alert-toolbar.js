/* ---------- Toolbar ---------- */
/* At most one dropdown (filter / sort / more) is open: alertMenuOpen holds its name, '' means none. Opening one redraws the panel. */
function toggleAlertMenu(name) { alertMenuOpen = alertMenuOpen === name ? '' : name; renderAlertPanel(); }
function alertMenuAnchor(name, label, icon) {
    const wrap = alertEl('div', 'al-menu-anchor');
    wrap.append(alertToolButton(label, icon, () => toggleAlertMenu(name), alertMenuOpen === name));
    return wrap;
}
function buildSortMenu() {
    const menu = alertEl('div', 'al-sort-menu'); menu.setAttribute('role', 'menu');
    for (const [value, glyph, label] of ALERT_SORTS) {
        const b = alertEl('button', 'al-sort-option' + (alertSort === value ? ' chosen' : ''));
        b.type = 'button'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(alertSort === value));
        b.append(alertEl('span', 'al-sort-glyph', glyph), alertEl('span', '', label));
        b.onclick = () => { alertSort = value; alertMenuOpen = ''; renderAlertPanel(); };
        menu.append(b);
    }
    return menu;
}
function buildFilterMenu() {
    const menu = alertEl('div', 'al-more-menu al-filter-menu'); menu.setAttribute('role', 'menu');
    for (const [value, label] of ALERT_STATUS_FILTERS) {
        const b = alertEl('button', 'al-menu-check' + (alertStatusFilter === value ? ' chosen' : ''), label);
        b.type = 'button'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', String(alertStatusFilter === value));
        b.onclick = () => { alertStatusFilter = value; alertMenuOpen = ''; renderAlertPanel(); };
        menu.append(b);
    }
    const group = alertEl('button', 'al-menu-check al-menu-separated' + (alertGroupBySymbol ? ' chosen' : ''), 'Group by symbol');
    group.type = 'button'; group.setAttribute('role', 'menuitemcheckbox'); group.setAttribute('aria-checked', String(alertGroupBySymbol));
    group.onclick = () => { alertGroupBySymbol = !alertGroupBySymbol; store.set(ALERT_GROUP_KEY, alertGroupBySymbol); alertMenuOpen = ''; renderAlertPanel(); };
    menu.append(group);
    return menu;
}
/* Bulk actions; items are disabled (not hidden) when they would do nothing. The Inbox tab has no bulk actions. */
function buildMoreMenu(pending) {
    const menu = alertEl('div', 'al-more-menu');
    const item = (label, enabled, action, separated = false) => {
        const b = alertTextButton(separated ? 'al-menu-separated' : '', label, () => { alertMenuOpen = ''; action(); renderAlertPanel(); });
        b.disabled = !enabled;
        menu.append(b);
    };
    if (alertTab === 'log') return menu;
    item('Stop all alerts', activeAlerts().length > 0, () => reportAlertResult(pauseAllAlerts()));
    item('Restart all alerts', pausedAlerts().length > 0, () => reportAlertResult(resumeAllAlerts()));
    item('Export alerts', pending.length > 0, downloadAlertsFile, true);
    item('Import alerts', true, pickAlertsFile);
    item('Remove all alerts', pending.length > 0, clearActiveAlertsWithUndo, true);
    return menu;
}
/* The whole panel is rebuilt on each keystroke, so focus and caret are restored on the new input afterwards */
function buildSearch() {
    const wrap = alertEl('div', 'al-search-wrap' + (alertSearchOpen ? ' expanded' : ''));
    const input = alertEl('input', 'al-search');
    input.type = 'search'; input.placeholder = 'Search'; input.value = alertSearch; input.setAttribute('aria-label', 'Search alerts');
    input.oninput = () => { alertSearch = input.value; const pos = input.selectionStart; renderAlertPanel(); const next = alertPanel.querySelector('.al-search'); next?.focus(); next?.setSelectionRange(pos, pos); };
    input.onkeydown = e => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        if (alertSearch) alertSearch = ''; else alertSearchOpen = false;
        renderAlertPanel();
    };
    const button = alertToolButton('Search', 'search', () => { alertSearchOpen = !alertSearchOpen; renderAlertPanel(); if (alertSearchOpen) alertPanel.querySelector('.al-search')?.focus(); }, alertSearchOpen);
    wrap.append(button, input);
    return wrap;
}
/* Contents depend on the active tab: Alerts = create / search / bulk delete / filter / sort / more; Inbox = mark read / clear / search */
export function buildToolbar(pending) {
    const toolbar = alertEl('div', 'al-toolbar');
    if (alertTab === 'alerts') toolbar.append(alertTextButton('al-create-quick', '＋ Create alert', () => openAlertDialog()));
    else {
        if (inboxCount()) toolbar.append(alertTextButton('al-mark-read', 'Mark all read', () => {markAlertInboxRead(); renderAlertPanel();}));
        const clear = alertTextButton('al-clear-log', 'Clear logs', () => { if (alertLogEntries().length) askConfirm('Clear all alert logs?', () => { reportAlertResult(clearAlertLog()); renderAlertPanel(); }, { title: 'Clear logs', okLabel: 'Clear' }); });
        clear.disabled = alertLogEntries().length === 0;
        toolbar.append(clear);
    }
    toolbar.append(alertEl('span', 'al-toolbar-spacer'), buildSearch());
    if (alertTab === 'alerts') {
        if (alertSelection.size) {
            toolbar.append(alertEl('span', 'al-selection-count', `${alertSelection.size} selected`), alertTextButton('al-bulk-delete', 'Delete selected', deleteSelectedAlerts), alertTextButton('al-clear-selection', 'Clear', () => { alertSelection.clear(); renderAlertPanel(); }));
        }
        const filterWrap = alertMenuAnchor('filter', 'Filter and group', 'filter'), sortWrap = alertMenuAnchor('sort', 'Sort alerts', 'sort');
        if (alertMenuOpen === 'filter') filterWrap.append(buildFilterMenu());
        if (alertMenuOpen === 'sort') sortWrap.append(buildSortMenu());
        toolbar.append(filterWrap, sortWrap);
    }
    if (alertTab === 'alerts') {
        const moreWrap = alertMenuAnchor('more', 'More actions', 'more');
        if (alertMenuOpen === 'more') moreWrap.append(buildMoreMenu(pending));
        toolbar.append(moreWrap);
    }
    return toolbar;
}
export function buildTabs() {
    const tabs = alertEl('div', 'al-tabs');
    for (const [id, label] of [['alerts', 'Alerts'], ['log', inboxCount() ? `Inbox (${inboxCount()})` : 'Inbox']]) {
        const b = alertEl('button', 'al-tab' + (alertTab === id ? ' selected' : ''), label);
        b.type = 'button'; b.setAttribute('aria-pressed', String(alertTab === id));
        b.onclick = () => { if (id === alertTab) return; alertTab = id; alertMenuOpen = ''; renderAlertPanel(); };
        tabs.append(b);
    }
    tabs.append(alertToolButton('Close alerts', 'close', () => { closeAlertPanel(); btnAlert.focus(); }));
    return tabs;
}

