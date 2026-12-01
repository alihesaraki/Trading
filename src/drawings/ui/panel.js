  // panel: drawing UI = left toolbar + flyouts, floating selection toolbar, settings dialog (Style / Coordinates tabs), colour pickers
import { TOOL_MAP, GROUPS, TOOLS } from '../runtime/registry.js';
import { icon } from './icons.js';
import { hostIndicators } from '../host.js';
  export var el = (tag, cls = "", html = "") => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html) e.innerHTML = html;
    e.setAttribute("data-dr-ui", "");
    return e;
  };
  export var getPath = (d2, path) => path.split(".").reduce((o, k) => o == null ? o : o[k], d2);
  export function setPath(d2, path, v) {
    const ks = path.split(".");
    let o = d2;
    for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
    o[ks[ks.length - 1]] = v;
  }
  export var esc2 = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  export var hexOf = (c) => /^#[0-9a-f]{6}$/i.test(c) ? c : "#888888";
  /* last selected tab of the drawing settings window ("style" | "coords") */
  export var drTab = "style";
  export const setDrTab = (id) => { drTab = id; };
  var inGroup = (g) => (d2) => TOOL_MAP[d2.type]?.group === g;
  export var DrawingUI = class {
    constructor(host, c, store) {
      this.host = host;
      this.c = c;
      this.store = store;
      this.bar = el("div", "dr-tb");
      this.fly = el("div", "dr-fly");
      this.fb = el("div", "dr-fb");
      this.hint = el("div", "dr-hint");
      this.settings = null;
      this.settingsId = "";
      this.lastTool = {};
      this.flyGroup = "";
      this.btns = /* @__PURE__ */ new Map();
      /* ---------- floating contextual toolbar ---------- */
      this.fbKey = "";
      this.fly.hidden = true;
      this.fb.hidden = true;
      this.hint.hidden = true;
      host.append(this.bar, this.fly, this.fb, this.hint);
      for (const g of GROUPS) this.lastTool[g.id] = TOOLS.find((t) => t.group === g.id).type;
      this.buildBar();
      // Stable outside-pointer handler scoped to this panel instance.
      /* A capture-phase outside click closes transient UI before chart gestures can interpret the same pointer event. */
      this.onDocumentPointerDown = (e) => {
        const target = e.target;
        if (this.settings && !this.settings.contains(target) && !target.closest('.al-create-backdrop')) this.closeSettings();
        if (target && (this.bar.contains(target) || this.fly.contains(target))) return;
        this.closeFly();
      };
      document.addEventListener("pointerdown", this.onDocumentPointerDown, true);
      c.hooks.changed = () => this.refresh();
      c.hooks.editText = (d2) => this.editText(d2);
      c.hooks.openSettings = (d2) => this.openSettings(d2);
      c.hooks.menu = (x, y, items) => this.menu(x, y, items);
      store.on(() => this.refresh());
      window.addEventListener("indchange", () => this.refresh());
    }
    btn(id, ic, title, fn, cls = "", eventType = "click") {
      const b = el("button", "dr-b " + cls, icon(ic));
      b.title = title;
      b.dataset.id = id;
      b.addEventListener(eventType, (e) => {
        // Handle toolbar group activation on pointerdown for immediate response,
        // while retaining click for all other toolbar actions.
        e.preventDefault();
        e.stopPropagation();
        fn();
      }, { passive: false });
      this.btns.set(id, b);
      return b;
    }
    sep() {
      return el("div", "dr-sep");
    }
    /* The toolbar is generated from registry groups so its visible order stays coupled to the registered tool set. */
    buildBar() {
      const c = this.c, bar = this.bar;
      bar.append(
        this.btn("cursor", "cursor", "Cursor / select (Esc)", () => {
          c.setTool(null);
          c.setMode("cursor");
        }),
        this.sep()
      );
      for (const g of GROUPS) {
        const b = this.btn("g:" + g.id, g.icon, g.label, () => this.openFly(g.id, b), "dr-grp", "pointerdown");
        b.oncontextmenu = (e) => {
          e.preventDefault();
          this.openFly(g.id, b);
        };
        bar.appendChild(b);
      }
      bar.append(
        this.sep(),
        this.btn("lockall", "lock", "Lock / unlock all drawings", () => {
          const v = !store(this).items.every((d2) => d2.locked);
          store(this).setAll("locked", v);
        }),
        this.btn("hideall", "eye", "Hide / show\u2026", () => {
          const b = this.btns.get("hideall").getBoundingClientRect(), st = this.hideState();
          const lHide = st.l !== true, tHide = st.t !== true, iHide = st.i !== true;
          this.menu(b.right + 4, b.top, [
            [lHide ? "Hide lines" : "Show lines", () => this.setGroupHidden("lines", lHide)],
            [tHide ? "Hide tools" : "Show tools", () => this.setGroupHidden("other", tHide)],
            [iHide ? "Hide indicators" : "Show indicators", () => this.setIndicatorsHidden(iHide)]
          ]);
        }),
        this.btn("clear", "trash", "Delete\u2026", () => {
          const b = this.btns.get("clear").getBoundingClientRect();
          const drop = (pred) => () => {
            store(this).clear(pred);
            c.selection.clear();
            c.hooks.changed?.();
          };
          this.menu(b.right + 4, b.top, [
            ["Delete Lines", drop(inGroup("lines"))],
            ["Delete Tools", drop(inGroup("other"))],
            ["Delete Indicators", () => {
              hostIndicators.removeAll();
            }]
          ]);
        }),
        this.sep(),
        this.btn("undo", "undo", "Undo (Ctrl+Z)", () => {
          store(this).doUndo();
        }),
        this.btn("redo", "redo", "Redo (Ctrl+Shift+Z)", () => {
          store(this).doRedo();
        })
      );
      function store(u) {
        return u.store;
      }
    }
    /* Hidden state per category: true = everything hidden, false = something visible, null = nothing to hide.
       l = lines, t = tools, d = all drawings (lines + tools), i = indicators. */
    hideState() {
      const items = this.store.items, ind = hostIndicators.api();
      const of = (g) => {
        const xs = items.filter(inGroup(g));
        return xs.length ? xs.every((d2) => d2.hidden) : null;
      };
      return {
        l: of("lines"),
        t: of("other"),
        d: items.length ? items.every((d2) => d2.hidden) : null,
        i: ind && ind.count && ind.count() ? ind.allHidden() : null
      };
    }
    setDrawingsHidden(v) {
      this.store.setAll("hidden", v);
      if (v) this.c.selection.clear();
      this.refresh();
    }
    /* Hide / show only the drawings of one toolbar tab ("lines" or "other" = Tools), independent of the other tab. */
    setGroupHidden(g, v) {
      this.store.setAll("hidden", v, inGroup(g));
      if (v) for (const id of [...this.c.selection]) if (this.store.get(id)?.hidden) this.c.selection.delete(id);
      this.refresh();
    }
    setIndicatorsHidden(v) {
      hostIndicators.setVisible(!v);
      this.refresh();
    }
    openFly(gid, anchor) {
      if (this.flyGroup === gid && !this.fly.hidden) {
        this.closeFly();
        return;
      }
      this.flyGroup = gid;
      const tools = TOOLS.filter((t) => t.group === gid);
      this.fly.innerHTML = `<div class="dr-fh">${esc2(GROUPS.find((g) => g.id === gid).label)}</div>` + tools.map((t) => `<button data-t="${t.type}" data-dr-ui>${icon(t.icon, 18)}<span>${esc2(t.label)}</span><em>${t.hotkey ?? ""}</em></button>`).join("");
      this.fly.querySelectorAll("button").forEach((b) => b.onclick = () => {
        const t = b.dataset.t;
        this.lastTool[gid] = t;
        this.closeFly();
        this.c.setTool(t);
      });
      const r = anchor.getBoundingClientRect(), h = this.host.getBoundingClientRect();
      this.fly.hidden = false;
      this.fly.style.left = r.right - h.left + 4 + "px";
      this.fly.style.top = Math.max(4, Math.min(r.top - h.top, h.height - this.fly.offsetHeight - 4)) + "px";
    }
    closeFly() {
      // Idempotent: safe for outside clicks, selections and rapid repeated clicks.
      this.fly.hidden = true;
      this.flyGroup = "";
    }
    destroy() {
      document.removeEventListener("pointerdown", this.onDocumentPointerDown, true);
      this.closeFly();
    }
    /* ---------- refresh (toolbar state, floating bar, hint) ---------- */
    /* Derive button state from controller/store state instead of maintaining a second mutable UI model. */
    refresh() {
      const c = this.c, cur = c.tool ? TOOL_MAP[c.tool] : null;
      if (cur && !c.hold) this.lastTool[cur.group] = cur.type;
      const on = (id, v) => this.btns.get(id)?.classList.toggle("on", v);
      on("cursor", !c.tool && c.mode === "cursor");
      for (const g of GROUPS) {
        const b = this.btns.get("g:" + g.id);
        const t = TOOL_MAP[this.lastTool[g.id]];
        b.classList.toggle("on", cur?.group === g.id);
        b.innerHTML = icon(t.icon);
        b.title = `${g.label}: ${t.label}`;
      }
      const items = this.store.items;
      this.btns.get("lockall").innerHTML = icon(items.length && items.every((d2) => d2.locked) ? "lock" : "unlock");
      on("lockall", !!items.length && items.every((d2) => d2.locked));
      const hs = this.hideState(), hAny = hs.d === true || hs.i === true || hs.l === true || hs.t === true, hAll = hAny && hs.d !== false && hs.i !== false;
      this.btns.get("hideall").innerHTML = icon(hAll ? "eyeoff" : "eye");
      on("hideall", hAny);
      this.btns.get("undo").disabled = !this.store.canUndo();
      this.btns.get("redo").disabled = !this.store.canRedo();
      if (cur) {
        const n = c.draft ? c.draft.d.points.length : 0, need = typeof cur.points === "number" ? cur.points : 0;
        this.hint.hidden = false;
        this.hint.textContent = cur.points === "free" ? `${cur.label}: press and drag` : cur.points === "multi" ? `${cur.label}: click to add points \xB7 double-click / Enter to finish` : `${cur.label}: click ${need === 1 ? "to place" : `point ${n + 1} of ${need}`} \xB7 Esc to cancel`;
      } else if (c.mode === "eraser") {
        this.hint.hidden = false;
        this.hint.textContent = "Eraser: click or drag over drawings to delete them";
      } else this.hint.hidden = true;
      this.updateFloating();
    }
  };
