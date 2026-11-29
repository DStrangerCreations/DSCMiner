// HUD and the panels (title, pause menu, options, garage, market, fuel station, inventory, rescue) as plain DOM.
import { FUEL, HULL, MAX_LEVEL, TIER_COLORS, TIER_NAMES, UPGRADES, upgradePrice, type UpgradeKey } from "./config";
import { drawTank } from "./tank";
import type { Game, Tone } from "./game";
import { ITEMS, type ItemId } from "./items";
import { ACTIONS, actionFor, bind, keyLabel, keys, resetKeys, type Action } from "./keys";
import { itemIcon } from "./textures";
import { ZOOM, setZoom, settings } from "./settings";
import { LAYER_NAMES } from "./world";
import { money } from "./util";

export type PanelKind = "garage" | "market" | "fuel" | "inventory" | "rescue" | "menu" | "options" | "intro";

const $ = <T extends HTMLElement>(root: ParentNode, sel: string) => root.querySelector(sel) as T;

export class UI {
  private hud: HTMLElement;
  private hint: HTMLElement;
  private prompt: HTMLElement;
  private toasts: HTMLElement;
  private overlay: HTMLElement;
  private panel: HTMLElement;
  private kind: PanelKind | null = null;
  private rescueWhy: "fuel" | "hull" = "fuel";
  private last = new Map<string, string>();
  private confirmNew = false;
  /** Title screen mode: true when there is a saved game to continue. */
  private resume = false;
  /** The action waiting for a new key in the options panel. */
  private capture: Action | null = null;
  /** Right-click menu on an inventory stack. */
  private ctx: { i: number; x: number; y: number; ask: boolean } | null = null;

  constructor(private game: Game, root: HTMLElement, private save: () => void, private newGame: () => void) {
    root.innerHTML = `
      <div class="hud">
        <div class="cash" data-h="money"></div>
        <div class="line"><span class="lbl">Depth</span><b data-h="depth"></b><span class="layer" data-h="layer"></span></div>
        <div class="meter fuel"><span class="lbl">Fuel</span><div class="track"><i data-h="fuelbar"></i></div><em data-h="fuel"></em></div>
        <div class="meter hull"><span class="lbl">Hull</span><div class="track"><i data-h="hullbar"></i></div><em data-h="hull"></em></div>
        <div class="line"><span class="lbl">Cargo</span><b data-h="cargo"></b><span class="layer" data-h="value"></span></div>
      </div>
      <div class="keys"></div>
      <div class="prompt" hidden></div>
      <div class="toasts"></div>
      <div class="overlay" hidden><div class="panel" role="dialog" aria-modal="true"></div></div>`;
    this.hud = $(root, ".hud");
    this.hint = $(root, ".keys");
    this.prompt = $(root, ".prompt");
    this.toasts = $(root, ".toasts");
    this.overlay = $(root, ".overlay");
    this.panel = $(root, ".panel");
    this.panel.addEventListener("click", (e) => this.onClick(e));
    this.panel.addEventListener("pointerdown", (e) => this.startDrag(e));
    this.panel.addEventListener("contextmenu", (e) => this.openCtx(e));
    this.panel.addEventListener("input", (e) => this.onAmount(e));
    this.overlay.addEventListener("mousedown", (e) => {
      if (e.target === this.overlay && this.closable()) this.close();
    });
    this.refreshHint();
  }

  isOpen() { return this.kind !== null; }
  private closable() { return this.kind !== "rescue"; }

  showTitle(resume: boolean) {
    this.resume = resume;
    this.open("intro");
  }

