// HUD and the panels (garage, market, fuel station, inventory, rescue, menu) as plain DOM.
import { FUEL, HULL, MAX_LEVEL, TIER_COLORS, TIER_NAMES, UPGRADES, upgradePrice, type UpgradeKey } from "./config";
import { drawTank } from "./tank";
import type { Game, Tone } from "./game";
import { ITEMS, type ItemId } from "./items";
import { itemIcon } from "./textures";
import { LAYER_NAMES } from "./world";
import { money } from "./util";

export type PanelKind = "garage" | "market" | "fuel" | "inventory" | "rescue" | "menu" | "intro";

const $ = <T extends HTMLElement>(root: ParentNode, sel: string) => root.querySelector(sel) as T;

export class UI {
  private hud: HTMLElement;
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
  private drag: { i: number; ghost: HTMLElement } | null = null;

  constructor(private game: Game, root: HTMLElement, private save: () => void, private newGame: () => void) {
    root.innerHTML = `
      <div class="hud">
        <div class="cash" data-h="money"></div>
        <div class="line"><span class="lbl">Depth</span><b data-h="depth"></b><span class="layer" data-h="layer"></span></div>
        <div class="meter fuel"><span class="lbl">Fuel</span><div class="track"><i data-h="fuelbar"></i></div><em data-h="fuel"></em></div>
        <div class="meter hull"><span class="lbl">Hull</span><div class="track"><i data-h="hullbar"></i></div><em data-h="hull"></em></div>
        <div class="line"><span class="lbl">Cargo</span><b data-h="cargo"></b><span class="layer" data-h="value"></span></div>
      </div>
      <div class="keys"><kbd>WASD</kbd> drive &amp; drill · <kbd>I</kbd> inventory · <kbd>E</kbd> shop · <kbd>Esc</kbd> menu</div>
      <div class="prompt" hidden></div>
      <div class="toasts"></div>
      <div class="overlay" hidden><div class="panel" role="dialog" aria-modal="true"></div></div>`;
    this.hud = $(root, ".hud");
    this.prompt = $(root, ".prompt");
    this.toasts = $(root, ".toasts");
    this.overlay = $(root, ".overlay");
    this.panel = $(root, ".panel");
    this.panel.addEventListener("click", (e) => this.onClick(e));
    this.panel.addEventListener("pointerdown", (e) => this.startDrag(e));
    this.overlay.addEventListener("mousedown", (e) => {
      if (e.target === this.overlay && this.closable()) this.close();
    });
  }

  isOpen() { return this.kind !== null; }

  showTitle(resume: boolean) {
    this.resume = resume;
    this.open("intro");
  }

