/* ---------- Watchlist panel: drag to resize, hide/show (Alt+W) ---------- */
export const side = $('side'), rs = $('rs');
/* sh = saved panel height (phone layout), sw = saved width (desktop; declared in state), drag = resize in progress */
let sh = store.get(KEYS.sh, 0), drag = false;
const watchToggle = $('btnWatch');
let watchHidden = store.get(KEYS.watchlistHidden, false);
function applyWatchlistVisibility() {
    document.body.classList.toggle('watchlist-hidden', watchHidden);
    if (watchToggle) {
        watchToggle.title = (watchHidden ? 'Show watchlist' : 'Hide watchlist') + ' (Alt+W)';
        watchToggle.setAttribute('aria-label', watchHidden ? 'Show watchlist' : 'Hide watchlist');
        watchToggle.setAttribute('aria-pressed', String(!watchHidden)); /* pressed = watchlist is shown */
    }
}
/* Hide/show with a CSS transition; the 200 ms timer re-fits the chart and list once the slide has finished */
function setWatchHidden(h) {
    if (watchHidden === h) return;
    watchHidden = h;
    store.set(KEYS.watchlistHidden, watchHidden);
    applyWatchlistVisibility();
    requestAnimationFrame(() => { if (typeof sched === 'function') sched(); });
    setTimeout(() => { if (typeof sched === 'function') sched(); dispatchEvent(new Event('resize')); }, 200); /* after the slide ends: refit chart + list */
}
/* On phones the same button flips between the watchlist and chart pages (bottom tabs stay in sync) */
if (watchToggle) watchToggle.addEventListener('click', () => {
    const nav = $('mnav');
    if (nav && getComputedStyle(nav).display !== 'none') {
        const inWatch = document.body.classList.contains('mview-watch');
        const tab = nav.querySelector('button[data-view="' + (inWatch ? 'chart' : 'watch') + '"]');
        if (tab) { tab.click(); return; }
    }
    setWatchHidden(!watchHidden);
});
/* Alt+W toggles the watchlist (same shortcut as TradingView) */
addEventListener('keydown', e => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyW' || e.key.toLowerCase() === 'w')) {
        e.preventDefault();
        setWatchHidden(!watchHidden);
    }
});
applyWatchlistVisibility();
export const narrow = () => innerWidth <= 820; /* narrow screens: panel sits below the chart, resize changes its height */
/* Panel width is clamped to 300 px .. 70 % of the window so neither the chart nor the list can be squeezed out */
function maxSideWidth() { return Math.max(300, Math.floor(innerWidth * .7)); }
/* Keeps the resize handle's ARIA slider values in step with the real width (keyboard / screen-reader support) */
function syncSideValue() {
    if (narrow()) return;
    const w = clamp(Math.round(side.getBoundingClientRect().width), 300, maxSideWidth());
    rs.setAttribute('aria-valuemin', '300'); rs.setAttribute('aria-valuemax', String(maxSideWidth()));
    rs.setAttribute('aria-valuenow', String(w)); rs.setAttribute('aria-valuetext', w + ' pixels');
}
rs.addEventListener('keydown', e => {
    if (narrow() || !['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    const current = side.getBoundingClientRect().width;
    sw = e.key === 'Home' ? 300 : e.key === 'End' ? maxSideWidth() : clamp(Math.round(current) + (e.key === 'ArrowLeft' ? 16 : -16), 300, maxSideWidth());
    applySide(); store.set(KEYS.sw2, sw); sched();
});
if (window.ResizeObserver) new ResizeObserver(syncSideValue).observe(side);
/* Apply saved size: width on desktop, height on narrow screens; no saved width means the CSS default applies */
function applySide() {
    side.style.width = narrow() || !sw ? '' : clamp(sw, 300, maxSideWidth()) + 'px'; /* no saved width: CSS default */
    side.style.height = narrow() && sh ? clamp(sh, 160, innerHeight - 200) + 'px' : '';
    syncSideValue();
}
rs.onpointerdown = e => { rs.setPointerCapture(e.pointerId); drag = true; document.body.classList.add('drag'); };
rs.onpointermove = e => {
    if (!drag)
        return;
    if (narrow())
        sh = innerHeight - e.clientY;
    else {
        sw = innerWidth - e.clientX;
        if (sw < 200) { drag = false; document.body.classList.remove('drag'); sw = store.get(KEYS.sw2, 0); setWatchHidden(true); applySide(); return; } /* dragged shut */
    }
    applySide();
};
rs.onpointerup = rs.onpointercancel = () => {
    if (!drag)
        return;
    drag = false;
    document.body.classList.remove('drag');
    store.set(KEYS.sw2, sw);
    store.set(KEYS.sh, sh);
    sched();
};
addEventListener('resize', () => { applySide(); sched(); });
applySide();