  /** Global keys. Returns true when the key was used by the UI. */
  handleKey(k: string, repeat: boolean): boolean {
    if (this.capture) {
      if (k !== "escape") bind(this.capture, k);
      this.capture = null;
      this.refreshHint();
      this.render();
      return true;
    }
    if (k === "escape") {
      if (this.ctx) this.closeCtx();
      else if (this.kind === "options") this.open("menu");
      else if (this.kind) { if (this.closable()) this.close(); }
      else this.open("menu");
      return true;
    }
    if (repeat) return this.kind !== null;
    const a = actionFor(k);
    if (a === "inventory") {
      if (this.kind === "inventory") this.close();
      else if (!this.kind) this.open("inventory");
      return true;
    }
    if (a === "interact" && !this.kind) {
      const b = this.game.building();
      if (b) this.open(b.key);
      return true;
    }
    return this.kind !== null;
  }

  open(kind: PanelKind, why?: "fuel" | "hull") {
    if (why) this.rescueWhy = why;
    this.kind = kind;
    this.confirmNew = false;
    this.capture = null;
    this.ctx = null;
    this.overlay.hidden = false;
    this.render();
    if (kind === "garage" || kind === "market" || kind === "fuel") this.save();
  }

  close() {
    this.kind = null;
    this.capture = null;
    this.ctx = null;
    this.overlay.hidden = true;
    this.panel.innerHTML = "";
  }

  toast(msg: string, tone?: Tone) {
    const el = document.createElement("div");
    el.className = `toast ${tone ?? ""}`;
    el.textContent = msg;
    this.toasts.append(el);
    setTimeout(() => el.classList.add("out"), 2400);
    setTimeout(() => el.remove(), 2900);
  }

  private refreshHint() {
    const k = (a: Action) => `<kbd>${keyLabel(keys[a])}</kbd>`;
    this.hint.innerHTML = `${k("left")}${k("up")}${k("down")}${k("right")} drive &amp; drill · ${k("inventory")} inventory · ${k("interact")} use · <kbd>Esc</kbd> menu`;
    this.last.delete("prompt");
  }

  /** Called every frame: only touches the DOM when a value changed. */
  update() {
    const g = this.game;
    const set = (key: string, value: string, prop: "text" | "width" = "text") => {
      if (this.last.get(key) === value) return;
      this.last.set(key, value);
      const el = $(this.hud, `[data-h="${key}"]`);
      if (prop === "text") el.textContent = value;
      else el.style.width = value;
    };
    set("money", money(g.money));
    set("depth", `${g.depth} m`);
    set("layer", g.underground ? LAYER_NAMES[g.layer] : "Surface");
    set("fuel", `${g.fuel.toFixed(1)} / ${g.tank} L`);
    set("fuelbar", `${(g.fuel / g.tank) * 100}%`, "width");
    set("hull", `${Math.max(0, Math.ceil(g.hull))}%`);
    set("hullbar", `${Math.max(0, g.hull / HULL.max) * 100}%`, "width");
    set("cargo", `${g.carried} / ${g.cargoCap}`);
    set("value", g.carried ? `worth ${money(g.cargoValue())}` : "");
    this.hud.classList.toggle("low-fuel", g.fuel < g.tank * 0.2);
    this.hud.classList.toggle("low-hull", g.hull < 30);

    const b = !this.kind ? g.building() : null;
    const text = b ? `<kbd>${keyLabel(keys.interact)}</kbd> ${b.name}` : "";
    if (this.last.get("prompt") !== text) {
      this.last.set("prompt", text);
      this.prompt.innerHTML = text;
      this.prompt.hidden = !b;
    }
  }

  // ---------------------------------------------------------------- panels