  // drag an inventory slot; letting go outside the grid throws the item away
  private startDrag(e: PointerEvent) {
    const slot = (e.target as HTMLElement).closest<HTMLElement>(".slot.full");
    if (!slot || this.kind !== "inventory" || e.button !== 0) return;
    e.preventDefault();
    const ghost = document.createElement("i");
    ghost.className = "ghost";
    ghost.style.backgroundImage = slot.querySelector<HTMLElement>(".ico")!.style.backgroundImage;
    document.body.append(ghost);
    slot.classList.add("dragging");
    this.drag = { i: Number(slot.dataset.i), ghost };
    const grid = $(this.panel, ".slots");
    const outside = (ev: PointerEvent) => {
      const r = grid.getBoundingClientRect();
      return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
    };
    const move = (ev: PointerEvent) => {
      ghost.style.transform = `translate(${ev.clientX - 28}px, ${ev.clientY - 28}px)`;
      ghost.classList.toggle("trash", outside(ev));
    };
    const up = (ev: PointerEvent) => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      ghost.remove();
      const d = this.drag;
      this.drag = null;
      if (d && outside(ev)) {
        const id = this.game.dropAt(d.i);
        if (id) this.toast(`Threw away ${ITEMS[id].name}`);
        this.save();
      }
      this.render();
    };
    move(e);
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  }
  private closable() { return this.kind !== "rescue"; }

  /** Global keys. Returns true when the key was used by the UI. */
  handleKey(k: string): boolean {
    if (k === "escape") {
      if (this.kind) { if (this.closable()) this.close(); }
      else this.open("menu");
      return true;
    }
    if (k === "i") {
      if (this.kind === "inventory") this.close();
      else if (!this.kind) this.open("inventory");
      return true;
    }
    if (k === "e" && !this.kind) {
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
    this.overlay.hidden = false;
    this.render();
    if (kind === "garage" || kind === "market" || kind === "fuel") this.save();
  }

  close() {
    this.kind = null;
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
    set("cargo", `${g.inv.length} / ${g.cargoCap}`);
    set("value", g.inv.length ? `worth ${money(g.cargoValue())}` : "");
    this.hud.classList.toggle("low-fuel", g.fuel < g.tank * 0.2);
    this.hud.classList.toggle("low-hull", g.hull < 30);

    const b = !this.kind ? g.building() : null;
    const text = b ? `<kbd>E</kbd> ${b.name}` : "";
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
      case "intro": html = this.intro(); break;
    }
    this.panel.className = `panel is-${this.kind}`;
    this.panel.innerHTML = html;
    const preview = this.panel.querySelector<HTMLCanvasElement>("canvas.preview");
    if (preview) this.drawPreview(preview);
    this.panel.querySelector<HTMLButtonElement>("button.primary:not(:disabled)")?.focus();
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
      fill: game.inv.length / game.cargoCap, fillColors: game.inv.slice(-6).map((id) => ITEMS[id].color),
      fuel: game.fuel / game.tank,
    });
  }

  private rows(): string {
    const g = this.game;
    const counts = g.counts();
    if (!counts.length) return `<p class="empty">Your tank is empty. Go dig something up!</p>`;
    return `<table class="items"><tbody>${counts.map(([id, n]) => {
      const def = ITEMS[id];
      const buttons = `<button data-act="sell" data-id="${id}">Sell · ${money(n * def.value)}</button>`;
      return `<tr><td><i class="icon" style="background-image:url(${itemIcon(id)})"></i></td>
        <td class="name ${def.kind}">${def.name}</td><td class="num">× ${n}</td><td class="num dim">${money(def.value)} each</td>
        <td class="acts">${buttons}</td></tr>`;
    }).join("")}</tbody></table>`;
  }

  private market(): string {
    const g = this.game;
    const total = g.cargoValue();
    return `<p class="lead">They buy everything: rock for a few coins, ore and gems for real money.</p>${this.rows()}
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
    const slots = Array.from({ length: g.cargoCap }, (_, i) => {
      const id: ItemId | undefined = g.inv[i];
      return id
        ? `<div class="slot full ${ITEMS[id].kind}" data-i="${i}" title="${ITEMS[id].name} · ${money(ITEMS[id].value)}">
             <i class="ico" style="background-image:url(${itemIcon(id)})"></i><span>${ITEMS[id].name}</span></div>`
        : `<div class="slot"></div>`;
    }).join("");
    return `<p class="lead">${g.inv.length} / ${g.cargoCap} slots used · worth <b class="worth">${money(g.cargoValue())}</b>.
        Every block you dig takes one slot. <span class="hint">Drag an item out of the grid to throw it away.</span></p>
      <div class="slots">${slots}</div>`;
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
    return `<ul class="help">
        <li><kbd>A</kbd> <kbd>D</kbd> drive left and right · <kbd>S</kbd> go down · <kbd>W</kbd> drive up</li>
        <li>Drive into rock to drill through it, in any direction</li>
        <li><kbd>I</kbd> open your inventory · <kbd>E</kbd> use a shop on the surface</li>
        <li>Fuel and hull only drain underground. Deeper layers wear the tank down faster.</li>
      </ul>
      <div class="foot"><button class="ghost" data-act="new">${this.confirmNew ? "Sure? Everything resets" : "New game"}</button>
        <button data-act="save">Save game</button>
        <button class="primary" data-act="close">Resume</button></div>`;
  }

  private intro(): string {
    return `<div class="intro"><div class="logo">[DSC]<span>_</span> MINER</div>
      <p class="lead">Dig deep, find ore and gems, sell them at the surface and upgrade your drill tank.</p>
      <ul class="help">
        <li><kbd>WASD</kbd> drive and drill in any direction · <kbd>I</kbd> inventory · <kbd>E</kbd> shop</li>
        <li>Keep an eye on <b>fuel</b> and <b>hull</b>: both run down underground.</li>
        <li>Every upgrade goes Copper → Iron → Gold → Emerald → Amethyst → Cobalt.</li>
      </ul>
      ${this.resume ? this.saveSummary() : ""}
      <div class="foot">${this.resume
        ? `<button class="ghost" data-act="new">${this.confirmNew ? "Sure? Your save is wiped" : "New game"}</button>
           <button class="primary" data-act="close">Continue</button>`
        : `<button class="primary" data-act="close">Start digging</button>`}</div></div>`;
  }

  private saveSummary(): string {
    const g = this.game;
    const tiers = UPGRADES.map((u) => `<span style="color:${TIER_COLORS[g.levels[u.key]]}">${u.name} ${TIER_NAMES[g.levels[u.key]]}</span>`).join(" · ");
    return `<div class="save-card"><b>Saved game</b><span>${money(g.money)} · ${g.inv.length} items in cargo</span><span class="tiers">${tiers}</span></div>`;
  }

  private onClick(e: MouseEvent) {
    const btn = (e.target as HTMLElement).closest("button");
    if (!btn || btn.disabled) return;
    const g = this.game;
    const id = btn.dataset.id as ItemId | undefined;
    switch (btn.dataset.act) {
      case "close": this.close(); return;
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
      case "save": this.save(); this.toast("Game saved", "good"); return;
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
