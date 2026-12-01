/* ---------- Watchdog: dead socket, missed candle close, tab/network coming back ----------
   1 Hz heartbeat. checkDay() rolls the UTC day. Two failures are detected here: (1) a socket that is "open" but silent for 12s (Binance streams
   constantly, so silence means dead) -> wsReset(); (2) the candle should already have closed (exchange clock = local clock + skew) but no new one
   arrived -> catchUp() fetches it. */
setInterval(() => {
    checkDay();
    if (document.hidden)
        return;
    const t = Date.now();
    if (wsSock && wsSock.readyState === 1 && t - wsLastMsg > 12000)
        wsReset(); /* silently dead socket -> reconnect right away */
    if ((hasPendingRecovery() && !wsIdle && wsSock?.readyState === 1) || (skewOk && closeAt && t + skew > closeAt + 1500))
        catchUp(); /* candle closed but the next one never arrived -> fetch it */
}, 1000);
/* Background-tab policy (saves data and CPU): watchlist row streams stop at once, every stream stops after 30s hidden (wsIdle).
   On return: reconnect if the socket went stale meanwhile, refresh the coin list and catch up the candles that were missed.
*/
document.addEventListener('visibilitychange', () => {
    clearTimeout(wsIdleT);
    if (document.hidden) {
        syncWS(); /* drops the row streams right away */
        wsIdleT = setTimeout(() => { markRecoveryStart(); wsIdle = true; syncWS(); }, 30000); /* ...and every stream after 30s in the background */
        return;
    }
    const wasIdle = wsIdle;
    wsIdle = false;
    if (!wasIdle && wsSock && wsSock.readyState === 1 && Date.now() - wsLastMsg > 5000)
        wsReset();
    refresh();
    syncWS();
    catchUp(true);
});
/* the network came back: reload the list and fill the candle gap */
addEventListener('online', () => { refresh(false, true); catchUp(true); });
/* Full 24h list: every 60s only while the socket is down; with live streams running the visible rows already update
   themselves, so a refresh every 10 minutes (volume ranking, new listings) is enough. */
setInterval(() => {
    if (document.hidden)
        return;
    const live = wsSock && wsSock.readyState === 1 && Date.now() - wsLastMsg < 12000;
    if (Date.now() - tickerLastRef >= (live ? 600000 : 60000))
        refresh(false, true);
}, 15000);
