/* ---------- Symbol / timeframe switch ----------
   The toolbar only announces TIMEFRAME_CHANGED; the data layer resets what is tied to the old key and loads the new one. */
appEvents.on(APP_EVENTS.TIMEFRAME_CHANGED, () => {
    resetState();
    loadChart();
    syncWS();
    header();
});
/* Clear everything tied to the current symbol/timeframe (current data goes to the cache first) */
export function resetState() {
    window.RP && RP.beforeSwitch(); /* un-hide replayed candles so the cache keeps the full list */
    /* keep the candles in the in-memory cache (chart/cache.js) so switching back is instant */
    stash();
    /* invalidates every in-flight request of the old symbol / timeframe (see the `tok` guard in history.js) */
    tok++;
    loadTry = 0; /* new symbol / timeframe: start the retry back-off from the beginning */
    $('ld').textContent = 'Loading history…';
    ctl && ctl.abort();
    setBars([]);
    fut.setData([]);
    data = [];
    noMore = false;
    loadingOld = false;
    lastClose = null;
    closeAt = 0;
    pend = null;
    curKey = '';
    window.IND && IND.clear();
}
