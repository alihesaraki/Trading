/* Alert records stay on this origin. A synchronous, per-change write-ahead journal
   bridges the existing commit-before-notify contract to asynchronous IndexedDB.
   A checkpoint never removes journal entries until its IDB transaction completes. */
(() => {
    const prefix = 'tv.alert.wal:', epoch = 'tv.alert.checkpoint', dbName = 'tv-browser-alerts';
    const lock = dbName + ':checkpoint';
    const done = tx => new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = tx.onerror = () => reject(tx.error || Error('Alert transaction aborted')); });
    const result = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
    /* Keys are zero-padded by timestamp, so lexical order is also the commit order across tabs. */
    const journal = () => Object.keys(localStorage).filter(k => k.startsWith(prefix)).sort();
    const parse = key => JSON.parse(localStorage.getItem(key));
    window.openLocalAlertDB = async function () {
        const active = localStorage.getItem(epoch) !== null;
        if (!navigator.locks || !window.indexedDB) {
            if (active) throw Error('This browser cannot open the existing alert database.');
            return;
        }
        const open = indexedDB.open(dbName, 1);
        open.onupgradeneeded = () => { open.result.createObjectStore('records'); open.result.createObjectStore('meta'); };
        const db = await result(open);
        let base = new Map(), version, scheduled = false, channel;
        const apply = (rows, patch) => { for (const [id, text] of patch) text === null ? rows.delete(id) : rows.set(id, text); };
        /* Reads overlay pending localStorage patches on the last IndexedDB snapshot; callers see committed intent before checkpointing. */
        function current() { const rows = new Map(base); for (const key of journal()) apply(rows, parse(key) || []); return rows; }
        /* Serialize cross-tab checkpoints; journal entries remain the recovery source until the IDB transaction has completed. */
        async function checkpoint() {
            await navigator.locks.request(lock, async () => {
                const keys = journal(), tx = db.transaction(['records','meta'], 'readwrite'), finished = done(tx);
                const records = tx.objectStore('records'), meta = tx.objectStore('meta');
                const token = await result(meta.get('revision'));
                /* First open migrates the legacy array only after the existing validator has had a chance to reject malformed records. */
                if (!token) {
                    if (localStorage.getItem(epoch) !== null) { tx.abort(); await finished; }
                    const legacy = parse('alerts') ?? [];
                    if (!Array.isArray(legacy) || legacy.some(a => !a || typeof a.id !== 'string') || new Set(legacy.map(a => a.id)).size !== legacy.length) {
                        await finished; return; // let the legacy validator quarantine malformed records before migration
                    }
                    for (const a of legacy) records.put(JSON.stringify(a), a.id);
                }
                /* Refresh the base snapshot after another tab's revision; otherwise apply this checkpoint's patches in memory. */
                const shouldRead = token !== version || !token;
                const patches = keys.map(key => parse(key) || []);
                for (const patch of patches) for (const [id, text] of patch) text === null ? records.delete(id) : records.put(text, id);
                const next = !token || keys.length ? crypto.randomUUID() : token;
                if (next !== token) meta.put(next, 'revision');
                const fresh = shouldRead ? await result(records.getAll()) : null;
                await finished;
                if (fresh) base = new Map(fresh.map(text => [JSON.parse(text).id, text]));
                else for (const patch of patches) apply(base, patch);
                version = next;
                if (localStorage.getItem(epoch) !== next) localStorage.setItem(epoch, next);
                for (const key of keys) localStorage.removeItem(key);
                if (!token) localStorage.removeItem('alerts');
            });
        }
        await checkpoint();
        if (!version) return;
        /* Coalesce rapid writes into one checkpoint; remote changes request the storage event expected by the legacy alert UI. */
        function schedule(remote = false) {
            if (remote) needsReload = true;
            if (scheduled) return;
            scheduled = true;
            setTimeout(async () => {
                scheduled = false;
                try {
                    await checkpoint();
                    if (needsReload) { needsReload = false; window.dispatchEvent(new StorageEvent('storage', {key:'alerts'})); }
                } catch (err) { console.error('Alert checkpoint failed; pending changes remain in browser storage.', err); }
            }, 20);
        }
        let needsReload = false;
        window.browserAlertRecords = {
            get() { return [...current().values()].map(text => JSON.parse(text)); },
            /* Persist only the diff as a write-ahead patch; the async checkpoint must not delay the existing synchronous API. */
            set(list) {
                if (localStorage.getItem(epoch) !== version) { schedule(true); return false; }
                const old = current(), patch = [];
                for (const a of list) { const text = JSON.stringify(a); if (text !== old.get(a.id)) patch.push([a.id, text]); old.delete(a.id); }
                for (const id of old.keys()) patch.push([id, null]);
                if (patch.length) {
                    const order = Math.max(Date.now(), Number(journal().at(-1)?.slice(prefix.length).split(':')[0] || 0) + 1);
                    localStorage.setItem(prefix + String(order).padStart(16, '0') + ':' + crypto.randomUUID(), JSON.stringify(patch));
                    schedule(); try { channel?.postMessage('changed'); } catch (_) { /* storage events remain available */ }
                }
                return true;
            }
        };
        if (window.BroadcastChannel) { channel = new BroadcastChannel(dbName); channel.onmessage = () => schedule(true); }
        addEventListener('storage', e => { if (e.key === epoch || e.key?.startsWith(prefix)) schedule(true); });
        if (localStorage.getItem(epoch) !== version || journal().length) schedule(true);
    };
})();
