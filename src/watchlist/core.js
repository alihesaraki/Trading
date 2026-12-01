/* ---------- Watchlist ---------- */
/* Price with thousands separators */
/* Decimal places: the coin's own precision, but prices above 10 are limited to 2-4 decimals so wide values stay readable */
export const fmt = s => { if (s.p == null) return '–'; const n = (+s.p).toFixed(+s.p > 10 ? Math.min(4, Math.max(2, s.dec)) : s.dec), [i, d] = n.split('.'); return i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (d ? '.' + d : ''); };
export const FLAG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M6 2h2v2h11l-2.5 5 2.5 5H8v8H6z"/></svg>';
/* Flags: red / green, picked from a small palette popup. flt = active filter ('' = all, 'g', 'r'). */
const FLAG_COLORS = [['r', 'Red'], ['g', 'Green']];
/* Drop anything that is not a known flag color (e.g. blue flags from older versions) */
for (const k of Object.keys(flags))
    if (!FLAG_COLORS.some(([c]) => c === flags[k])) delete flags[k];
store.set(KEYS.flags, flags);
/* c = flag colour id, or '' to remove it. Rebuilds the view because an active flag filter can hide/show the row. */
export function setFlag(k, c) {
    if (c)
        flags[k] = c;
    else
        delete flags[k];
    store.set(KEYS.flags, flags);
    buildView();
    sched();
}
function updFltUi() {
    [...$('flt').children].forEach(x => x.classList.toggle('on', x.dataset.f === flt));
}
/* Changing the filter returns to the top of the list so the user does not land in an arbitrary scroll position */
function setFilter(f) {
    flt = f; updFltUi(); buildView(); $('list').scrollTop = 0; sched();
}
/* The open flag-colour popup (one at a time); closed on outside press, Escape, wheel or window blur */
let flPick = null;
function closeFlagPicker() {
    if (flPick) {
        flPick.remove();
        flPick = null;
    }
}
export function toggleFlag(k, anchor) {
    closeFlagPicker();
    const el = document.createElement('div');
    el.id = 'flpick';
    el.innerHTML = FLAG_COLORS.map(([c, n]) => `<button class="sw ${c}${flags[k] === c ? ' on' : ''}" data-c="${c}" title="${n}">${FLAG}</button>`).join('')
        + `<button class="sw x" data-c="" title="Remove flag">&#10005;</button>`;
    document.body.appendChild(el);
    /* appended first so offsetWidth/Height are real, then clamped inside the viewport */
    const r = anchor.getBoundingClientRect();
    el.style.left = Math.max(4, Math.min(r.left, innerWidth - el.offsetWidth - 4)) + 'px';
    el.style.top = Math.max(4, Math.min(r.bottom + 4, innerHeight - el.offsetHeight - 4)) + 'px';
    el.onclick = e => {
        const b = e.target.closest('button');
        if (!b)
            return;
        closeFlagPicker();
        setFlag(k, b.dataset.c);
    };
    flPick = el;
}
document.addEventListener('pointerdown', e => {
    if (flPick && !flPick.contains(e.target))
        closeFlagPicker();
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape')
    closeFlagPicker(); });
addEventListener('wheel', closeFlagPicker, { passive: true });
addEventListener('blur', closeFlagPicker);
$('flt').onclick = e => {
    const b = e.target.closest('button');
    if (!b)
        return;
    setFilter(b.dataset.f);
};