  private render() {
    const g = this.game;
    const head = (title: string, close = true) =>
      `<header><h2>${title}</h2><span class="cash">${money(g.money)}</span>${close ? `<button class="x" data-act="close" aria-label="Close">✕</button>` : ""}</header>`;
    let html = "";
    switch (this.kind) {
      case "garage": html = head("Garage") + this.garage(); break;
      case "market": html = head("Ore Market") + this.market(); break;
      case "fuel": html = head("Fuel Station") + this.fuel(); break;
      case "inventory": html = head("Inventory") + this.inventory(); break;
      case "rescue": html = head(this.rescueWhy === "fuel" ? "Out of fuel!" : "Your tank was destroyed!", false) + this.rescue(); break;
      case "menu": html = head("Paused") + this.menu(); break;
      case "options": html = head("Options") + this.options(); break;
      case "intro": html = this.intro(); break;
    }
    this.panel.className = `panel is-${this.kind}`;
    this.panel.innerHTML = html;
    const preview = this.panel.querySelector<HTMLCanvasElement>("canvas.preview");
    if (preview) this.drawPreview(preview);
    if (!this.capture) this.panel.querySelector<HTMLButtonElement>("button.primary:not(:disabled)")?.focus();
  }

  private garage(): string {
    const g = this.game;
    const cards = UPGRADES.map((u) => {
      const lvl = g.levels[u.key];
      const maxed = lvl >= MAX_LEVEL;
      const price = maxed ? 0 : upgradePrice(u, lvl + 1);
      const pips = TIER_NAMES.slice(1).map((n, i) =>
        `<i class="pip${i < lvl ? " on" : ""}" style="--c:${TIER_COLORS[i + 1]}" title="${n}"></i>`).join("");
      const button = maxed
        ? `<button disabled>Maxed out</button>`
        : `<button class="buy" data-act="buy" data-key="${u.key}" ${g.money < price ? "disabled" : ""}>
             Upgrade to <b style="color:${TIER_COLORS[lvl + 1]}">${TIER_NAMES[lvl + 1]}</b><span>${money(price)}</span></button>`;
      return `<div class="card">
        <div class="card-top"><h3>${u.name}</h3><span class="tier" style="--c:${TIER_COLORS[lvl]}">${TIER_NAMES[lvl]}</span></div>
        <p>${u.blurb}</p>
        <div class="pips">${pips}</div>
        <div class="stat">${u.stat(lvl)}${maxed ? "" : ` <span class="arrow">→</span> <b>${u.stat(lvl + 1)}</b>`}</div>
        ${button}
      </div>`;
    }).join("");
    const cost = g.repairCost();
    const repair = `<div class="card repair">
        <div class="card-top"><h3>Repair</h3><span class="tier" style="--c:${g.hull < 30 ? "#ff4d4d" : "#4caf50"}">Hull ${Math.ceil(g.hull)}%</span></div>
        <p>Underground your tank slowly wears down, faster the deeper you go. At 0% it is destroyed. Armor slows the wear.</p>
        <button class="primary" data-act="repair" ${cost === 0 || g.money <= 0 ? "disabled" : ""}>
          ${cost === 0 ? "Fully repaired" : g.money >= cost ? `Repair · ${money(cost)}` : `Repair what you can afford · ${money(g.money)}`}</button>
      </div>`;
    return `<div class="garage"><div class="show"><canvas class="preview"></canvas>${repair}</div><div class="cards">${cards}</div></div>`;
  }

  private drawPreview(c: HTMLCanvasElement) {
    const dpr = Math.min(devicePixelRatio || 1, 2), w = 300, h = 190;
    c.width = w * dpr;
    c.height = h * dpr;
    c.style.width = w + "px";
    c.style.height = h + "px";
    const g = c.getContext("2d")!;
    g.scale(dpr, dpr);
    g.fillStyle = "#1a1f2e";
    g.fillRect(0, h - 34, w, 34);
    const game = this.game;
    drawTank(g, w / 2 - 14, h / 2 + 2, 210, {
      ...game.levels, angle: 0, spin: 0.3, track: 0,
      fill: game.carried / game.cargoCap, fillColors: game.cargoColors(), fuel: game.fuel / game.tank,
    });
  }

