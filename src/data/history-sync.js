/* Keep the recovery cursor until a successful merge: a live candle may arrive while offline history is in flight. */
let recoveryCursor = null;
export function hasPendingRecovery() { return recoveryCursor?.token === tok; }
export function markRecoveryStart() {
    if (data.length && recoveryCursor?.token !== tok)
        recoveryCursor = { token: tok, time: data[data.length - 1].time };
}
/* Fills the gap left by a dropped socket, a hidden tab or a missed candle close: downloads klines from the recovery cursor and merges them by open time.
   Guards: one run per load token (cuBusy), at most one run per 4s unless forced, never during bar replay. A gap longer than ~900 candles is cheaper to
   solve with a full reload than with a merge.
*/
export async function catchUp(force) {
    if (cuBusy === tok || !data.length || (window.RP && RP.on())) return;
    const now = Date.now();
    if (!force && now - cuT < 4000) return;
    cuT = now;
    markRecoveryStart();
    const my = tok, start = recoveryCursor.time;
    if (now - start * 1000 > 900 * (TFMS[tf] || 6e4)) {
        resetState(); /* live updates are parked in pend during the fresh load */
        loadChart(false, true);
        return;
    }
    /* Snapshot of the candles we hold from the cursor on. When the reply arrives, a candle that differs from this snapshot was updated by the live stream
       in the meantime, and the (older) REST copy must not overwrite it.
    */
    const before = new Map();
    for (let i = data.length - 1; i >= 0 && data[i].time >= start; --i) before.set(data[i].time, data[i]);
    cuBusy = my;
    try {
        const k = await getJ(EXCHANGE.klinesUrl({ symbol: sym, interval: tf, startTime: start * 1000, limit: 1000 }), ctl && ctl.signal);
        if (my !== tok || !Array.isArray(k) || !k.length || (window.RP && RP.on())) return;
        const merged = new Map(data.map(b => [b.time, b]));
        for (const row of k) {
            const b = candle(row), live = merged.get(b.time);
            /* Bars are replaced, not mutated, on each live update. Keep any version received since this request began. */
            if (!live || live === before.get(b.time)) merged.set(b.time, b);
        }
        data = [...merged.values()].sort((a, b) => a.time - b.time);
        const tail = data[data.length - 1], row = k[k.length - 1];
        lastClose = tail.close;
        lastUp = tail.close >= tail.open;
        if (tail.time * 1000 === row[0]) closeAt = row[6] + 1;
        validatePriceScaleForData();
        setBars(data);
        syncFut();
        window.IND && IND.full();
        recoveryCursor = null;
    }
    catch (err) { log.warn('history-sync', err); }
    finally { if (cuBusy === my) cuBusy = false; }
}
