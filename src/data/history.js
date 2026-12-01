/* ---------- Load candles for the current symbol / timeframe ---------- */
/* Stale-response guard used across the whole data layer: `tok` is a generation counter. Every async step remembers `my = tok` and quits when
   `my !== tok`, so a reply for a coin/timeframe the user already left can never overwrite the chart that is on screen (resetState() bumps `tok`).
*/
const LOAD_RETRY_BASE = 3000, LOAD_RETRY_MAX = 60000;
function showLoadError(msg) {
    dropSkeleton(); /* show the real page so the message is visible */
    const ld = $('ld');
    ld.textContent = msg;
    ld.style.display = 'block';
}
/* Retry a failed chart load with exponential back-off (3s, 6s, 12s ... max 60s) and tell the user what is happening.
   A rate-limited request waits at least 30s so we do not make a Binance ban longer. */
function retryLoad(my, msg, slow) {
    const wait = Math.min(LOAD_RETRY_MAX, Math.max(slow ? 30000 : 0, LOAD_RETRY_BASE * 2 ** loadTry++));
    showLoadError(`${msg} in ${Math.round(wait / 1000)}s…`);
    setTimeout(() => {
        if (my === tok)
            loadChart(false, true);
    }, wait);
}
/* (Re)loads the candles of the current {sym, tf}. `first` = page start, `force` = retry: both skip the cache.
   Two paths: (1) cache hit -> draw instantly, then catchUp() downloads only what is missing; (2) cold load -> ONE klines request, sized so the
   active indicators have enough warm-up candles. Errors: a symbol Binance does not know is final; everything else retries with back-off.
*/
export async function loadChart(first, force) {
    const my = ++tok;
    ctl && ctl.abort();
    ctl = new AbortController();
    const sig = ctl.signal, key = sym + '|' + tf, c = !first && !force && cache.get(key);
    const s = map[sym];
    if (s)
        applyPrec(s.dec);
    if (c) { /* from cache: show instantly, then fetch only the missing candles */
        data = c.d;
        noMore = c.nm;
        loadingOld = false;
        curKey = key;
        $('ld').style.display = 'none';
        dropSkeleton();
        window.RP && RP.afterData(); /* replay carried over a symbol / timeframe switch */
        validatePriceScaleForData();
        setBars(data);
        syncFut();
        const l = data[data.length - 1];
        lastClose = l.close;
        lastUp = l.close >= l.open;
        closeAt = l.time * 1000 + (TFMS[tf] || 0);
        markRecoveryStart(); /* pending live data may jump over several cached candles */
        if (pend) {
            applyBar(pend);
            pend = null;
        }
        window.IND && IND.full();
        fitSoon();
        catchUp(true);
        ensureDrawingsCovered();
        prefetchOlder();
        return;
    }
    /* enough candles for the active indicators (e.g. EMA 250) in the very first request -> no second load / redraw */
    const lim = Math.max(LIM, Math.min(1500, window.IND ? IND.need() : 0));
    const url = EXCHANGE.klinesUrl({ symbol: sym, interval: tf, limit: lim });
    let k;
    try {
        k = await getJ(url, sig);
    }
    catch (e) {
        if (my !== tok) return;
        if (e && (e.exchangeCode === -1121 || e.exchangeCode === -1120)) {
            showLoadError(`${sym} / ${tf} is not available on Binance Futures (error ${e.exchangeCode}).`);
            return;
        }
        const d = describeError(e, 'candles');
        if (d && my === tok)
            retryLoad(my, d.text + '. Retrying', d.slow);
        return;
    }
    if (my !== tok)
        return;
    if (!Array.isArray(k) || !k.length) {
        /* Binance error object ({code, msg}): a bad symbol will never succeed, a rate limit needs a longer wait */
        const code = k && k.code;
        if (code === -1121 || code === -1120)
            showLoadError(`${sym} is not available on Binance Futures (error ${code}).`);
        else
            retryLoad(my, code === -1003 || code === -1015 ? 'Rate limited by Binance (error ' + code + '). Retrying' : 'Exchange returned an unexpected reply' + (code ? ' (error ' + code + ')' : '') + '. Retrying', code === -1003 || code === -1015);
        return;
    }
    loadTry = 0;
    $('ld').textContent = 'Loading history…';
    data = k.map(candle);
    /* fewer candles than requested means the exchange has nothing older for this coin */
    noMore = k.length < lim;
    loadingOld = false;
    curKey = key;
    $('ld').style.display = 'none';
    dropSkeleton();
    window.RP && RP.afterData();
    validatePriceScaleForData();
    setBars(data);
    syncFut();
    const l = k[k.length - 1];
    lastClose = +l[4];
    lastUp = +l[4] >= +l[1];
    /* closeAt = ms timestamp when the forming candle ends (kline close time + 1): the countdown, the instant rollover and the watchdog all key off it */
    closeAt = l[6] + 1;
    if (pend && pend.time >= data[data.length - 1].time) { /* candle that came over WebSocket while downloading */
        applyBar(pend);
        lastClose = pend.close;
        lastUp = pend.close >= pend.open;
        closeAt = pend.T + 1;
    }
    pend = null;
    window.IND && IND.full();
    fitSoon();
    ensureDrawingsCovered();
    prefetchOlder(); /* the first older batch is requested a moment later, so the first scroll to the left finds it ready */
}
