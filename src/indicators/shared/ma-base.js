/* Shared factory for the moving-average family (SMA / EMA / SMMA). Each type has its own module file.
   Same inputs / plots as TradingView's "Simple / Exponential / Smoothed moving average" (Pine v6):
   - SMA and EMA: Length, Source, Offset (shifts the MA line only), and a Smoothing group: Type (None, SMA, SMA + Bollinger Bands, EMA,
     SMMA (RMA), WMA, VWMA), Length, BB StdDev. The smoothing line and the bands are NOT shifted by the offset.
   - SMMA (`plain`): only Length and Source, as in TradingView.
   Series: 0 = MA, 1 = smoothing line, 2 = upper band, 3 = lower band (the last two only with "SMA + Bollinger Bands").
   Alerts (this family's own): price crosses the MA, the MA turns up / down, price moves X % away from the MA, and, when smoothing is on,
   the MA crossing its smoothing line, and price crossing the Bollinger Bands. */
export function makeMAModule(name, def, algo, opts = {}) {
    const { LEN, SRCF, COL, WID, OFFF, LSTY, LSTY_N, colorAlpha, opac, line, fv } = INDKIT;
    const plain = !!opts.plain;
    const SM = ['None', 'SMA', 'SMA + Bollinger Bands', 'EMA', 'SMMA (RMA)', 'WMA', 'VWMA'];
    const hasSm = p => !plain && !!p.smType && p.smType !== 'None', isBB = p => !plain && p.smType === 'SMA + Bollinger Bands';
    const SM_SHORT = t => t.replace(' (RMA)', '').replace('SMA + Bollinger Bands', 'SMA+BB');
    /* time of data index i; indices past the last candle are extrapolated on the chart's timeframe grid */
    const timeAt = (d, i) => {
        const n = d.length;
        if (i < 0 || !n) return null;
        if (i < n) return d[i].time;
        const k = i - n + 1, last = d[n - 1].time;
        if (tf === '1M') { const x = new Date(last * 1000); return Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + k, 1) / 1000; }
        return last + k * (TFMS[tf] / 1000);
    };
    /* Offset: shift the plotted points by N candles (positive = into the future, negative = back) */
    const shift = (d, pts, off) => {
        if (!off || !pts.length) return pts;
        const out = [];
        let j = 0;
        for (const pt of pts) {
            while (j < d.length - 1 && d[j].time < pt.time) j++;
            const t = timeAt(d, j + off);
            if (t != null) out.push({ time: t, value: pt.value });
        }
        return out;
    };
    /* smoothing MA (+ Bollinger bands) of the UNSHIFTED line -> { mid, up, lo } point arrays */
    /* Keep smoothing on the original timestamps: the user-facing offset moves only the primary MA, not its derived plots. */
    const smooth = (d, pts, p) => {
        const none = { mid: [], up: [], lo: [] };
        if (!hasSm(p) || !pts.length) return none;
        const vol = p.smType === 'VWMA' ? new Map(d.map(b => [b.time, Number(b.v) || 0])) : null;
        const { ma, sd } = RSI_CORE.smooth(p.smType, pts.map(x => x.value), vol ? pts.map(x => vol.get(x.time) || 0) : null, p.smLen, p.bbMult);
        const out = { mid: [], up: [], lo: [] };
        for (let i = 0; i < pts.length; i++) {
            if (!Number.isFinite(ma[i])) continue;
            out.mid.push({ time: pts[i].time, value: ma[i] });
            if (isBB(p) && Number.isFinite(sd[i])) { out.up.push({ time: pts[i].time, value: ma[i] + sd[i] }); out.lo.push({ time: pts[i].time, value: ma[i] - sd[i] }); }
        }
        return out;
    };
    /* the translucent area between the two bands (a series primitive, drawn under the lines) */
    /* A primitive keeps the fill behind the MA lines without adding another price series to the legend or scale. */
    function makeBandFill(ind) {
        let request = null;
        const view = {
            zOrder: () => 'bottom',
            renderer: () => ({
                draw: target => target.useMediaCoordinateSpace(({ context: c }) => {
                    const fx = ind.fx, p = ind.p, s = ind.s && ind.s[0], ts = chart.timeScale();
                    if (!ind.v || !s || !fx || !isBB(p) || p.showBBFill === false || !fx.up.length) return;
                    const lm = new Map(fx.lo.map(q => [q.time, q.value])), pts = [];
                    for (const q of fx.up) {
                        const lv = lm.get(q.time), x = ts.timeToCoordinate(q.time), y1 = s.priceToCoordinate(q.value), y2 = lv == null ? null : s.priceToCoordinate(lv);
                        if (x != null && y1 != null && y2 != null) pts.push({ x, y1, y2 });
                    }
                    if (pts.length < 2) return;
                    c.save();
                    c.beginPath();
                    pts.forEach((q, i) => (i ? c.lineTo(q.x, q.y1) : c.moveTo(q.x, q.y1)));
                    for (let i = pts.length - 1; i >= 0; i--) c.lineTo(pts[i].x, pts[i].y2);
                    c.closePath();
                    c.fillStyle = INDKIT.rgba(p.bbFill || '#4CAF50', (opac(p, 'bbFill')) * .1); c.fill();
                    c.restore();
                })
            })
        };
        return { attached: a => { request = a.requestUpdate; }, detached: () => { request = null; }, updateAllViews: () => {}, paneViews: () => [view], requestUpdate: () => { if (request) request(); } };
    }
    const distance = (c, bar, k, n) => { const m = c.back(0, n); return Number.isFinite(m) && m !== 0 ? (Number(bar.close) - m) / m * 100 : NaN; };
    const PCT = { k: 'pct', l: 'Distance (%)', min: 0.01, max: 100, step: 0.01, def: 2 };
    /* Alert conditions are defined against the unshifted MA calculation; alertPrep below removes display-only offset first. */
    const alerts = [
        { id: 'priceCrossAbove', label: 'Price crosses above the moving average', test: c => c.crossPrice(0, 'up') },
        { id: 'priceCrossBelow', label: 'Price crosses below the moving average', test: c => c.crossPrice(0, 'down') },
        { id: 'maTurnUp', label: 'Moving average turns up', test: c => c.now(0) > c.back(0, 1) && c.back(0, 1) <= c.back(0, 2) },
        { id: 'maTurnDown', label: 'Moving average turns down', test: c => c.now(0) < c.back(0, 1) && c.back(0, 1) >= c.back(0, 2) },
        { id: 'priceAboveByPct', label: 'Price moves a set % above the moving average', params: [PCT], test: (c, a) => distance(c, c.bar, 0, 0) >= a.pct && distance(c, c.prev, 0, 1) < a.pct },
        { id: 'priceBelowByPct', label: 'Price moves a set % below the moving average', params: [PCT], test: (c, a) => -distance(c, c.bar, 0, 0) >= a.pct && -distance(c, c.prev, 0, 1) < a.pct }
    ];
    if (!plain) {
        alerts.push(
            { id: 'maCrossAboveSmoothing', label: 'Moving average crosses above its smoothing line', available: hasSm, test: c => c.crossSeries(0, 1, 'up') },
            { id: 'maCrossBelowSmoothing', label: 'Moving average crosses below its smoothing line', available: hasSm, test: c => c.crossSeries(0, 1, 'down') },
            { id: 'priceCrossAboveUpperBand', label: 'Price crosses above the upper Bollinger Band', available: isBB, test: c => c.crossPrice(2, 'up') },
            { id: 'priceCrossBelowLowerBand', label: 'Price crosses below the lower Bollinger Band', available: isBB, test: c => c.crossPrice(3, 'down') }
        );
    }
    const smoothFields = plain ? [] : [
        { k: 'smType', l: 'Smoothing type', t: 's', o: SM, tab: 'inputs' }, { k: 'smLen', l: 'Smoothing length', t: 'n', min: 1, max: 500, step: 1, tab: 'inputs' },
        { k: 'bbMult', l: 'BB StdDev', t: 'n', min: 0.001, max: 50, step: 0.5, tab: 'inputs' }
    ];
    const styleFields = plain ? [COL, WID, { k: 'lineStyle', l: 'Line style', t: 's', o: LSTY }]
        : [COL, WID, { k: 'lineStyle', l: 'Line style', t: 's', o: LSTY }, { k: 'smColor', l: 'Smoothing line color', t: 'c' }, { k: 'bbColor', l: 'Bollinger Bands color', t: 'c' },
            { k: 'bbFill', l: 'Bollinger Bands background', t: 'c' }, { k: 'showBBFill', l: 'Show Bollinger Bands background', t: 'b' }];
    return {
        name,
        alerts,
        /* visual-only settings must not change what an alert sees: the offset moves the plotted line, not the indicator */
        alertPrep: p => ({ ...p, off: 0 }),
        fields: plain ? [LEN, SRCF, ...styleFields] : [LEN, SRCF, OFFF, ...smoothFields, ...styleFields],
        defaults: Object.assign(plain ? { lineStyle: 'Solid' } : { off: 0, lineStyle: 'Solid', smType: 'None', smLen: 14, bbMult: 2, smColor: '#FFEB3B', bbColor: '#4CAF50', bbFill: '#4CAF50', showBBFill: true }, def),
        create: ind => {
            const s = plain ? [line()] : [line(), line(), line(), line()];
            if (!plain && typeof s[0].attachPrimitive === 'function') { ind.prim = makeBandFill(ind); s[0].attachPrimitive(ind.prim); }
            return s;
        },
        clear: ind => { ind.fx = null; if (ind.prim) ind.prim.requestUpdate(); },
        destroy: ind => { if (ind.prim) { try { ind.s[0].detachPrimitive(ind.prim); } catch (e) { /* the series is already removed */ } ind.prim = null; } },
        /* Non-plain variants keep four stable slots: MA, smoothing, upper band and lower band; disabled plots use empty arrays. */
        calc: (d, p, ind) => {
            const raw = algo.calc(d, p.len, p.src, ind)[0], sm = smooth(d, raw, p);
            if (ind) ind.fx = { up: sm.up, lo: sm.lo };
            if (ind && ind.prim) ind.prim.requestUpdate();
            return plain ? [raw] : [shift(d, raw, p.off), sm.mid, sm.up, sm.lo];
        },
        /* O(1) live update only for the plain line; offset / smoothing recompute (cheap) through calc() */
        tail: (d, p, ind) => (!plain && (p.off || hasSm(p))) || !algo.tail ? null : algo.tail(d, p.len, p.src, ind),
        style: ind => {
            const p = ind.p, band = isBB(p) && ind.v;
            ind.s[0].applyOptions({ color: colorAlpha(p, 'color'), lineWidth: p.w, lineStyle: LSTY_N[p.lineStyle] ?? 0, visible: ind.v });
            if (plain) return;
            ind.s[1].applyOptions({ color: colorAlpha(p, 'smColor'), lineWidth: 1, visible: ind.v && hasSm(p) });
            ind.s[2].applyOptions({ color: colorAlpha(p, 'bbColor'), lineWidth: 1, visible: band });
            ind.s[3].applyOptions({ color: colorAlpha(p, 'bbColor'), lineWidth: 1, visible: band });
            if (ind.prim) ind.prim.requestUpdate();
        },
        label: ind => `${name} ${ind.p.len} ${ind.p.src}` + (!plain && ind.p.off ? ` ${ind.p.off}` : '') + (hasSm(ind.p) ? ` ${SM_SHORT(ind.p.smType)} ${ind.p.smLen}` : ''),
        color: p => p.color,
        fmt: (ind, g) => {
            const a = g(0), b = hasSm(ind.p) ? g(1) : null, up = isBB(ind.p) ? g(2) : null, lo = isBB(ind.p) ? g(3) : null;
            const span = (v, c) => (v == null ? '' : ` <span style="color:${c}">${fv(v)}</span>`);
            return (a == null ? '' : fv(a)) + span(b, ind.p.smColor) + span(up, ind.p.bbColor) + span(lo, ind.p.bbColor);
        },
        need: p => (algo.warm ? p.len * algo.warm : p.len) + (hasSm(p) ? p.smLen * (/EMA|SMMA/.test(p.smType) ? 12 : 1) : 0)
    };
}
