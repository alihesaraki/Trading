/* ---------- Initial fit and fast Reset Chart viewport ---------- */
/* fit() is the legacy name used by callers that just want "show the latest bars"; it is the same as Reset Chart without the history top-up */
export function fit() { return applyResetViewport(); }
/* Fit now and once more next frame: the first pass can run before the pane has its final size.
   The generation check drops the second pass if the symbol/timeframe changed in between. */
export const fitSoon = () => {
    const generation = tok;
    fit();
    requestAnimationFrame(() => { if (generation === tok) fit(); });
};

const RESET_VISIBLE_BARS = 250;
const RESET_RIGHT_OFFSET = 16; // Leave 16 empty bar slots to the right after Reset Chart.
const RESET_SCALE_MARGIN = 0.15; // Keep 15% breathing room above and below price action.
/* Single in-flight history top-up; a second Reset click for the same chart reuses it instead of re-requesting */
let resetHistoryJob = null;

/* Synchronous part of Reset Chart: never touches the network. Returns false when there are no candles yet. */
function applyResetViewport() {
    const count = data.length;
    if (!count) return false;

    // Native autoscaling follows the currently visible logical range and respects the
    // active Normal/Logarithmic mode, including visible indicator series on this scale.
    // Margins are measured from the top of the RSI / DMI / volume panes, so candles never overlap them.
    if (window.IND) window.IND.setMainMargins(RESET_SCALE_MARGIN, RESET_SCALE_MARGIN);
    else chart.priceScale('right').applyOptions({ scaleMargins: { top: RESET_SCALE_MARGIN, bottom: RESET_SCALE_MARGIN } });
    chart.priceScale('right').applyOptions({ autoScale: true });
    const ts = chart.timeScale();
    // Indicators and whitespace can contribute other timestamps to the shared time axis.
    const first = Math.max(0, count - RESET_VISIBLE_BARS);
    const from = ts.timeToIndex(data[first].time) ?? first;
    const to = (ts.timeToIndex(data[count - 1].time) ?? count - 1) + RESET_RIGHT_OFFSET;
    resettingViewport = true; /* lets range-change listeners (older-history loader) ignore this programmatic move */
    try {
        chart.timeScale().setVisibleLogicalRange({ from, to });
    } finally {
        resettingViewport = false;
    }
    return true;
}

/* Reset Chart: show the last RESET_VISIBLE_BARS candles immediately; if fewer are loaded, fetch only the missing
   older candles and reapply. The token/key checks make a response for a previous symbol or timeframe harmless. */
export async function resetChartView() {
    const token = tok;
    const key = `${sym}|${tf}`;
    applyResetViewport(); // Never wait on network for the immediate viewport reset.

    if (data.length >= RESET_VISIBLE_BARS || noMore || !data.length) return;
    if (resetHistoryJob?.key === key && resetHistoryJob?.token === token) return; // Coalesce rapid clicks for the same chart generation.

    // Ask only for the deficit, ending immediately before the oldest loaded candle.
    const needed = RESET_VISIBLE_BARS - data.length;
    const oldestTime = data[0].time;
    const signal = ctl?.signal;
    const job = { key, token, promise: null };
    job.promise = (async () => {
        try {
            const rows = await getJ(
                EXCHANGE.klinesUrl({ symbol: sym, interval: tf, limit: needed, endTime: oldestTime * 1000 - 1 }),
                signal
            );
            // Do not let a late response mutate a newly selected symbol/timeframe.
            if (token !== tok || key !== `${sym}|${tf}` || !Array.isArray(rows)) return;
            const older = rows.map(candle).filter(b => Number.isFinite(b.time) && b.time < data[0].time);
            if (rows.length < needed) noMore = true;
            if (!older.length) {
                noMore = true;
                return;
            }
            data = older.concat(data);
            validatePriceScaleForData();
            setBars(data);
            window.IND && IND.full();
            // Reapply only after the missing bars are available; this still targets the newest bars.
            applyResetViewport();
        } catch (e) {
            if (e?.name !== 'AbortError') {
                // Keep the already-applied viewport; a later click can retry. Aborts are expected on symbol switch.
            }
        } finally {
            if (resetHistoryJob === job) resetHistoryJob = null;
        }
    })();
    resetHistoryJob = job;
    await job.promise;
}