  private market(): string {
    const g = this.game;
    const counts = g.counts();
    const total = g.cargoValue();
    const rows = counts.length
      ? `<table class="items"><tbody>${counts.map(([id, n]) => {
          const def = ITEMS[id];
          return `<tr><td><i class="icon" style="background-image:url(${itemIcon(id)})"></i></td>
            <td class="name ${def.kind}">${def.name}</td><td class="num">× ${n}</td><td class="num dim">${money(def.value)} each</td>
            <td class="acts"><button data-act="sell" data-id="${id}">Sell · ${money(n * def.value)}</button></td></tr>`;
        }).join("")}</tbody></table>`
      : `<p class="empty">Your tank is empty. Go dig something up!</p>`;
    return `<p class="lead">They buy everything: rock for a few coins, ore and gems for real money.</p>${rows}
      <div class="foot"><button class="primary" data-act="sellall" ${total ? "" : "disabled"}>Sell everything · ${money(total)}</button></div>`;
  }

  private fuel(): string {
    const g = this.game;
    const cost = g.refuelCost();
    return `<div class="gauge"><div class="track big"><i style="width:${(g.fuel / g.tank) * 100}%"></i></div>
        <p>${g.fuel.toFixed(1)} / ${g.tank} L · ${money(FUEL.price)} per litre</p></div>
      <p class="lead">You only burn fuel underground: driving, going up and drilling.</p>
      <div class="foot"><button class="primary" data-act="refuel" ${cost === 0 || g.money <= 0 ? "disabled" : ""}>
        ${cost === 0 ? "Tank is full" : g.money >= cost ? `Fill up · ${money(cost)}` : `Buy what you can afford · ${money(g.money)}`}</button></div>`;
  }

  private inventory(): string {
    const g = this.game;
    const slots = g.slots.map((st, i) => {
      if (!st) return `<div class="slot" data-i="${i}"></div>`;
      const def = ITEMS[st.id];
      return `<div class="slot full ${def.kind}" data-i="${i}" title="${def.name} · ${money(def.value)} each">
        <i class="ico" style="background-image:url(${itemIcon(st.id)})"></i><span>${def.name}</span>${st.n > 1 ? `<b class="n">${st.n}</b>` : ""}</div>`;
    }).join("");
    return `<p class="lead"><b>${g.carried} / ${g.cargoCap}</b> items carried · worth <b class="worth">${money(g.cargoValue())}</b></p>
      <div class="slots">${slots}</div>
      <p class="hint">Drag a stack to another slot to sort · drag it out of the grid to drop it all · right-click to drop some.</p>
      ${this.ctxHtml()}`;
  }

  private rescue(): string {
    const g = this.game;
    if (this.rescueWhy === "hull")
      return `<p class="lead">Your hull hit 0% and the tank blew up. Everything in your cargo is lost. You get a new hull at the garage.</p>
      <div class="foot"><button class="primary danger" data-act="respawn">Respawn at the garage</button></div>`;
    return `<p class="lead">The fuel drums are empty and the tank won't move. A tow truck can pull you back to the garage, but your cargo is lost on the way up.</p>
      <div class="foot"><button class="primary danger" data-act="tow">Call the tow truck · ${money(g.towFee())}</button></div>`;
  }

  private menu(): string {
    return `<div class="stack">
        <button class="primary" data-act="close">Resume</button>
        <button data-act="save">Save game</button>
        <button data-act="options">Options</button>
      </div>`;
  }

  private options(): string {
    const rows = ACTIONS.map((a) => `<tr><td>${a.label}</td><td>
        <button class="bind${this.capture === a.key ? " waiting" : ""}" data-act="bind" data-a="${a.key}">
          ${this.capture === a.key ? "Press a key…" : keyLabel(keys[a.key])}</button></td></tr>`).join("");
    const zoom = Math.round(settings.zoom * 100);
    return `<h3 class="sub">Display</h3>
      <label class="zoom"><span>Zoom</span>
        <input type="range" min="${ZOOM.min * 100}" max="${ZOOM.max * 100}" step="${ZOOM.step * 100}" value="${zoom}" data-zoom>
        <b data-zoom-label>${zoom}%</b></label>
      <h3 class="sub">Controls</h3>
      <table class="binds"><tbody>${rows}
        <tr><td>Menu</td><td><button class="bind" disabled>Esc</button></td></tr>
        <tr><td>Drill</td><td class="dim">Drive into rock</td></tr>
      </tbody></table>
      <p class="hint">Click a key to change it, then press the new key. Esc cancels. Arrow keys also drive, unless you bind them to something else.</p>
      <div class="foot"><button class="ghost" data-act="resetkeys">Reset to defaults</button><button class="primary" data-act="menu">Back</button></div>`;
  }

