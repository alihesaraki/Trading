/* ---------- Ticker data ---------- */
/* Merge REST 24h ticker data into the symbol table (USDT perpetuals only) */
const HIDDEN_COINS = new Set(['USDCUSDT', 'BTCDOMUSDT']); /* not shown in the watchlist */
/* Counters for the last ticker list: total contracts returned by Binance vs. what the watchlist shows.
   Run coinStats() in the browser console to see them. */
/* Non-ASCII coin names are legitimate, so only control/space and markup-significant characters are rejected: symbols end up in HTML templates. */
const UNSAFE_SYMBOL_CHARS = /[\x00-\x20<>"'`&]/;
let coinStatsInfo = { total: 0, shown: 0, dated: 0, notUsdt: 0, hidden: 0 };
window.coinStats = () => ({ ...coinStatsInfo, inWatchlist: all.length });
let previousListing = null, currentListing = null;
export const missingMarketSymbol = symbol => !!previousListing && !previousListing.has(symbol) && !currentListing.has(symbol);
/* Merges a ticker array into `all` / `map`. Kept: USDT perpetuals only (no dated futures, no USDC-margined, no hidden or markup-unsafe names).
   A live trade price younger than 5s (s.t) wins over this REST snapshot. `preview` = prices-only quick list: no delisting pass, no statistics.
*/
function ingest(arr, preview = false) {
    const st = { total: arr.length, shown: 0, dated: 0, notUsdt: 0, hidden: 0 };
    for (const t of arr) {
        if (!t || typeof t.symbol !== 'string' || typeof t.lastPrice !== 'string' || !isFinite(+t.lastPrice))
            continue; /* malformed item: skip it, keep the rest */
        const n = t.symbol;
        if (n.includes('_')) { /* dated delivery futures (BTCUSDT_261225) are not perpetuals */
            st.dated++;
            continue;
        }
        if (!n.endsWith('USDT')) { /* USDC-margined perpetuals duplicate the USDT coins */
            st.notUsdt++;
            continue;
        }
        if (HIDDEN_COINS.has(n) || UNSAFE_SYMBOL_CHARS.test(n)) {
            st.hidden++;
            continue;
        }
        st.shown++;
        let s = map[n];
        const p = t.lastPrice;
        if (!s) {
            s = map[n] = { s: n, b: n.slice(0, -4), p, c: 0, o: dailyOpens[n] || 0, qv: 0, d: '', dec: (p.split('.')[1] || '').length };
            all.push(s);
        }
        if (!(s.t && Date.now() - s.t < 5000)) { /* a live trade price from the last seconds is newer than this REST snapshot */
            s.d = +p > +s.p ? 'up' : +p < +s.p ? 'dn' : s.d;
            s.p = p;
        }
        s.dec = (p.split('.')[1] || '').length;
        s.qv = +t.quoteVolume || s.qv || 0;
        s.c = calc(s);
    }
    /* contracts Binance no longer lists (delisted) leave the watchlist; the list is edited in place */
    if (preview) return;
    if (arr.length > 100 && arr.length >= all.length / 2) { /* a truncated reply must not wipe the list */
        const live = new Set(arr.map(t => t && t.symbol)), keep = all.filter(s => live.has(s.s));
        previousListing = currentListing; currentListing = live;
        if (keep.length !== all.length) {
            all.length = 0;
            all.push(...keep);
            for (const k in map)
                if (!live.has(k))
                    delete map[k];
        }
    }
    if (st.shown !== coinStatsInfo.shown)
        console.info('[coins] Binance returned', st.total, 'contracts; watchlist shows', st.shown, '(dated', st.dated, '| non-USDT', st.notUsdt, '| hidden', st.hidden + ')');
    coinStatsInfo = st;
}
// Restore only the directory, never yesterday's price. Live prices or the full REST snapshot fill the rows.
function startDirectory() {
    const saved = store.get(KEYS.tickerPreview, null);
    if (saved && Date.now() - saved.time < 86400000 && Array.isArray(saved.rows)) {
        for (const row of saved.rows) {
            if (!Array.isArray(row)) continue;
            const [n, dec, qv] = row;
            if (typeof n !== 'string' || !n.endsWith('USDT') || n.includes('_') || UNSAFE_SYMBOL_CHARS.test(n) || HIDDEN_COINS.has(n) || map[n]) continue;
            all.push(map[n] = { s:n, b:n.slice(0,-4), dec:Number.isInteger(dec) && dec >= 0 && dec <= 20 ? dec : 2, qv:+qv || 0, p:null, c:0, o:dailyOpens[n] || 0, d:'' });
        }
        if (all.length) { appEvents.emit(APP_EVENTS.WATCHLIST_REFRESH); dropSkeleton(); loadOpens(); } /* the daily opens need only the symbol list: don't wait for the 24h download */
    }
    // A small bulk quote response can unlock all prices even if the much larger 24h response stalls. It is requested at once (never delayed
    // behind the big list): it is a sixth of the size, so on a slow link it is what makes the first prices appear.
    (async () => {
        if (coinStatsInfo.shown) return;
        try {
            const prices = await http.getJSON(EXCHANGE.tickerPricesUrl(), { timeout: 6500, retries: 0 });
            if (coinStatsInfo.shown || !Array.isArray(prices)) return;
            ingest(prices.filter(Boolean).map(t => ({ symbol:t.symbol, lastPrice:t.price })), true);
            if (all.length) { appEvents.emit(APP_EVENTS.WATCHLIST_REFRESH); dropSkeleton(); loadOpens(); }
        } catch (_) { /* full snapshot has its own retry policy */ }
    })();
}
let marketCapsStarted = false;
/* Full 24h refresh (main page only; panes reuse its table). Throttled to once per 45s unless forced. After ingest: save the directory for the next
   start, fill market caps (once), redraw, fall back to BTCUSDT if the saved symbol no longer exists, then start loading any missing daily opens.
*/
export async function refresh(first, force) {
    if (PANE)
        return void appEvents.emit(APP_EVENTS.PANE_REFRESH); /* panes take the coin table from the main page: no second 24h download */
    /* the full 24h list is ~0.5k symbols; skip it if one was fetched moments ago (tab switches, reconnects) */
    if (!first && !force && Date.now() - tickerLastRef < 45000)
        return;
    tickerLastRef = Date.now();
    checkDay();
    try {
        const arr = await getJ(EXCHANGE.ticker24hUrl());
        if (!Array.isArray(arr))
            throw new HttpError('unexpected 24h ticker reply', 0, 0, 'parse');
        ingest(arr);
        if (coinStatsInfo.shown) {
            dropSkeleton();
            store.set(KEYS.tickerPreview, { time:Date.now(), rows:all.map(s => [s.s, s.dec, s.qv]) });
        }
        mcapApply();
        if (!marketCapsStarted && all.length) { marketCapsStarted = true; loadMarketCaps(); }
        appState.notify('tickers');
        appEvents.emit(APP_EVENTS.WATCHLIST_REFRESH);
        if (first && !map[sym] && map.BTCUSDT) {
            resetState();
            setSym('BTCUSDT');
            loadChart();
            syncWS();
        }
        if (map[sym]) applyPrec(map[sym].dec);
        header();
        appEvents.emit(APP_EVENTS.WATCHLIST_REPAINT);
        if (all.some(s => !s.o && s.nk !== dailyDayMs))
            loadOpens();
    } /* fetch any missing daily dailyOpens */
    catch (e) {
        const d = describeError(e, 'the coin list');
        if (!all.length && d)
            $('msg').textContent = d.text;
    }
}

/* At startup, load the ticker list */
appEvents.on(APP_EVENTS.APP_START, () => { refresh(true); if (!PANE) startDirectory(); loadChart(true); connect(); });