  private intro(): string {
    return `<div class="intro"><div class="logo">[DSC]<span>_</span> MINER</div>
      <p class="lead">Dig deep, find ore and gems, sell them at the surface and upgrade your drill tank.</p>
      ${this.resume ? this.saveSummary() : ""}
      <div class="stack">${this.resume
        ? `<button class="primary" data-act="close">Continue</button>
           <button class="ghost" data-act="new">${this.confirmNew ? "Sure? Your save is wiped" : "New game"}</button>`
        : `<button class="primary" data-act="close">Start digging</button>`}</div></div>`;
  }

  private saveSummary(): string {
    const g = this.game;
    const tiers = UPGRADES.map((u) => `<span style="color:${TIER_COLORS[g.levels[u.key]]}">${u.name} ${TIER_NAMES[g.levels[u.key]]}</span>`).join(" · ");
    return `<div class="save-card"><b>Saved game</b><span>${money(g.money)} · ${g.carried} items in cargo</span><span class="tiers">${tiers}</span></div>`;
  }

  // ---------------------------------------------------------------- inventory: drag & right-click menu

  /** Drag a stack: drop it on a slot to move or merge it, let go outside the grid to throw it all away. */
  private startDrag(e: PointerEvent) {
    const slot = (e.target as HTMLElement).closest<HTMLElement>(".slot.full");
    if (!slot || this.kind !== "inventory" || e.button !== 0) return;
    e.preventDefault();
    this.closeCtx();
    const from = Number(slot.dataset.i);
    const grid = $(this.panel, ".slots");
    let ghost: HTMLElement | null = null;
    const x0 = e.clientX, y0 = e.clientY;
    const outside = (ev: PointerEvent) => {
      const r = grid.getBoundingClientRect();
      return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
    };
    const move = (ev: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return; // a click, not a drag
        ghost = document.createElement("i");
        ghost.className = "drag-ghost";
        ghost.style.backgroundImage = slot.querySelector<HTMLElement>(".ico")!.style.backgroundImage;
        document.body.append(ghost);
        slot.classList.add("dragging");
      }
      ghost.style.transform = `translate(${ev.clientX - 28}px, ${ev.clientY - 28}px)`;
      ghost.classList.toggle("trash", outside(ev));
    };
    const up = (ev: PointerEvent) => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      if (!ghost) return;
      ghost.remove();
      if (outside(ev)) {
        const d = this.game.drop(from);
        if (d) this.toast(`Dropped ${d.n}× ${ITEMS[d.id].name}`);
      } else {
        const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>(".slot");
        if (target?.dataset.i) this.game.moveSlot(from, Number(target.dataset.i));
      }
      this.save();
      this.render();
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  }

  private openCtx(e: MouseEvent) {
    if (this.kind !== "inventory") return;
    const slot = (e.target as HTMLElement).closest<HTMLElement>(".slot.full");
    e.preventDefault();
    if (!slot) return this.closeCtx();
    const r = this.panel.getBoundingClientRect();
    this.ctx = { i: Number(slot.dataset.i), x: e.clientX - r.left + this.panel.scrollLeft, y: e.clientY - r.top + this.panel.scrollTop, ask: false };
    this.render();
  }

  private closeCtx() {
    if (!this.ctx) return;
    this.ctx = null;
    this.panel.querySelector(".ctx")?.remove();
  }

  private ctxHtml(): string {
    const c = this.ctx;
    const st = c && this.game.slots[c.i];
    if (!c || !st) return "";
    const def = ITEMS[st.id];
    const body = c.ask
      ? `<label class="amount">How many?
           <input type="range" min="1" max="${st.n}" value="${st.n}" data-amount>
           <input type="number" min="1" max="${st.n}" value="${st.n}" data-amount></label>
         <div class="row"><button data-act="ctx-close">Cancel</button><button class="primary" data-act="ctx-drop">Drop</button></div>`
      : `<button data-act="ctx-ask">Drop…</button>`;
    return `<div class="ctx" style="left:${c.x}px;top:${c.y}px"><b>${def.name} × ${st.n}</b>${body}</div>`;
  }

  /** Keeps the slider and the number box of the drop menu in sync. */
  private onAmount(e: Event) {
    const t = e.target as HTMLInputElement;
    if (t.matches("[data-zoom]")) {
      // the game behind the menu zooms live while you drag
      setZoom(Number(t.value) / 100);
      $(this.panel, "[data-zoom-label]").textContent = `${Math.round(settings.zoom * 100)}%`;
      return;
    }
    if (!t.matches("[data-amount]")) return;
    const max = Number(t.max), v = Math.max(1, Math.min(max, Math.floor(Number(t.value) || 1)));
    this.panel.querySelectorAll<HTMLInputElement>("[data-amount]").forEach((el) => { if (el !== t) el.value = String(v); });
  }

  // ---------------------------------------------------------------- buttons

  private onClick(e: MouseEvent) {
    const btn = (e.target as HTMLElement).closest("button");
    if (!btn) {
      if (this.ctx && !(e.target as HTMLElement).closest(".ctx")) this.closeCtx();
      return;
    }
    if (btn.disabled) return;
    const g = this.game;
    const id = btn.dataset.id as ItemId | undefined;
    switch (btn.dataset.act) {
      case "close": this.close(); return;
      case "menu": this.open("menu"); return;
      case "options": this.open("options"); return;
      case "save": this.save(); this.toast("Game saved", "good"); return;
      case "bind": this.capture = btn.dataset.a as Action; this.render(); return;
      case "resetkeys": resetKeys(); this.refreshHint(); this.render(); return;
      case "ctx-ask": if (this.ctx) { this.ctx.ask = true; this.render(); this.panel.querySelector<HTMLInputElement>("input[type=number]")?.select(); } return;
      case "ctx-close": this.closeCtx(); return;
      case "ctx-drop": {
        const n = Number(this.panel.querySelector<HTMLInputElement>("input[type=number][data-amount]")?.value);
        const d = this.ctx ? g.drop(this.ctx.i, n) : null;
        this.ctx = null;
        if (d) this.toast(`Dropped ${d.n}× ${ITEMS[d.id].name}`);
        break;
      }
      case "buy": {
        const key = btn.dataset.key as UpgradeKey;
        if (g.buyUpgrade(key)) {
          const u = UPGRADES.find((x) => x.key === key)!;
          this.toast(`${u.name} upgraded to ${TIER_NAMES[g.levels[key]]}!`, "good");
        }
        break;
      }
      case "repair": g.repair(); this.toast("Tank repaired", "good"); break;
      case "refuel": g.refuel(); this.toast("Tank filled", "good"); break;
      case "sell": if (id) this.toast(`Sold for ${money(g.sell(id))}`, "good"); break;
      case "sellall": this.toast(`Sold everything for ${money(g.sell())}`, "good"); break;
      case "tow": g.tow(); this.close(); this.toast("Towed back to the garage. Your cargo is gone.", "warn"); this.save(); return;
      case "respawn": g.respawn(); this.close(); this.toast("New hull fitted. Back to work!", "warn"); this.save(); return;
      case "new":
        if (!this.confirmNew) { this.confirmNew = true; this.render(); return; }
        this.newGame();
        this.showTitle(false);
        return;
    }
    this.save();
    this.render();
  }
}
