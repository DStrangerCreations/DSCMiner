// HUD and every screen: title, new game, pause menu, achievements, options, the four shops,
// the inventory and the rescue screen. Plain DOM, re-rendered when something changes.
import {
  BOOST, HULL, OVERDRIVE, SCANNER, SKILL_INFO, TOW_CABLE, type SkillId, MAX_LEVEL, METERS_PER_TILE, PRISMARINE, PRISMARINE_SPEED, prismarineParts, TIER_UI_COLORS as TIER_COLORS, TIER_NAMES, TIER_STEPS, TOOL_PRICE, UPGRADES,
  BEACON_REMOVE, MAX_LED, MOLE, MAX_SKILL_LEVEL, SKILL_UPGRADE, WATER, levelName, tierOf, upgradePrice, type UpgradeKey,
} from "./config";
import { ACHIEVEMENTS, rewardOf, type AchievementDef } from "./achievements";
import { drawBanner } from "./banner";
import type { CloudUser, ScoreRow } from "./cloud";
import type { Game, Mode, SaveData, Tone, ToolId } from "./game";
import { loadHighscores } from "./highscores";
import { BARS, ITEMS, SMELT, type ItemId } from "./items";
import { ACTIONS, actionFor, bind, keyLabel, keys, resetKeys, type Action } from "./keys";
import { HORNS, MOLE_HATS, PAINTS, PAINT_PARTS, STICKERS, type PaintPart } from "./paint";
import { SHOP_NAMES } from "./residents";
import { SHADOW_PAINT } from "./render";
import { UI_SCALE, ZOOM, setLowGraphics, setMinimap, setUiScale, setVolume, setZoom, settings } from "./settings";
import { MineMap } from "./minimap";
import { drawTank } from "./tank";
import { itemIcon } from "./textures";
import { DEPTH, LAYERS, METEORITE_DRILL, SURF, drillReach } from "./world";
import { esc, money, safeImageUrl } from "./util";
import { byFocusKey, ensureFocus, focusKey, navigate } from "./nav";
import type { Dir } from "./game";

export type PanelKind =
  | "garage" | "market" | "fuel" | "paint" | "smelter" | "contracts" | "highscores" | "map" | "inventory" | "rescue" | "menu" | "options" | "achievements" | "newgame" | "cloud" | "coop";
/** Why the game is saved: "manual" (Save game) and "cloud" (the 15-minute autosave) also upload; the rest stays on this device. */
export type SaveReason = "manual" | "cloud" | "shop" | "local";

const $ = <T extends HTMLElement>(root: ParentNode, sel: string) => root.querySelector(sel) as T;
const TOOL_INFO: Record<ToolId, string> = {
  teleport: "Jumps you straight to the market door, from anywhere.",
  repairkit: "+50% hull, wherever you are.",
  jerrycan: "+25% fuel. Also saves you when you run dry.",
  dynamite: "Blows up the 3×3 blocks around you; what they hold goes in your cargo. Dents your hull a little. Dearer the deeper you've been.",
  beacon: "Use it underground for your own teleport point (up to 3). Teleport there from the Teleports tab.",
  support: "Puts a wooden beam in the open spot in front of you: seal off a tunnel or cover lava.",
};

/** What the co-op screen shows. */
export interface CoopState {
  /** Player 2 on this computer: which device they use, or null. */
  local: string | null;
  /** Waiting for player 2 to press a button. */
  waiting: boolean;
  /** Online: hosting with a code, joined someone, or nothing. */
  online: { role: "host" | "guest"; code: string; status: string; friend: string | null } | null;
  /** Online needs a Google account (the room code is stored in the cloud for a moment). */
  signedIn: boolean;
}

/** A touch screen: no dock, the on-screen buttons instead. */
const COARSE = matchMedia("(pointer: coarse)");

const OPTION_TABS =["display", "sound", "keyboard", "controller", "account"] as const;

/** Controller button labels as they are shown on screen. */
export const PAD_KEY = { a: `<kbd class="pb pa">A</kbd>`, b: `<kbd class="pb pbb">B</kbd>`, x: `<kbd class="pb px">X</kbd>`, y: `<kbd class="pb py">Y</kbd>`, start: `<kbd class="pb">☰</kbd>` };

export interface UIHooks {
  save: (why: SaveReason) => void;
  newGame: (mode: Mode) => void;
  toTitle: () => void;
  signIn: () => void;
  signOut: () => void;
  loadCloud: (s: SaveData) => void;
  keepLocal: () => void;
  /** The top of the leaderboard (null when it can't be read), and who you are on it. */
  leaderboard: () => Promise<ScoreRow[] | null>;
  myUid: () => string | null;
  /** Uses the skill in slot 0 or 1 of your tank (a click on the dock). */
  skill: (slot: number) => void;
  coop: {
    state: () => CoopState;
    joinLocal: () => void;
    cancelJoin: () => void;
    removeLocal: () => void;
    host: () => void;
    join: (code: string) => void;
    leave: () => void;
  };
}

export class UI {
  private hud: HTMLElement;
  private hud2: HTMLElement;
  /** The HUD at the bottom: skill slots and actions with their keys. */
  private dock: HTMLElement;
  private prompt: HTMLElement;
  private toasts: HTMLElement;
  /** The two skill slots in the dock at the bottom of the screen. */
  private skillbar: HTMLElement;
  private meter: HTMLElement;
  private announcer: HTMLElement;
  /** The minimap (top right) and the big map. */
  private map: MineMap;
  private overlay: HTMLElement;
  private panel: HTMLElement;
  private title: HTMLElement;
  private titleOpen = false;
  private kind: PanelKind | null = null;
  /** Where Options was opened from, so Back returns there. */
  private optionsFrom: "menu" | "title" = "menu";
  private rescueWhy: "fuel" | "hull" = "fuel";
  private last = new Map<string, string>();
  private confirmNew = false;
  /** True when there is a saved game to continue. */
  private resume = false;
  /** The action waiting for a new key in the options panel. */
  private capture: Action | null = null;
  /** Right-click menu on an inventory stack. */
  private ctx: { i: number; x: number; y: number; ask: boolean } | null = null;
  private user: CloudUser | null = null;
  /** The player (tank number) the open panel is for: shops, inventory and rescue act on their tank. */
  private player = 0;
  /** A controller was used last: show controller buttons and a focus ring. */
  private padMode = false;
  /** The tab the market shows. */
  private marketTab: "buy" | "sell" | "teleports" = "sell";
  /** The tab the garage shows. */
  private garageTab: "upgrades" | "skills" = "upgrades";
  /** The tab the options show. */
  private optionsTab: (typeof OPTION_TABS)[number] = "display";
  /** The prestige button was pressed once: the next press really starts over. */
  private confirmPrestige = false;
  /** A skill waiting for the player to choose which active skill it replaces. */
  private swapSkill: SkillId | null = null;
  /** The room code typed on the co-op screen. */
  private joinCode = "";
  /** A cloud save waiting for the player to choose between it and this device's save. */
  private cloudSave: SaveData | null = null;

  constructor(private game: Game, root: HTMLElement, private hooks: UIHooks) {
    root.innerHTML = `
      <div class="hud">
        <div class="brand">[DSC]<i>_</i> MINER<span class="mode" data-h="mode"></span></div>
        <div class="cash" data-h="money"></div>
        <div class="line"><span class="lbl">Day</span><b data-h="day"></b><span class="layer" data-h="clock"></span></div>
        <div class="line"><span class="lbl">Depth</span><b data-h="depth"></b><span class="layer" data-h="layer"></span></div>
        <div class="meter fuel"><span class="lbl">Fuel</span><div class="track"><i data-h="fuelbar"></i></div><em data-h="fuel"></em></div>
        <div class="meter hull"><span class="lbl">Hull</span><div class="track"><i data-h="hullbar"></i></div><em data-h="hull"></em></div>
        <div class="line"><span class="lbl">Cargo</span><b data-h="cargo"></b><span class="layer" data-h="value"></span></div>
        <div class="boost" data-h="boost" hidden></div>
        <div class="heat" data-h="heat" hidden></div>
      </div>
      <div class="hud hud2" hidden>
        <div class="p2head"><span class="p2tag">P2</span><b data-h="p2name"></b></div>
        <div class="line"><span class="lbl">Depth</span><b data-h="p2depth"></b><span class="layer" data-h="p2layer"></span></div>
        <div class="meter fuel"><span class="lbl">Fuel</span><div class="track"><i data-h="p2fuelbar"></i></div><em data-h="p2fuel"></em></div>
        <div class="meter hull"><span class="lbl">Hull</span><div class="track"><i data-h="p2hullbar"></i></div><em data-h="p2hull"></em></div>
        <div class="line"><span class="lbl">Cargo</span><b data-h="p2cargo"></b></div>
      </div>
      <div class="depthmeter" aria-hidden="true"></div>
      <canvas class="minimap" hidden aria-label="Minimap: click for the big map"></canvas>
      <div class="announce" aria-live="polite"></div>
      <div class="dock" hidden>
        <div class="dk-skills">
          <button class="sb" data-dock="skill0" tabindex="-1"><kbd class="sb-key"></kbd><span class="sb-name"></span><span class="sb-state"></span><div class="sb-track"><i></i></div></button>
          <button class="sb" data-dock="skill1" tabindex="-1"><kbd class="sb-key"></kbd><span class="sb-name"></span><span class="sb-state"></span><div class="sb-track"><i></i></div></button>
        </div>
        <div class="dk-acts">
          <div class="dk drive" aria-hidden="true"><div class="dk-cross" data-dk-drive></div><span>Drive</span></div>
          <button class="dk" data-dock="inventory" tabindex="-1"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1.2 12H6.2L5 8z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/></svg><span>Bag</span><kbd data-dk-key="inventory"></kbd><i class="dk-fill"><b data-dk-cargo></b></i></button>
          <button class="dk use" data-dock="interact" tabindex="-1"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 4h6v16h-6"/><path d="M3 12h11"/><path d="M10 8l4 4-4 4"/></svg><span data-dk-use>Use</span><kbd data-dk-key="interact"></kbd></button>
          <button class="dk" data-dock="map" tabindex="-1"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/></svg><span>Map</span><kbd data-dk-key="map"></kbd></button>
          <button class="dk" data-dock="horn" tabindex="-1"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h3l7 4.5v-13L7 10H4z"/><path d="M17.5 9a4 4 0 0 1 0 6"/><path d="M20 6.5a7.5 7.5 0 0 1 0 11"/></svg><span>Horn</span><kbd data-dk-key="horn"></kbd></button>
          <button class="dk" data-dock="menu" tabindex="-1"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14"/></svg><span>Menu</span><kbd data-dk-key="menu"></kbd></button>
        </div>
      </div>
      <div class="prompt" hidden></div>
      <div class="toasts"></div>
      <div class="title" hidden></div>
      <div class="overlay" hidden><div class="panel" role="dialog" aria-modal="true"></div></div>`;
    this.hud = $(root, ".hud");
    this.hud2 = $(root, ".hud2");
    this.meter = $(root, ".depthmeter");
    this.announcer = $(root, ".announce");
    this.dock = $(root, ".dock");
    this.skillbar = $(root, ".dk-skills");
    // the dock's buttons do what their keys do (mousedown keeps the focus on the game)
    this.dock.addEventListener("mousedown", (e) => e.preventDefault());
    this.dock.addEventListener("click", (e) => this.onDock(e));
    this.prompt = $(root, ".prompt");
    this.toasts = $(root, ".toasts");
    this.overlay = $(root, ".overlay");
    this.panel = $(root, ".panel");
    this.title = $(root, ".title");
    this.map = new MineMap(game, $(root, ".minimap"), () => { if (!this.kind && !this.titleOpen) this.open("map"); });
    this.panel.addEventListener("click", (e) => this.onClick(e));
    this.panel.addEventListener("pointerdown", (e) => this.startDrag(e));
    this.panel.addEventListener("contextmenu", (e) => this.openCtx(e));
    this.panel.addEventListener("input", (e) => this.onInput(e));
    this.title.addEventListener("click", (e) => this.onTitleClick(e));
    this.overlay.addEventListener("mousedown", (e) => {
      if (e.target === this.overlay && this.closable()) this.close();
    });
    addEventListener("resize", () => { if (this.titleOpen) this.renderTitle(); });
    this.refreshHint();
    this.renderMeter();
  }

  isOpen() { return this.kind !== null || this.titleOpen; }
  /** The panel that is open, if any. */
  get openKind() { return this.kind; }
  /** The title screen covers everything, so the game behind it doesn't need drawing. */
  get coveredByTitle() { return this.titleOpen; }
  private closable() { return this.kind !== "rescue" && this.kind !== "cloud"; }
  private save(why: SaveReason) { this.hooks.save(why); }

  // ---------------------------------------------------------------- title screen (full screen)

  showTitle(resume: boolean) {
    this.close();
    this.resume = resume;
    this.confirmNew = false;
    this.titleOpen = true;
    this.title.hidden = false;
    this.renderTitle();
  }

  private hideTitle() {
    this.titleOpen = false;
    this.title.hidden = true;
    this.title.innerHTML = "";
    this.renderMeter();
  }

  private renderTitle() {
    const w = Math.min(760, innerWidth - 40);
    this.title.innerHTML = `<div class="t-wrap" style="width:${w}px">
        <div class="t-dsc">[DSC]<span>_</span></div>
        <div class="t-name">MINER</div>
        <canvas class="t-banner" aria-label="A drill tank breaking into a vein of iron"></canvas>
        <div class="t-buttons">
          <button data-tact="new">${this.confirmNew ? "Sure? This ends your run" : "New game"}</button>
          <button class="primary" data-tact="continue" ${this.resume ? "" : "disabled"}>Continue</button>
          <button data-tact="scores">Highscores</button>
          <button data-tact="options">Options</button>
        </div>
        <div class="t-account">${this.accountHtml(true)}</div>
      </div>`;
    drawBanner(this.title.querySelector<HTMLCanvasElement>(".t-banner")!, w);
    if (this.padMode && !this.kind) ensureFocus(this.title);
  }

  private onTitleClick(e: MouseEvent) {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!btn || btn.disabled || this.kind) return;
    if (btn.dataset.act === "signin") return this.hooks.signIn();
    if (btn.dataset.act === "signout") return this.hooks.signOut();
    switch (btn.dataset.tact) {
      case "new":
        if (this.resume && !this.confirmNew) {
          this.confirmNew = true;
          this.renderTitle();
          return;
        }
        this.open("newgame");
        return;
      case "continue":
        this.hideTitle();
        return;
      case "options":
        this.optionsFrom = "title";
        this.open("options");
        return;
      case "scores":
        this.optionsFrom = "title";
        this.board = undefined; // look again (the cloud keeps it a few minutes anyway)
        this.open("highscores");
        return;
    }
  }

  /** Back from Options: to the pause menu, or to the title screen it was opened from. */
  private optionsBack() {
    if (this.optionsFrom === "title") this.close();
    else this.open("menu");
  }

  // ---------------------------------------------------------------- keys

  /** Global keys. Returns true when the key was used by the UI. */
  handleKey(k: string, repeat: boolean, player = this.game.me): boolean {
    if (this.capture) {
      if (k !== "escape") bind(this.capture, k);
      this.capture = null;
      this.refreshHint();
      this.render();
      return true;
    }
    if (k === "escape") {
      if (this.ctx) this.closeCtx();
      else if (this.kind === "options" || this.kind === "highscores") this.optionsBack();
      else if (this.kind === "achievements") this.open("menu");
      else if (this.kind) { if (this.closable()) this.close(); }
      else if (!this.titleOpen) this.open("menu");
      return true;
    }
    if (this.titleOpen && !this.kind) return true;
    const a = actionFor(k);
    if (this.kind === "map") {
      if (a === "map" && !repeat) this.close();
      else if (a === "up" || a === "down" || a === "left" || a === "right") this.mapPan(a);
      else if (k === "+" || k === "=") this.map.zoomAt(1.25);
      else if (k === "-" || k === "_") this.map.zoomAt(0.8);
      else if (k === " " || k === "c") this.map.centre();
      return true;
    }
    if (repeat) return this.kind !== null;
    if (a === "map") {
      if (!this.kind) this.open("map", undefined, player);
      return true;
    }
    if (a === "inventory") {
      if (this.kind === "inventory") this.close();
      else if (!this.kind) this.open("inventory", undefined, player);
      return true;
    }
    if (a === "interact" && !this.kind) {
      const g = this.game;
      const b = g.as(player, () => g.building());
      if (b) this.open(b.key, undefined, player);
      else if (g.players[player]?.stranded && g.players[player].towedBy === null) this.open("rescue", g.players[player].hull <= 0 ? "hull" : "fuel", player);
      else {
        const msg = g.as(player, () => g.towMate());
        if (msg) this.toast(msg, msg.startsWith("Buy") ? "warn" : "good", g.players.length > 1 && !g.players.some((p) => p.remote) ? player : undefined);
      }
      return true;
    }
    return this.kind !== null;
  }

  /** Opens a panel; `player` is whose tank it is about (shops, inventory, rescue). */
  open(kind: PanelKind, why?: "fuel" | "hull", player = this.game.me) {
    if (why) this.rescueWhy = why;
    this.player = Math.min(player, this.game.players.length - 1);
    this.swapSkill = null;
    this.confirmPrestige = false;
    if (kind === "market" && this.kind !== "market") {
      this.marketTab = this.game.as(this.player, () => this.game.counts().some(([id]) => ITEMS[id].kind !== "tool")) ? "sell" : "buy";
    }
    this.kind = kind;
    this.capture = null;
    this.ctx = null;
    this.overlay.hidden = false;
    this.render();
  }

  close() {
    this.map.detach();
    this.kind = null;
    this.capture = null;
    this.ctx = null;
    this.overlay.hidden = true;
    this.panel.innerHTML = "";
  }

  toast(msg: string, tone?: Tone | "ach", player?: number) {
    const el = document.createElement("div");
    el.className = `toast ${tone ?? ""}`;
    const tag = player !== undefined && this.game.players.length > 1 ? `P${player + 1}: ` : "";
    el.textContent = tag + msg;
    this.toasts.append(el);
    setTimeout(() => el.classList.add("out"), tone === "ach" ? 3600 : 2400);
    setTimeout(() => el.remove(), tone === "ach" ? 4100 : 2900);
  }

  /** Signed in or out: refresh the screens that show the account. */
  setUser(user: CloudUser | null) {
    this.user = user;
    if (this.titleOpen) this.renderTitle();
    if (this.kind === "options") this.render();
    if (user) this.toast(`Signed in as ${user.name}: your game is saved in the cloud`, "good");
  }

  /** The cloud has a newer save than this device: ask which one to keep. */
  askCloud(save: SaveData) {
    this.cloudSave = save;
    this.open("cloud");
  }

  private accountHtml(compact = false): string {
    const u = this.user;
    if (!u) return `<button class="google" data-act="signin">Sign in with Google</button>`;
    const photo = safeImageUrl(u.photo);
    const pic = photo ? `<img src="${photo}" alt="" referrerpolicy="no-referrer">` : `<i>${esc(u.name.slice(0, 1))}</i>`;
    return `<div class="account">${pic}<span>${compact ? "" : "Signed in as "}<b>${esc(u.name)}</b></span><button class="ghost" data-act="signout">Sign out</button></div>`;
  }

  /** A new layer reached for the first time: its name big in the middle of the screen. */
  announce(layer: number) {
    const l = LAYERS[layer];
    this.announcer.innerHTML = `<div class="a-in"><small>${l.from * METERS_PER_TILE} m</small><b>${l.name}</b></div>`;
    this.renderMeter();
  }

  achievement(a: AchievementDef, tier: number, reward = 0) {
    const roman = a.tiers.length > 1 ? ` ${["I", "II", "III", "IV", "V", "VI"][tier - 1]}` : "";
    this.toast(`★ Achievement: ${a.name}${roman}${reward ? ` · +${money(reward)}` : ""}`, "ach");
  }

  /** The keys on the dock: the keyboard's (as bound in Options) or the controller's buttons. */
  private refreshHint() {
    const pad = this.padMode;
    const PAD_LABEL: Record<string, [string, string]> = {
      inventory: ["X", "px"], interact: ["A", "pa"], map: ["⧉", ""], horn: ["Y", "py"], menu: ["☰", ""],
    };
    this.dock.classList.toggle("pad", pad);
    for (const el of this.dock.querySelectorAll<HTMLElement>("[data-dk-key]")) {
      const a = el.dataset.dkKey!;
      if (pad) {
        el.className = `pb ${PAD_LABEL[a][1]}`;
        el.textContent = PAD_LABEL[a][0];
      } else {
        el.className = "";
        el.textContent = a === "menu" ? "Esc" : keyLabel(keys[a as Action]);
      }
    }
    const k = (a: Action) => `<kbd>${esc(keyLabel(keys[a]))}</kbd>`;
    $(this.dock, "[data-dk-drive]").innerHTML = pad
      ? `<kbd class="pb stick">L</kbd>`
      : `<i></i>${k("up")}<i></i>${k("left")}${k("down")}${k("right")}`;
    this.last.delete("prompt");
    this.last.delete("sbkeys");
  }

  /** A click on the dock: the same as pressing that key. */
  private onDock(e: MouseEvent) {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-dock]");
    if (!btn || this.titleOpen) return;
    const g = this.game, what = btn.dataset.dock!;
    if (what === "skill0" || what === "skill1") {
      if (!this.kind) this.hooks.skill(what === "skill0" ? 0 : 1);
    } else if (what === "horn") {
      if (!this.kind) g.as(g.me, () => g.honk());
    } else if (what === "menu") this.handleKey("escape", false);
    else this.handleKey(keys[what as Action], false);
  }

  /** The depth meter on the right: a mark at the start of every layer, lit once you've been there. */
  private renderMeter() {
    const g = this.game;
    this.meter.innerHTML = `<div class="dm-bar">${LAYERS.map((l, i) => {
      const known = g.stats.layers.includes(i);
      return `<div class="dm-mark${known ? " known" : ""}" style="top:${(l.from / DEPTH) * 100}%">
        <span>${l.from * METERS_PER_TILE} m</span></div>`;
    }).join("")}<div class="dm-mark end${g.stats.deepest >= DEPTH - 1 ? " known" : ""}" style="top:100%">
        <span>${DEPTH * METERS_PER_TILE} m</span></div>${g.lost ? `<div class="dm-pin sos" style="top:${((g.lost.r - SURF) / DEPTH) * 100}%" title="SOS"><b>SOS</b></div>` : ""}${g.offer?.kind === "tip" && g.crates.some((k) => k.c === g.offer!.c && k.r === g.offer!.r) ? `<div class="dm-pin tip" style="top:${((g.offer.r - SURF) / DEPTH) * 100}%" title="Tip"><b>📦</b></div>` : ""}<div class="dm-you" data-dm-you><i></i><em></em></div></div>`;
    this.last.delete("dm");
  }

  /** Called every frame: only touches the DOM when a value changed. */
  update(dt = 0) {
    const g = this.game;
    this.map.tick(dt, !this.titleOpen);
    g.as(g.me, () => this.updateHud());
    const other = g.players.length > 1 ? (g.me === 0 ? 1 : 0) : -1;
    this.hud2.hidden = other < 0;
    if (other >= 0) g.as(other, () => this.updateHud2(other));
  }

  /**
   * The two skill bars: the key, the skill, and a bar that empties while it runs and fills up again
   * during the cooldown. A full, glowing bar means ready.
   */
  private updateSkillbar() {
    const g = this.game;
    g.skills.forEach((id, i) => {
      const el = this.skillbar.children[i] as HTMLElement;
      const set = (key: string, value: string, apply: (v: string) => void) => {
        if (this.last.get(`sb${i}${key}`) === value) return;
        this.last.set(`sb${i}${key}`, value);
        apply(value);
      };
      const key = this.padMode ? (i ? "RB" : "LB") : keyLabel(i ? keys.skill2 : keys.skill1);
      set("key", key, (v) => ($(el, ".sb-key").textContent = v));
      if (!id) {
        set("state", "empty", () => {
          el.className = "sb empty";
          $(el, ".sb-name").textContent = g.skills.some(Boolean) ? "Empty slot" : "Skill slot";
          $(el, ".sb-state").textContent = "Garage";
          ($(el, ".sb-track i") as HTMLElement).style.width = "0%";
        });
        return;
      }
      const [time, cool] = g.skillTimers(id);
      const state = time > 0 ? "on" : cool > 0 ? "cool" : "ready";
      const fill = time > 0 ? time / g.durationOf(id) : cool > 0 ? 1 - cool / g.cooldownOf(id) : 1;
      set("name", id, () => ($(el, ".sb-name").textContent = `${SKILL_INFO[id].icon} ${SKILL_INFO[id].short}`));
      set("state", state, (v) => (el.className = `sb ${v} sk-${id}`));
      set("label", time > 0 ? `${time.toFixed(1)}s` : cool > 0 ? `${Math.ceil(cool)}s` : "Ready", (v) => ($(el, ".sb-state").textContent = v));
      set("fill", `${Math.round(fill * 100)}`, (v) => (($(el, ".sb-track i") as HTMLElement).style.width = `${v}%`));
    });
  }

  /** The small HUD of the other player: depth, fuel, hull and cargo. */
  private updateHud2(i: number) {
    const g = this.game;
    const set = (key: string, value: string, prop: "text" | "width" = "text") => {
      if (this.last.get(key) === value) return;
      this.last.set(key, value);
      const el = $(this.hud2, `[data-h="${key}"]`);
      if (prop === "text") el.textContent = value;
      else el.style.width = value;
    };
    const state = this.hooks.coop.state();
    set("p2name", g.players[i].remote ? state.online?.friend ?? "Friend" : "Player 2");
    $(this.hud2, ".p2tag").textContent = `P${i + 1}`;
    set("p2depth", `${g.depth * METERS_PER_TILE} m`);
    set("p2layer", g.underground ? LAYERS[g.layer].name : "Surface");
    set("p2fuel", `${g.fuel.toFixed(1)} / ${g.tank} L`);
    set("p2fuelbar", `${(g.fuel / g.tank) * 100}%`, "width");
    set("p2hull", `${Math.max(0, Math.ceil(g.hull))}%`);
    set("p2hullbar", `${Math.max(0, g.hull / HULL.max) * 100}%`, "width");
    set("p2cargo", `${g.carried} / ${g.cargoCap}`);
  }

  private updateHud() {
    const g = this.game;
    const set2 = (key: string, value: string, apply: (v: string) => void) => {
      if (this.last.get(key) === value) return;
      this.last.set(key, value);
      apply(value);
    };
    const set = (key: string, value: string, prop: "text" | "width" = "text") => {
      if (this.last.get(key) === value) return;
      this.last.set(key, value);
      const el = $(this.hud, `[data-h="${key}"]`);
      if (prop === "text") el.textContent = value;
      else el.style.width = value;
    };
    set("mode", g.creative ? "Creative" : g.prestige ? `★${g.prestige}` : "");
    set("money", g.creative ? "€∞" : money(g.money));
    set("day", `${g.day}`);
    set("clock", `${g.nightness > 0.5 ? "☾" : "☀"} ${g.clockText}`);
    set("depth", `${g.depth * METERS_PER_TILE} m`);
    set("layer", g.underground ? LAYERS[g.layer].name : "Surface");
    set("fuel", `${g.fuel.toFixed(1)} / ${g.tank} L`);
    set("fuelbar", `${(g.fuel / g.tank) * 100}%`, "width");
    set("hull", `${Math.max(0, Math.ceil(g.hull))}%`);
    set("hullbar", `${Math.max(0, g.hull / HULL.max) * 100}%`, "width");
    set("cargo", `${g.carried} / ${g.cargoCap}`);
    set("value", g.carried ? `worth ${money(g.cargoValue())}` : "");
    const heat = g.creative || !g.underground ? 0 : g.heatRate;
    const heatEl = $(this.hud, `[data-h="heat"]`);
    heatEl.hidden = heat <= 0;
    if (heat > 0) set("heat", g.nextToLava ? `🔥 Lava! −${heat.toFixed(1)}% hull/s` : `🌡 Heat −${heat.toFixed(2)}% hull/s`);
    heatEl.classList.toggle("lava", heat > 0 && g.nextToLava);
    const boost = $(this.hud, `[data-h="boost"]`);
    const owned = g.skills.some(Boolean);
    boost.hidden = !owned;
    if (owned) {
      const timers = (id: SkillId) => g.skillTimers(id);
      const key = (i: number) => (this.padMode ? (i ? "RB" : "LB") : keyLabel(i ? keys.skill2 : keys.skill1));
      set("boost", g.skills.map((id, i) => {
        if (!id) return "";
        const [time, cool] = timers(id), name = `${SKILL_INFO[id].icon} ${SKILL_INFO[id].short}`;
        return time > 0 ? `${name} ${time.toFixed(1)}s` : cool > 0 ? `${name} in ${Math.ceil(cool)}s` : `${name} ready · ${key(i)}`;
      }).filter(Boolean).join("\n"));
      boost.classList.toggle("ready", g.skills.some((id) => id && timers(id)[1] <= 0));
    }
    this.updateSkillbar();
    // the dock: hidden on the title screen; the bag shows how full it is, Use lights up next to a shop
    this.dock.hidden = this.titleOpen;
    const fill = g.cargoCap ? Math.min(1, g.carried / g.cargoCap) : 0;
    set2("dkcargo", `${Math.round(fill * 100)}`, (v) => {
      const bar = $(this.dock, "[data-dk-cargo]");
      bar.style.width = `${v}%`;
      bar.parentElement!.classList.toggle("full", fill >= 1);
    });
    this.hud.classList.toggle("low-fuel", g.fuel < g.tank * 0.2 && !g.creative);
    this.hud.classList.toggle("low-hull", g.hull < 30 && !g.creative);
    const skillSet = g.skills.join(",");
    if (this.last.get("boostOwned") !== skillSet) {
      this.last.set("boostOwned", skillSet);
      this.refreshHint();
    }

    const pins = `${g.lost?.r ?? ""}|${g.offer?.kind === "tip" ? g.crates.length + ":" + g.offer.r : ""}`;
    if (this.last.get("pins") !== pins) {
      this.last.set("pins", pins);
      this.renderMeter();
    }
    const dm = `${g.depth}`;
    if (this.last.get("dm") !== dm) {
      this.last.set("dm", dm);
      const you = this.meter.querySelector<HTMLElement>("[data-dm-you]");
      if (you) {
        you.style.top = `${Math.min(100, (g.depth / DEPTH) * 100)}%`;
        you.querySelector("em")!.textContent = `${g.depth * METERS_PER_TILE} m`;
      }
    }

    const locals = g.players.map((_, i) => i).filter((i) => i === g.me || !g.players[i].remote);
    const key = (i: number) => {
      // player 2 on the keyboard sees the keyboard key, everyone else the button of their device
      const kb = this.hooks.coop.state().local === "Keyboard" ? i === 1 : i === 0 && !this.padMode;
      return kb ? `<kbd>${esc(keyLabel(keys.interact))}</kbd>` : PAD_KEY.a;
    };
    const text = this.isOpen() ? "" : locals.map((i) => {
      const b = g.as(i, () => g.building());
      return b ? `<span>${locals.length > 1 ? `<b class="ptag p${i + 1}">P${i + 1}</b> ` : ""}${key(i)} ${b.name}</span>` : "";
    }).filter(Boolean).join("");
    if (this.last.get("prompt") !== text) {
      this.last.set("prompt", text);
      this.prompt.innerHTML = text;
      // the dock's Use button already shows the shop; the line at the top is for phones and two players on one screen
      this.prompt.hidden = !text || (locals.length < 2 && !COARSE.matches);
      const near = this.isOpen() ? null : g.building();
      this.dock.classList.toggle("near", !!near);
      $(this.dock, "[data-dk-use]").textContent = near ? near.name.split(" ")[0] : "Use";
    }
  }

  // ---------------------------------------------------------------- panels

  private render() {
    this.game.as(this.player, () => this.renderPanel());
  }

  private renderPanel() {
    const g = this.game;
    const who = g.players.length > 1 && ["garage", "market", "fuel", "paint", "inventory", "rescue"].includes(this.kind ?? "")
      ? `<span class="ptag p${this.player + 1}">P${this.player + 1}</span>` : "";
    const head = (title: string, cash = true) =>
      `<header><h2>${who}${title}</h2>${cash ? `<span class="cash">${g.creative ? "€∞" : money(g.money)}</span>` : ""}<button class="x" data-act="close" aria-label="Close">✕</button></header>`;
    const focused = this.panel.contains(document.activeElement) ? focusKey(document.activeElement) : null;
    let html = "";
    switch (this.kind) {
      case "garage": html = head("Garage") + this.garage(); break;
      case "market": html = head("Market") + this.market(); break;
      case "fuel": html = head("Fuel Station") + this.fuel(); break;
      case "paint": html = head("Paint Shop") + this.paintShop(); break;
      case "smelter": html = head("Smelter") + this.smelter(); break;
      case "contracts": html = head("Contract Office") + this.contractOffice(); break;
      case "inventory": html = head("Inventory") + this.inventory(); break;
      case "rescue": html = `<header><h2>${this.rescueWhy === "fuel" ? "Out of fuel!" : "Your tank was destroyed!"}</h2></header>` + this.rescue(); break;
      case "menu": html = this.menu(); break;
      case "options": html = head("Options", false) + this.options(); break;
      case "highscores": html = head("Highscores", false) + this.leaderboard() + `<div class="foot"><button class="primary" data-act="back">Back</button></div>`; break;
      case "achievements": html = head("Achievements", false) + this.achievements(); break;
      case "newgame": html = head("New game", false) + this.newGame(); break;
      case "cloud": html = `<header><h2>Cloud save found</h2></header>` + this.cloudChoice(); break;
      case "coop": html = head("Co-op", false) + this.coop(); break;
      case "map": html = head("Map", false) + this.bigMap(); break;
    }
    if (this.kind !== "map") this.map.detach();
    this.panel.className = `panel is-${this.kind}`;
    this.panel.innerHTML = html;
    const big = this.panel.querySelector<HTMLCanvasElement>("canvas.bigmap");
    if (big) this.map.attach(big);
    const preview = this.panel.querySelector<HTMLCanvasElement>("canvas.preview");
    if (preview) this.drawPreview(preview);
    if (this.capture) return;
    // a controller keeps its place in the panel; otherwise the main button gets the focus
    const ctx = this.panel.querySelector<HTMLElement>(".ctx");
    if (ctx) this.keepCtxInside(ctx);
    if (ctx) ensureFocus(ctx);
    else (byFocusKey(this.panel, focused) ?? this.panel.querySelector<HTMLButtonElement>("button.primary:not(:disabled)"))?.focus();
    if (this.padMode && !ctx) ensureFocus(this.panel);
  }

  // ---------------------------------------------------------------- controller in menus

  /** Where the controller moves around: the drop menu, the open panel, or the title screen. */
  private navRoot(): HTMLElement | null {
    if (this.ctx) return this.panel.querySelector<HTMLElement>(".ctx");
    if (this.kind) return this.panel;
    if (this.titleOpen) return this.title;
    return null;
  }

  /** Called when switching between controller and keyboard/mouse. */
  setPadMode(on: boolean) {
    this.padMode = on;
    this.refreshHint();
    const root = this.navRoot();
    if (on && root) ensureFocus(root);
  }

  /** D-pad or stick in a menu: move the focus, or change a slider. Returns false when no menu is open. */
  padNav(dir: Dir): boolean {
    if (this.kind === "map" && !this.ctx) {
      this.mapPan(dir);
      return true;
    }
    const root = this.navRoot();
    if (!root) return false;
    const a = document.activeElement;
    if (a instanceof HTMLInputElement && a.type === "range" && root.contains(a) && (dir === "left" || dir === "right")) {
      if (dir === "left") a.stepDown();
      else a.stepUp();
      a.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }
    navigate(root, dir);
    return true;
  }

  /** A in a menu: press the focused button, or open the menu of the focused inventory stack. */
  padAccept() {
    if (this.kind === "map") {
      this.map.centre();
      return;
    }
    const root = this.navRoot();
    if (!root) return;
    const a = document.activeElement as HTMLElement | null;
    if (!a || !root.contains(a) || a === root) {
      ensureFocus(root);
      return;
    }
    if (a.matches(".slot.full")) this.openCtxAt(a);
    else if (a instanceof HTMLButtonElement || a.matches("[data-card]")) a.click();
  }

  /** B in a menu: back, like Esc. */
  padBack(player: number) {
    this.handleKey("escape", false, player);
  }

  private garage(): string {
    const g = this.game;
    const prism = prismarineParts(g.levels);
    const cards = UPGRADES.map((u) => {
      const lvl = g.levels[u.key];
      const maxed = lvl >= MAX_LEVEL;
      const price = maxed ? 0 : upgradePrice(u, lvl + 1);
      // one group of pips per material: 3 upgrades each, 5 for Prismarine
      let before = 0;
      const pips = TIER_NAMES.slice(1).map((n, i) => {
        const t = i + 1, from = before;
        before += TIER_STEPS[t];
        return `<span class="pipgroup${t === PRISMARINE ? " prism" : ""}" title="${n}">${Array.from({ length: TIER_STEPS[t] }, (_, s) =>
          `<i class="pip${from + s < lvl ? " on" : ""}" style="--c:${TIER_COLORS[t]}"></i>`).join("")}</span>`;
      }).join("");
      const bonus = tierOf(lvl + 1) >= PRISMARINE || tierOf(lvl) >= PRISMARINE
        ? `<div class="bonus">${prism === UPGRADES.length
            ? `Prismarine bonus active: your tank drives ${PRISMARINE_SPEED}× as fast.`
            : `Prismarine bonus: ${PRISMARINE_SPEED}× driving speed once all ${UPGRADES.length} parts are Prismarine (${prism}/${UPGRADES.length}).`}</div>` : "";
      const next = levelName(lvl + 1);
      // the drill decides which layers you can break into
      const part = ["top", "middle", "bottom"];
      const reachOf = (l: number) => { const r = drillReach(l); return `${LAYERS[r.layer].name} (${part[r.part]} part)`; };
      const opens = !maxed && reachOf(lvl + 1) !== reachOf(lvl) ? reachOf(lvl + 1) : null;
      const reach = u.key !== "drill" ? "" : `<div class="reach">Breaks rock down to <b>${reachOf(lvl)}</b>${opens ? ` · next: <b>${opens}</b>` : ""}${tierOf(lvl) >= METEORITE_DRILL ? " · and meteorite" : tierOf(lvl + 1) >= METEORITE_DRILL && !maxed ? " · next: meteorite" : ""}</div>`;
      const button = maxed
        ? `<button disabled>Maxed out</button>`
        : `<button class="buy" data-act="buy" data-key="${u.key}" ${g.money < price ? "disabled" : ""}>
             Upgrade to <b style="color:${TIER_COLORS[tierOf(lvl + 1)]}">${next}</b><span>${money(price)}</span></button>`;
      return `<div class="card">
        <div class="card-top"><h3>${u.name}</h3><span class="tier" style="--c:${TIER_COLORS[tierOf(lvl)]}">${levelName(lvl)}</span></div>
        <p>${u.blurb}</p>
        <div class="pips">${pips}</div>
        <div class="stat">${u.stat(lvl)}${maxed ? "" : ` <span class="arrow">→</span> <b>${u.stat(lvl + 1)}</b>`}</div>
        ${reach}${bonus}${button}
      </div>`;
    }).join("");
    const cost = g.repairCost();
    const repair = `<div class="card repair">
        <div class="card-top"><h3>Repair</h3><span class="tier" style="--c:${g.hull < 30 ? "#ff4d4d" : "#4caf50"}">Hull ${Math.ceil(g.hull)}%</span></div>
        <p>Underground your tank slowly wears down, faster the deeper you go. At 0% it is destroyed.</p>${this.offerNote("garage")}
        <button class="primary" data-act="repair" ${cost === 0 || g.money <= 0 ? "disabled" : ""}>
          ${cost === 0 ? "Fully repaired" : g.money >= cost ? `Repair · ${money(cost)}` : `Repair what you can afford · ${money(g.money)}`}</button>
      </div>`;
    // every skill: what it does, buy it once, then put it in slot 1 or 2
    const keyOf = (i: number) => `<kbd>${esc(keyLabel(i ? keys.skill2 : keys.skill1))}</kbd>/<kbd class="pb">${i ? "RB" : "LB"}</kbd>`;
    const skillCard = (id: SkillId, color: string, price: number, buyAct: string, text: string) => {
      const owned = g.ownsSkill(id), slot = g.skills.indexOf(id), lv = g.skillLevel[id];
      const top = `<div class="card-top"><h3><i class="sicon">${SKILL_INFO[id].icon}</i>${SKILL_INFO[id].name}</h3>
        <span class="tier" style="--c:${color}">${slot >= 0 ? `Active · Slot ${slot + 1}` : owned ? `Level ${lv}` : "Skill"}</span></div><p>${text}</p>`;
      if (!owned) {
        return `<div class="card skill">${top}
          <button class="buy" data-act="${buyAct}" ${g.money < price ? "disabled" : ""}>Buy skill<span>${money(price)}</span></button></div>`;
      }
      // three upgrade levels, each a shorter cooldown
      const up = g.skillUpgradePrice(id), cut = SKILL_UPGRADE.cut;
      const lvPips = Array.from({ length: MAX_SKILL_LEVEL }, (_, k) => `<i class="pip${k < lv ? " on" : ""}" style="--c:${color}"></i>`).join("");
      // the water cannon gets a block more per level, the others a shorter cooldown
      const gain = id === "water" ? (n: number) => `${WATER.blocks + n} blocks` : (n: number) => `${g.cooldownOf(id) - (cut[n] - cut[lv])} s cooldown`;
      const upgrade = `<div class="skup"><span class="sklv" title="Level ${lv} of ${MAX_SKILL_LEVEL}">${lvPips}</span>${up === null
        ? `<button disabled>Fully upgraded · ${gain(lv)}</button>`
        : `<button class="buy" data-act="skillup" data-skill="${id}" ${g.money < up ? "disabled" : ""}>Level ${lv + 1} · ${gain(lv + 1)}<span>${money(up)}</span></button>`}</div>`;
      if (slot >= 0) return `<div class="card skill active" style="--c:${color}">${top}<div class="pickhint">Active in slot ${slot + 1}</div>${upgrade}</div>`;
      if (this.swapSkill === id) {
        // both slots are taken: which skill does it replace?
        const choices = g.skills.map((cur, i) => `<button data-act="swapskill" data-slot="${i}">
          Slot ${i + 1}: ${cur ? `${SKILL_INFO[cur].icon} ${SKILL_INFO[cur].short}` : "empty"}</button>`).join("");
        return `<div class="card skill asking" style="--c:${color}">${top}
          <div class="pickhint">Swap for which skill?</div><div class="slotrow">${choices}</div>
          <button class="ghost" data-act="swapcancel">Cancel</button>${upgrade}</div>`;
      }
      // click the card to make the skill active (the upgrade button inside does its own thing)
      return `<div class="card skill pick" data-card data-nav tabindex="0" role="button" data-act="pickskill" data-skill="${id}" style="--c:${color}">${top}
        <div class="pickhint">Click to make active</div>${upgrade}</div>`;
    };
    const slotLine = `<div class="card slots-now"><h3>Your skill slots</h3>${g.skills.map((id, i) =>
      `<div class="slotnow"><b>Slot ${i + 1}</b> ${keyOf(i)} <span>${id ? `<i class="sicon">${SKILL_INFO[id].icon}</i>${SKILL_INFO[id].name}` : "empty"}</span></div>`).join("")}
      <p class="hint">You can have two skills ready at a time. Click a skill you own to make it active.</p></div>`;
    const skills = slotLine
      + skillCard("boost", "#ff8a1e", BOOST.price, "boost", `Drive twice as fast for ${BOOST.duration} s, once every ${g.cooldownOf("boost")} s. Uses ${BOOST.fuel}× fuel while it burns.`)
      + skillCard("scanner", "#3fd6c4", SCANNER.price, "buyscan", `A sonar pulse: for ${SCANNER.duration} s you see ores, gems, gas pockets and lava up to ${SCANNER.radius} tiles away, even in the dark. Once every ${g.cooldownOf("scanner")} s.`)
      + skillCard("water", "#3fa9ff", WATER.price, "buywater", `Sprays the nearest lava within ${WATER.reach} tiles: ${g.waterBlocks} lava block${g.waterBlocks > 1 ? "s" : ""} cool${g.waterBlocks > 1 ? "" : "s"} into open space, once every ${WATER.cooldown} s. Every upgrade cools one more block. (Not the lava floor at the bottom.)`)
      + skillCard("overdrive", "#ffd21f", OVERDRIVE.price, "buyover", `Your drill runs ${OVERDRIVE.power}× as fast for ${OVERDRIVE.duration} s, once every ${g.cooldownOf("overdrive")} s. Drilling burns ${OVERDRIVE.fuel}× fuel while it's on.`);
    const tab = this.garageTab;
    const tabs = (["upgrades", "skills"] as const).map((t) =>
      `<button class="tab${t === tab ? " on" : ""}" data-act="gtab" data-tab="${t}">${t === "upgrades" ? "Upgrades" : "Skills"}</button>`).join("");
    // New Game+: shown once every part is Prismarine (only the host decides in an online game)
    const next = g.prestige + 1;
    const prestige = g.canPrestige && g.me === 0 ? `<div class="card prestige">
        <div class="card-top"><h3>★ Prestige</h3><span class="tier" style="--c:#ffd21f">New Game+</span></div>
        <p>Every part is Prismarine! Start over in a brand new mine as <b>★${next}</b>: everything you earn is worth <b>+${next * 10}%</b>
        for good. Your money, upgrades, skills and items start over; your paint colours stay.</p>
        <button class="buy ${this.confirmPrestige ? "danger" : ""}" data-act="prestige">${this.confirmPrestige ? "Sure? This starts a new mine" : `Prestige to ★${next}`}</button>
      </div>` : "";
    return `<nav class="tabs" role="tablist">${tabs}</nav>
      <div class="garage"><div class="show"><canvas class="preview"></canvas>${repair}</div>
      <div class="cards">${tab === "upgrades" ? prestige + cards : skills}</div></div>`;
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
      ...game.levels, angle: 0, top: false, paint: game.shadow ? SHADOW_PAINT : game.paint, sticker: game.sticker, spin: 0.3, track: 0,
      fill: game.carried / game.cargoCap, fillColors: game.cargoColors(), fuel: game.fuel / game.tank,
    });
  }

  private market(): string {
    const g = this.game;
    const tab = this.marketTab;
    const names = { buy: "Buy", sell: "Sell", teleports: "Teleports" } as const;
    const tabs = (["buy", "sell", "teleports"] as const).map((t) =>
      `<button class="tab${t === tab ? " on" : ""}" data-act="mtab" data-tab="${t}">${names[t]}</button>`).join("");
    let body = "";
    if (tab === "sell") {
      const counts = g.counts().filter(([id]) => ITEMS[id].kind !== "tool");
      const total = g.cargoValue();
      body = counts.length
        ? `<p class="lead">Rock for a few coins, ore and gems for real money.</p>
          <table class="items"><tbody>${counts.map(([id, n]) => {
            const def = ITEMS[id];
            return `<tr><td><i class="icon" style="background-image:url(${itemIcon(id)})"></i></td>
              <td class="name ${def.kind}">${def.name}</td><td class="num">× ${n}</td><td class="num dim">${money(def.value)} each</td>
              <td class="acts"><button data-act="sell" data-id="${id}">Sell · ${money(n * def.value)}</button></td></tr>`;
          }).join("")}</tbody></table>
          <div class="foot"><button class="primary" data-act="sellall" ${total ? "" : "disabled"}>Sell everything · ${money(total)}</button></div>`
        : `<p class="empty">Nothing to sell. Go dig something up!</p>`;
    } else if (tab === "buy") {
      const full = g.carried >= g.cargoCap;
      const row = (icon: string, name: string, info: string, button: string, have = "") =>
        `<div class="buyrow">${icon}<div><b>${name}${have}</b><small>${info}</small></div>${button}</div>`;
      const tools = (Object.keys(TOOL_PRICE) as ToolId[]).map((id) => {
        const n = g.count(id), price = g.toolPrice(id);
        return row(`<i class="icon" style="background-image:url(${itemIcon(id)})"></i>`, ITEMS[id].name, TOOL_INFO[id],
          `<button data-act="tool" data-id="${id}" ${g.money < price || full ? "disabled" : ""}>${full ? "Cargo full" : money(price)}</button>`,
          n ? ` <span class="have">× ${n}</span>` : "");
      }).join("");
      const ledPrice = g.ledPrice();
      const gear = row(`<i class="icon led"></i>`, `LED Light${g.led ? ` · level ${g.led}/${MAX_LED}` : ""}`,
        `A brighter headlight in ${MAX_LED} levels: every level you see further and it's less dark underground.`,
        ledPrice === null ? `<button disabled>Fully upgraded</button>`
          : `<button data-act="led" ${g.money < ledPrice ? "disabled" : ""}>${g.led ? `Level ${g.led + 1} · ` : ""}${money(ledPrice)}</button>`)
        + row(`<i class="icon towi">⛓</i>`, "Tow Cable", "Co-op: stand next to a teammate who ran out of fuel and press Use to pull them up to the surface. Towing burns more fuel.",
          g.towCable ? `<button disabled>Owned</button>` : `<button data-act="towcable" ${g.money < TOW_CABLE.price ? "disabled" : ""}>${money(TOW_CABLE.price)}</button>`);
      const molePrice = g.molePrice();
      const mole = row(`<i class="icon molei">🐾</i>`, `Mole${g.mole ? ` · level ${g.mole}/${MOLE.prices.length}` : ""}`,
        g.mole ? `Rides on your tank and points at what it smells within ${MOLE.range[g.mole - 1]} blocks: ${["fossil stones and crates", "also gems", "also rich ore"].slice(0, g.mole).join(", ")}.${molePrice !== null ? ` Next level: ${MOLE.range[g.mole]} blocks, ${["", "also gems", "also rich ore"][g.mole]}.` : ""}`
          : `A little friend on your tank: it smells fossil stones and crates within ${MOLE.range[0]} blocks and points the way. Train it to smell gems and rich ore.`,
        molePrice === null ? `<button disabled>Fully trained</button>` : `<button data-act="mole" ${g.money < molePrice ? "disabled" : ""}>${g.mole ? `Level ${g.mole + 1} · ` : ""}${money(molePrice)}</button>`);
      body = `${this.offerNote("market")}<h3 class="sub">Items</h3>${full ? `<p class="hint">Your cargo hold is full: sell something first.</p>` : ""}${tools}<h3 class="sub">Equipment</h3>${gear}${mole}`;
    } else {
      const known = LAYERS.map((l, i) => ({ l, i })).filter(({ i }) => i > 0 && g.checkpoints[i]);
      const left = LAYERS.length - 1 - known.length;
      const layers = known.map(({ l, i }) => {
        const fee = g.teleportFee(i);
        return `<div class="buyrow tp"><i class="icon tpi">${l.from * METERS_PER_TILE}</i>
          <div><b>${l.name}</b><small>Back to the spot where you first reached ${l.from * METERS_PER_TILE} m.</small></div>
          <button data-act="tp" data-layer="${i}" ${g.money < fee ? "disabled" : ""}>${money(fee)}</button></div>`;
      }).join("");
      const beacons = g.beacons.map(([, r], i) => `<div class="buyrow tp"><i class="icon tpi beacon">${(r - SURF) * METERS_PER_TILE}</i>
          <div><b>Lift beacon ${i + 1}</b><small>Your own beacon at ${(r - SURF) * METERS_PER_TILE} m.</small></div>
          <button data-act="tpb" data-i="${i}" ${g.money < g.beaconFee(i) ? "disabled" : ""}>${money(g.beaconFee(i))}</button>
          <button class="ghost rm" data-act="rmbeacon" data-i="${i}" title="Take this beacon away" ${g.money < BEACON_REMOVE ? "disabled" : ""}>Remove · ${money(BEACON_REMOVE)}</button></div>`).join("");
      body = `<h3 class="sub">Layers</h3>${layers || `<p class="hint">Reach 500 m to unlock your first teleport.</p>`}
        ${left && known.length ? `<p class="hint">${left} more layer${left > 1 ? "s" : ""} to discover.</p>` : ""}
        <h3 class="sub">Lift beacons</h3>${beacons || `<p class="hint">Buy a Lift Beacon and use it underground to make your own teleport point.</p>`}`;
    }
    return `<nav class="tabs" role="tablist">${tabs}</nav><div class="market">${body}</div>`;
  }

  /** The big map: the mine as far as you've seen it, with buttons to zoom and to find your tank again. */
  private bigMap(): string {
    const pad = this.padMode;
    const help = pad
      ? `Stick moves · <kbd class="pb">LB</kbd> <kbd class="pb">RB</kbd> zoom · ${PAD_KEY.a} your tank · ${PAD_KEY.b} close`
      : matchMedia("(pointer: coarse)").matches ? "Pinch to zoom · drag to move"
      : `Scroll or pinch to zoom · drag or ${esc(keyLabel(keys.up))}${esc(keyLabel(keys.left))}${esc(keyLabel(keys.down))}${esc(keyLabel(keys.right))} to move · ${esc(keyLabel(keys.map))} to close`;
    return `<div class="mapwrap"><canvas class="bigmap" aria-label="Map of the mine"></canvas>
        <div class="mapzoom"><button data-act="map-in" aria-label="Zoom in">+</button><button data-act="map-out" aria-label="Zoom out">−</button></div></div>
      <div class="mapfoot">
        <div class="legend"><span><i style="background:#ffd21f"></i>You</span><span><i class="dia"></i>Lift beacon</span><span><i style="background:#b48cff"></i>Teleport</span><span><i class="sq"></i>Crate</span><span><i style="background:#ff6a1a"></i>Lava</span></div>
        <div class="mapbtns"><button data-act="map-all">Whole mine</button><button class="primary" data-act="map-me">My tank</button></div>
      </div>
      <p class="hint">${help}. You see what you've been near; the rest of the mine stays dark.</p>`;
  }

  /** Moves the big map one step in a direction. */
  private mapPan(d: Dir) {
    this.map.pan(d === "left" ? -1 : d === "right" ? 1 : 0, d === "up" ? -1 : d === "down" ? 1 : 0);
  }

  /** LB / RB on a controller: the previous or next tab of the market or the garage. */
  padShoulder(step: number) {
    const next = <T,>(order: readonly T[], cur: T) => order[(order.indexOf(cur) + step + order.length) % order.length];
    if (this.kind === "market") this.marketTab = next(["buy", "sell", "teleports"] as const, this.marketTab);
    else if (this.kind === "garage") this.garageTab = next(["upgrades", "skills"] as const, this.garageTab);
    else if (this.kind === "options" && !this.capture) this.optionsTab = next(OPTION_TABS, this.optionsTab);
    else if (this.kind === "map") return this.map.zoomAt(step > 0 ? 1.25 : 0.8);
    else return;
    this.render();
  }

  private fuel(): string {
    const g = this.game;
    const cost = g.refuelCost();
    return `<div class="gauge"><div class="track big"><i style="width:${(g.fuel / g.tank) * 100}%"></i></div>
        <p>${g.fuel.toFixed(1)} / ${g.tank} L · ${money(g.fuelPrice)} per litre</p></div>${this.offerNote("fuel")}
      <p class="lead">You only burn fuel underground: driving, going up and drilling.</p>
      <div class="foot"><button class="primary" data-act="refuel" ${cost === 0 || g.money <= 0 ? "disabled" : ""}>
        ${cost === 0 ? "Tank is full" : g.money >= cost ? `Fill up · ${money(cost)}` : `Buy what you can afford · ${money(g.money)}`}</button></div>`;
  }

  /** A line about today's discount from a resident, at the shop it's for. */
  private offerNote(shop: "fuel" | "garage" | "market"): string {
    const o = this.game.offer;
    return o && o.kind === shop && o.day === this.game.day ? `<p class="offer">☀ ${esc(o.by)}: ${Math.round(o.pct * 100)}% off ${SHOP_NAMES[shop]} today!</p>` : "";
  }

  /** The contract office: orders to deliver before they run out, for more than the market pays. */
  private contractOffice(): string {
    const g = this.game;
    const rows = g.contracts.map((c, i) => {
      const def = ITEMS[c.item], have = g.count(c.item), left = c.until - g.day;
      const when = left <= 0 ? "Last day today" : left === 1 ? "Until tomorrow" : `${left} more days`;
      return `<div class="buyrow contract"><i class="icon" style="background-image:url(${itemIcon(c.item)})"></i>
        <div><b>Deliver ${c.n}× ${def.name}</b><small>${when} · you have ${have} / ${c.n} · the market pays ${money(c.n * def.value)}</small></div>
        <button class="${have >= c.n ? "primary" : ""}" data-act="deliver" data-i="${i}" ${have >= c.n ? "" : "disabled"}>${money(Math.round(c.reward * g.moneyMult))}</button></div>`;
    }).join("");
    return `<div class="market"><p class="lead">Deliver what they ask before the time runs out: they pay more than the market. New contracts are pinned up every morning.</p>
      ${rows || `<p class="empty">No contracts right now. Come back tomorrow morning.</p>`}${this.townList()}</div>`;
  }

  /** The miners you rescued, and who's trapped right now. */
  private townList(): string {
    const g = this.game;
    const lost = g.lost ? `<p class="sos">📡 SOS: ${esc(g.lost.name)} is trapped at ${(g.lost.r - SURF) * METERS_PER_TILE} m${g.lost.carriedBy !== null ? " (on your tow cable!)" : ". Dig there and pull them up with a Tow Cable."}</p>` : "";
    const folk = g.residents.map((r) => `<li><b>${esc(r.name)}</b><small>rescued at ${r.from * METERS_PER_TILE} m</small></li>`).join("");
    return `<h3 class="sub">Town</h3>${lost}${folk ? `<ul class="folk">${folk}</ul><p class="hint">Now and then a resident gives you a discount or a tip in the morning.</p>`
      : `<p class="hint">Rescue trapped miners (an SOS shows on your depth meter) and they come to live in town.</p>`}`;
  }

  /** The smelter: five ores and a coal make a bar that's worth more than the ore. */
  private smelter(): string {
    const g = this.game, coal = g.count("coal");
    const rows = BARS.map(({ ore, bar }) => {
      const have = g.count(ore), can = g.canSmelt(bar), b = ITEMS[bar], o = ITEMS[ore];
      return `<div class="buyrow smelt"><i class="icon" style="background-image:url(${itemIcon(bar)})"></i>
        <div><b>${b.name} · ${money(b.value)}</b><small>${SMELT.ore} ${o.name} (${money(SMELT.ore * o.value)}) + ${SMELT.coal} Coal · you have ${have} ${o.name.toLowerCase()}</small></div>
        <button data-act="smelt" data-bar="${bar}" data-n="1" ${can ? "" : "disabled"}>Smelt 1</button>
        <button class="${can > 1 ? "primary" : ""}" data-act="smelt" data-bar="${bar}" data-n="${can}" ${can > 1 ? "" : "disabled"}>All (${can})</button></div>`;
    }).join("");
    return `<div class="market"><p class="lead">Melt ${SMELT.ore} ore and ${SMELT.coal} coal into a bar worth ${SMELT.bonus}× the ore. Contracts sometimes ask for bars too.
      You have <b>${coal}</b> coal.</p>${rows}</div>`;
  }

  private paintShop(): string {
    const g = this.game;
    const rows = PAINT_PARTS.map((part) => {
      const current = g.paint[part.key];
      const swatches = [`<button class="sw default${current ? "" : " on"}" data-act="paint" data-part="${part.key}" data-paint="" title="Upgrade colour">⟲</button>`]
        .concat(PAINTS.map((p) => {
          const owned = g.paints.includes(p.id);
          return `<button class="sw${current === p.color ? " on" : ""}${owned ? "" : " locked"}" style="--c:${p.color}" data-act="paint" data-part="${part.key}" data-paint="${p.id}"
            title="${p.name}${owned ? "" : p.boss ? " · beat the Magma Worm" : ` · ${money(p.price)}`}">${owned ? "" : "🔒"}</button>`;
        })).join("");
      return `<div class="paintrow"><b>${part.name}</b><div class="swatches">${swatches}</div></div>`;
    }).join("");
    const locked = PAINTS.filter((p) => !g.paints.includes(p.id) && !p.boss);
    const shop = locked.length
      ? `<div class="paintbuy">${locked.map((p) => `<button data-act="buypaint" data-paint="${p.id}" ${g.money < p.price ? "disabled" : ""}>
          <i style="--c:${p.color}"></i>${p.name}<span>${money(p.price)}</span></button>`).join("")}</div>`
      : `<p class="lead">You own every colour.</p>`;
    return `<div class="paintshop"><div class="show"><canvas class="preview"></canvas>
        <p class="hint">Pick a colour per part. ⟲ puts back the colour of the part's upgrade.</p></div>
        <div>${rows}<h3 class="sub">Unlock colours</h3>${shop}${this.looks()}</div></div>`;
  }

  /** Paint shop: stickers for the hull and horns. */
  private looks(): string {
    const g = this.game;
    const stickers = [`<button class="look${g.sticker ? "" : " on"}" data-act="sticker" data-id="">None</button>`]
      .concat(STICKERS.map((s) => g.stickers.includes(s.id)
        ? `<button class="look${g.sticker === s.id ? " on" : ""}" data-act="sticker" data-id="${s.id}">${s.name}</button>`
        : `<button class="look locked" data-act="buysticker" data-id="${s.id}" ${g.money < s.price ? "disabled" : ""}>${s.name}<span>${money(s.price)}</span></button>`)).join("");
    const horns = HORNS.map((h) => g.horns.includes(h.id)
      ? `<button class="look${g.horn === h.id ? " on" : ""}" data-act="horn" data-id="${h.id}">${h.name}</button>`
      : `<button class="look locked" data-act="buyhorn" data-id="${h.id}" ${g.money < h.price ? "disabled" : ""}>${h.name}<span>${money(h.price)}</span></button>`).join("");
    const sweep = g.swept ? `<h3 class="sub">Clean Sweep</h3><div class="looks">
        <button class="look${g.shadow ? " on" : ""}" data-act="shadow">Shadow skin · ${g.shadow ? "on" : "off"}</button>
        <button class="look${g.crown ? " on" : ""}" data-act="crown">Crown · ${g.crown ? "on" : "off"}</button></div>` : "";
    return `${sweep}<h3 class="sub">Sticker</h3><div class="looks">${stickers}</div>
      <h3 class="sub">Horn <small>(${esc(keyLabel(keys.horn))} or Y)</small></h3><div class="looks">${horns}</div>${g.mole ? `
      ${g.allDone ? `<h3 class="sub">Mole's pickaxe</h3><div class="looks"><button class="look${g.pickaxe ? " on" : ""}" data-act="pickaxe">Pickaxe · ${g.pickaxe ? "on" : "off"}</button></div>` : ""}
      <h3 class="sub">Mole hat</h3><div class="looks">${[`<button class="look${g.moleHat ? "" : " on"}" data-act="molehat" data-id="">None</button>`]
        .concat(MOLE_HATS.filter((h) => !h.reward || g.moleHats.includes(h.id)).map((h) => g.moleHats.includes(h.id)
          ? `<button class="look${g.moleHat === h.id ? " on" : ""}" data-act="molehat" data-id="${h.id}">${h.name}</button>`
          : `<button class="look locked" data-act="buymolehat" data-id="${h.id}" ${g.money < h.price ? "disabled" : ""}>${h.name}<span>${money(h.price)}</span></button>`)).join("")}</div>` : ""}`;
  }

  private inventory(): string {
    const g = this.game;
    const slots = g.slots.map((st, i) => {
      if (!st) return `<div class="slot" data-i="${i}"></div>`;
      const def = ITEMS[st.id];
      return `<div class="slot full ${def.kind}" data-i="${i}" data-nav tabindex="-1" title="${def.name}${def.kind === "tool" ? " · right-click → Use" : ` · ${money(def.value)} each`}">
        <i class="ico" style="background-image:url(${itemIcon(st.id)})"></i><span>${def.name}</span>${st.n > 1 ? `<b class="n">${st.n}</b>` : ""}</div>`;
    }).join("");
    return `<p class="lead"><b>${g.carried} / ${g.cargoCap}</b> items carried · worth <b class="worth">${money(g.cargoValue())}</b></p>
      <div class="slots">${slots}</div>
      <p class="hint">${matchMedia("(pointer: coarse)").matches
        ? "Tap a stack to use or drop it · drag it to another slot to sort."
        : "Drag a stack to another slot to sort · drag it out of the grid to drop it all · right-click to use or drop."}</p>
      ${this.ctxHtml()}`;
  }

  private rescue(): string {
    const g = this.game;
    if (this.rescueWhy === "hull")
      return `<p class="lead">Your hull hit 0% and the tank blew up. Your cargo is in a crate where it happened: drive back over it to pick it up. You get a new hull at the garage.</p>
      <div class="foot"><button class="primary danger" data-act="respawn">Respawn at the garage</button></div>`;
    const cans = g.count("jerrycan");
    return `<p class="lead">The fuel drums are empty and the tank won't move.${cans ? " You still have a jerrycan!" : ""} A tow truck can pull you back to the garage; your cargo stays behind in a crate.</p>
      <div class="foot">${cans ? `<button class="primary" data-act="usecan">Use a jerrycan (${cans})</button>` : ""}
        <button class="${cans ? "" : "primary "}danger" data-act="tow">Call the tow truck · ${money(g.towFee())}</button>
        ${g.players.length > 1 ? `<button data-act="waittow">${g.towCable ? "Wait for a tow from your teammate" : "Wait for your teammate"}</button>` : ""}</div>
      ${g.players.length > 1 ? `<p class="hint">${g.towCable ? "Your teammate can pull you up with the tow cable: they stand next to you and press Use." : "With a tow cable from the Market your teammate can pull you up."} Press Use to open this screen again.</p>` : ""}`;
  }

  private menu(): string {
    return `<div class="pause-head"><div class="p-dsc">[DSC]<span>_</span></div><h2>Paused</h2><button class="x" data-act="close" aria-label="Close">✕</button></div>
      <div class="stack">
        <button data-act="title">Main menu</button>
        <button class="primary" data-act="close">Resume</button>
        <button data-act="save" ${this.game.me ? "disabled" : ""}>${this.game.me ? "The host saves this game" : "Save game"}</button>
        <button data-act="coop">Co-op</button>
        <button data-act="achievements">Achievements</button>
        <button data-act="highscores">Highscores</button>
        <button data-act="options">Options</button>
      </div>`;
  }

  private options(): string {
    const tab = this.optionsTab;
    const names = { display: "Display", sound: "Sound", keyboard: "Keyboard", controller: "Controller", account: "Account" } as const;
    const tabs = OPTION_TABS.map((t) => `<button class="tab${t === tab ? " on" : ""}" data-act="otab" data-tab="${t}">${names[t]}</button>`).join("");
    const slider = (label: string, attr: string, min: number, max: number, step: number, value: number) =>
      `<label class="slider"><span>${label}</span>
        <input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-${attr}>
        <b data-${attr}-label>${value}%</b></label>`;
    let body = "";
    if (tab === "display") {
      body = slider("Zoom", "zoom", ZOOM.min * 100, ZOOM.max * 100, ZOOM.step * 100, Math.round(settings.zoom * 100))
        + slider("UI scale", "ui", UI_SCALE.min * 100, UI_SCALE.max * 100, UI_SCALE.step * 100, Math.round(settings.ui * 100))
        + `<div class="slider"><span>Minimap</span>
          <div class="seg"><button class="${settings.minimap ? "on" : ""}" data-act="minimap" data-on="1">On</button><button class="${settings.minimap ? "" : "on"}" data-act="minimap" data-on="0">Off</button></div>
          <b></b></div>
        <div class="slider"><span>Graphics</span>
          <div class="seg"><button class="${settings.low ? "" : "on"}" data-act="gfx" data-low="0">High</button><button class="${settings.low ? "on" : ""}" data-act="gfx" data-low="1">Low</button></div>
          <b></b></div>
        <p class="hint">Low is for slower PCs and phones: fewer pixels and a simpler sky.</p>`;
    } else if (tab === "sound") {
      body = slider("Music", "music", 0, 100, 5, Math.round(settings.music * 100))
        + slider("Engine", "engine", 0, 100, 5, Math.round(settings.engine * 100))
        + slider("Horn", "horn", 0, 100, 5, Math.round(settings.horn * 100))
        + `<p class="hint">Music is the background tune; Engine is your tank's motor and drill; Horn is your tank's horn (and your friend's).</p>`;
    } else if (tab === "keyboard") {
      // two columns of keys, so this tab is as tall as the others
      const rows = ACTIONS.map((a) => `<div class="bindrow"><span>${a.label}</span>
          <button class="bind${this.capture === a.key ? " waiting" : ""}" data-act="bind" data-a="${a.key}">
            ${this.capture === a.key ? "Press a key…" : esc(keyLabel(keys[a.key]))}</button></div>`).join("");
      body = `<div class="bindgrid">${rows}<div class="bindrow"><span>Menu</span><button class="bind" disabled>Esc</button></div></div>
        <p class="hint">Click a key to change it, then press the new key. Esc cancels. Drill by driving into rock; arrow keys also drive, unless you bind them to something else.</p>
        <div class="row-left"><button class="ghost" data-act="resetkeys">Reset to defaults</button></div>`;
    } else if (tab === "controller") {
      body = `<table class="binds pad-binds"><tbody>
          <tr><td>Drive &amp; drill</td><td class="dim">Left stick or d-pad</td></tr>
          <tr><td>Use</td><td>${PAD_KEY.a}</td></tr>
          <tr><td>Open inventory</td><td>${PAD_KEY.x} <span class="dim">or View</span></td></tr>
          <tr><td>Skill slot 1 · 2</td><td><kbd class="pb">LB</kbd> · <kbd class="pb">RB</kbd></td></tr>
          <tr><td>Menu</td><td>${PAD_KEY.start}</td></tr>
          <tr><td>In menus</td><td class="dim">D-pad moves · ${PAD_KEY.a} selects · ${PAD_KEY.b} back · LB / RB tabs</td></tr>
        </tbody></table>
        <p class="hint">Any controller works (Xbox, PlayStation, Switch Pro, …). Two players on one computer: see Co-op in the menu.</p>`;
    } else {
      // the account sits in the middle of the tab
      body = `<div class="acc-center"><p class="hint">Sign in to save your game in the cloud and carry on on any device. Without internet it saves on this device and uploads later.</p>
        <div class="acc-row">${this.accountHtml()}</div></div>`;
    }
    return `<nav class="tabs" role="tablist">${tabs}</nav><div class="opts">${body}</div>
      <div class="foot"><button class="primary" data-act="back">Back</button></div>`;
  }

  /** The leaderboard as last loaded, and whether it is loading. */
  private board: ScoreRow[] | null | undefined;
  private boardLoading = false;

  /**
   * The Highscores tab: the best earnings of all players (sales, contracts and crates; achievement money doesn't
   * count), with you highlighted, and your own best run on this device.
   */
  private leaderboard(): string {
    if (this.board === undefined && !this.boardLoading) {
      this.boardLoading = true;
      void this.hooks.leaderboard().then((rows) => {
        this.board = rows;
        this.boardLoading = false;
        if (this.kind === "highscores") this.render();
      });
    }
    const best = loadHighscores().earned, me = this.hooks.myUid();
    const rows = this.board;
    const list = rows === undefined ? `<p class="hint">Loading the highscores…</p>`
      : rows === null ? `<p class="hint">Couldn't load the highscores. Are you online?</p>`
      : !rows.length ? `<p class="hint">Nobody is on the list yet. Be the first!</p>`
      : `<ol class="board">${rows.map((r, i) => `<li class="${r.uid === me ? "me" : ""}${i < 3 ? ` top top${i + 1}` : ""}">
          <span class="rank">${i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1}</span><b>${esc(r.name)}${r.uid === me ? " (you)" : ""}</b><span class="score">${money(r.score)}</span></li>`).join("")}</ol>`;
    return `<div class="board-head"><span>Earned in one run: selling, contracts and crates (achievements don't count).</span>
        <b>Your best: ${money(best)}</b></div>${list}
      <p class="hint">${me ? "Your best run goes on the list when your game saves to the cloud." : "Sign in with Google (Options → Account) to put your best run on the list."}</p>`;
  }

  private achievements(): string {
    const g = this.game;
    const hs = loadHighscores();
    const card = (a: AchievementDef) => {
      const v = a.value(g.stats, g.daysAlive), n = g.achieved[a.id] ?? 0, done = n >= a.tiers.length;
      const next = a.tiers[Math.min(n, a.tiers.length - 1)];
      const fmt = (x: number) => (a.money ? money(x) : Number.isInteger(x) ? x.toLocaleString("en-US") : x.toFixed(1));
      const stars = a.tiers.map((_, i) => `<i class="${i < n ? "on" : ""}">★</i>`).join("");
      // what the next tier pays (prestige included)
      const pays = done ? 0 : rewardOf(a, n + 1);
      const reward = done ? "" : pays ? `<em class="reward">Reward ${money(Math.round(pays * g.moneyMult))}</em>` : `<em class="reward none">No reward for tier I</em>`;
      // fossils and relics show their picture once found, a silhouette before
      const pic = a.item ? `<i class="relic${n ? "" : " unknown"}" style="background-image:url(${itemIcon(a.item)})"></i>` : "";
      const secret = a.hidden && !n;
      const name = (a.item || a.hidden) && !n ? "???" : a.name;
      return `<div class="ach${done ? " done" : n ? " part" : ""}${a.item ? " has-pic" : ""}">${pic}<div class="ach-top"><b>${name}</b><span class="stars">${stars}</span></div>
        <small>${secret ? "Hidden achievement" : done ? `Complete · ${a.hidden ? a.unit : `${fmt(v)} ${a.money ? "" : a.unit}`}` : `${fmt(Math.min(v, next))} / ${fmt(next)} ${a.unit}`}</small>
        ${secret ? "" : `<div class="track"><i style="width:${done ? 100 : Math.min(100, (v / next) * 100)}%"></i></div>${reward}`}</div>`;
    };
    const group = (id: AchievementDef["group"], title: string) =>
      `<h3 class="sub">${title}</h3><div class="achs">${ACHIEVEMENTS.filter((a) => a.group === id).map(card).join("")}</div>`;
    return `<div class="scores"><div><small>Deepest</small><b>${hs.deepest.toLocaleString("en-US")} m</b></div>
        <div><small>Most earned</small><b>${money(hs.earned)}</b></div><div><small>Longest run</small><b>${hs.days} days</b></div>
        <div><small>Most ores</small><b>${hs.ores.toLocaleString("en-US")}</b></div></div>
      <p class="hint">${g.creative ? "This is a creative run: it doesn't earn achievements or high scores." : "Achievements count for this run; high scores are your best sandbox runs."}</p>
      ${group("general", "General")}${group("explorer", "Explorer")}${group("relics", "Fossils &amp; relics")}${group("collector", "Collector")}
      <div class="foot"><button class="primary" data-act="menu">Back</button></div>`;
  }

  private coop(): string {
    const st = this.hooks.coop.state();
    const g = this.game;
    let local: string;
    if (st.online) local = `<p class="hint">You're playing online. Leave the online game to play with two on this computer.</p>`;
    else if (st.local) {
      local = `<p class="lead">Player 2 plays with <b>${esc(st.local)}</b>. The screen splits in two when you drive far apart.</p>
        <div class="row"><button class="danger" data-act="coop-remove">Remove player 2</button></div>`;
    } else if (st.waiting) {
      local = `<p class="lead wait">Player 2: press ${PAD_KEY.a} on your controller, or <kbd>Enter</kbd> on the keyboard.</p>
        <p class="hint">Player 1 keeps all the other controls.</p>
        <div class="row"><button data-act="coop-cancel">Cancel</button></div>`;
    } else {
      local = `<p class="hint">Play together on this computer: one with a controller, the other with the keyboard or a second controller. Money and upgrades are shared, everyone has their own tank.</p>
        <div class="row"><button class="primary" data-act="coop-local">Add player 2</button></div>`;
    }
    let online: string;
    const o = st.online;
    if (o) {
      online = o.role === "host"
        ? `<p class="lead">Your code: <b class="code">${esc(o.code)}</b></p><p class="hint">${esc(o.status)}</p>`
        : `<p class="lead">${esc(o.status)}</p>`;
      online += `<div class="row"><button class="danger" data-act="coop-leave">${o.role === "host" ? "Stop hosting" : "Leave game"}</button></div>`;
    } else if (!st.signedIn) {
      online = `<p class="hint">Sign in with Google to play online with a friend.</p><div class="row">${this.accountHtml()}</div>`;
    } else if (st.local || g.players.length > 1) {
      online = `<p class="hint">Remove player 2 first to play online.</p>`;
    } else {
      online = `<p class="hint">Host your game and give your friend the code, or join a friend's game with theirs. The game and its save stay with the host.</p>
        <div class="row"><button class="primary" data-act="coop-host">Host online</button></div>
        <div class="row join"><input data-code maxlength="6" placeholder="CODE" autocomplete="off" spellcheck="false" value="${esc(this.joinCode)}" aria-label="Room code">
          <button data-act="coop-join">Join</button></div>`;
    }
    return `<h3 class="sub">On this computer</h3>${local}<h3 class="sub">Online</h3>${online}
      <div class="foot"><button data-act="menu">Back</button></div>`;
  }

  /** The co-op screen changed (someone joined, connected, left): draw it again if it is open. */
  refreshCoop() {
    if (this.kind === "coop") this.render();
  }

  private cloudChoice(): string {
    const c = this.cloudSave, g = this.game;
    if (!c) return "";
    const when = (t?: number) => (t ? new Date(t).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "unknown");
    return `<p class="lead">Your Google account has a saved game. Which one do you want to play?</p>
      <div class="modes">
        <button class="mode-card" data-act="usecloud"><b>Cloud save</b><span>Saved ${when(Number(c.savedAt))} · ${money(Number(c.money) || 0)}</span></button>
        <button class="mode-card" data-act="uselocal"><b>This device</b><span>Day ${g.day} · ${money(g.money)} · uploads to the cloud</span></button>
      </div>`;
  }

  private newGame(): string {
    return `<div class="modes">
        <button class="mode-card" data-act="mode" data-mode="sandbox"><b>Sandbox</b>
          <span>Earn money, upgrade your tank and survive the deep. Counts for achievements and high scores.</span></button>
        <button class="mode-card" data-act="mode" data-mode="creative"><b>Creative</b>
          <span>Unlimited money, no fuel use and no wear. Just dig and build. Doesn't count for high scores.</span></button>
      </div>
      <div class="foot"><button class="ghost" data-act="close">Cancel</button></div>`;
  }

  // ---------------------------------------------------------------- inventory: drag & right-click menu

  /**
   * Drag a stack: drop it on a slot to move or merge it, let go outside the grid to throw it all away.
   * On a touch screen a tap opens the Use / Drop menu, and dragging only moves stacks between slots
   * (dropping by dragging out is too easy to do by accident with a finger).
   */
  private startDrag(e: PointerEvent) {
    const slot = (e.target as HTMLElement).closest<HTMLElement>(".slot.full");
    if (!slot || this.kind !== "inventory" || e.button !== 0) return;
    e.preventDefault();
    const touch = e.pointerType !== "mouse";
    if (!touch || !this.ctx) this.closeCtx();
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
      ghost.classList.toggle("trash", !touch && outside(ev));
    };
    const up = (ev: PointerEvent) => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      if (!ghost) {
        // a tap on a touch screen: open the menu for this stack (a second tap closes it)
        if (touch) {
          const i = Number(slot.dataset.i);
          if (this.ctx?.i === i) this.closeCtx();
          else this.openCtxAt(slot);
        }
        return;
      }
      ghost.remove();
      if (outside(ev)) {
        if (touch) return; // let go outside the grid: nothing happens
        const d = this.game.as(this.player, () => this.game.drop(from));
        if (d) this.toast(`Dropped ${d.n}× ${ITEMS[d.id].name}`);
      } else {
        const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>(".slot");
        if (target?.dataset.i) this.game.as(this.player, () => this.game.moveSlot(from, Number(target.dataset.i)));
      }
      this.save("local");
      this.render();
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  }

  private openCtx(e: MouseEvent) {
    e.preventDefault(); // no browser menu anywhere in the panels
    if (this.kind !== "inventory") return;
    const slot = (e.target as HTMLElement).closest<HTMLElement>(".slot.full");
    if (!slot) return this.closeCtx();
    const r = this.panel.getBoundingClientRect();
    this.ctx = { i: Number(slot.dataset.i), x: e.clientX - r.left + this.panel.scrollLeft, y: e.clientY - r.top + this.panel.scrollTop, ask: false };
    this.render();
  }

  /** Opens the Use / Drop menu next to a slot (a tap on a phone, or A on a controller). */
  private openCtxAt(slot: HTMLElement) {
    const r = this.panel.getBoundingClientRect(), s = slot.getBoundingClientRect();
    this.ctx = { i: Number(slot.dataset.i), x: s.left + s.width / 2 - r.left + this.panel.scrollLeft, y: s.top + s.height / 2 - r.top + this.panel.scrollTop, ask: false };
    this.render();
  }

  /** Keeps the drop menu inside the panel: above the slot when there's no room below, left when there's none to the right. */
  private keepCtxInside(ctx: HTMLElement) {
    const p = this.panel.getBoundingClientRect(), r = ctx.getBoundingClientRect();
    if (r.bottom > p.bottom - 8) ctx.style.top = `${Math.max(this.panel.scrollTop + 8, ctx.offsetTop - r.height)}px`;
    if (r.right > p.right - 8) ctx.style.left = `${Math.max(8, ctx.offsetLeft - (r.right - p.right) - 16)}px`;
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
      ? `<input type="range" min="1" max="${st.n}" value="${st.n}" data-amount aria-label="How many to drop">
         <div class="row"><button data-act="ctx-close">Cancel</button><button class="primary" data-act="ctx-drop">Drop</button></div>`
      : `${def.kind === "tool" ? `<button class="primary" data-act="ctx-use">Use</button>` : ""}<button data-act="ctx-ask">Drop…</button>`;
    // the head shows the item, and the amount you are about to drop in the top right corner
    return `<div class="ctx" style="left:${c.x}px;top:${c.y}px">
      <div class="ctx-head"><b>${def.name}</b><span data-amount-label>${c.ask ? st.n : `× ${st.n}`}</span></div>${body}</div>`;
  }

  /** Live updates: the zoom and UI scale sliders, and the amount slider of the drop menu. */
  private onInput(e: Event) {
    const t = e.target as HTMLInputElement;
    if (t.matches("[data-zoom]")) {
      setZoom(Number(t.value) / 100);
      $(this.panel, "[data-zoom-label]").textContent = `${Math.round(settings.zoom * 100)}%`;
    } else if (t.matches("[data-ui]")) {
      setUiScale(Number(t.value) / 100);
      $(this.panel, "[data-ui-label]").textContent = `${Math.round(settings.ui * 100)}%`;
    } else if (t.matches("[data-music]") || t.matches("[data-engine]") || t.matches("[data-horn]")) {
      const which = t.matches("[data-music]") ? "music" : t.matches("[data-engine]") ? "engine" : "horn";
      setVolume(which, Number(t.value) / 100);
      $(this.panel, `[data-${which}-label]`).textContent = `${Math.round(settings[which] * 100)}%`;
    } else if (t.matches("[data-amount]")) $(this.panel, "[data-amount-label]").textContent = t.value;
    else if (t.matches("[data-code]")) {
      // room codes: 6 letters and digits, without look-alikes such as 0/O and 1/I
      t.value = t.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, "").slice(0, 6);
      this.joinCode = t.value;
    }
  }

  // ---------------------------------------------------------------- buttons

  private onClick(e: MouseEvent) {
    this.game.as(this.player, () => this.click(e));
  }

  private click(e: MouseEvent) {
    // a skill card is clickable too, but a button inside it goes first
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button, [data-card]");
    if (!btn) {
      // a click next to the menu closes it (a tap on a slot opens a menu itself, see startDrag)
      if (this.ctx && !(e.target as HTMLElement).closest(".ctx, .slot.full")) this.closeCtx();
      return;
    }
    if (btn.disabled) return;
    const g = this.game;
    const id = btn.dataset.id as ItemId | undefined;
    switch (btn.dataset.act) {
      case "close": this.close(); return;
      case "signin": this.hooks.signIn(); return;
      case "signout": this.hooks.signOut(); return;
      case "usecloud": if (this.cloudSave) this.hooks.loadCloud(this.cloudSave); this.cloudSave = null; this.close(); if (this.titleOpen) this.renderTitle(); return;
      case "uselocal": this.cloudSave = null; this.hooks.keepLocal(); this.close(); return;
      case "back": this.optionsBack(); return;
      case "menu": this.open("menu"); return;
      case "options": this.optionsFrom = "menu"; this.open("options"); return;
      case "achievements": this.open("achievements"); return;
      case "highscores": this.optionsFrom = "menu"; this.board = undefined; this.open("highscores"); return;
      case "coop": this.open("coop"); return;
      case "coop-local": this.hooks.coop.joinLocal(); this.render(); return;
      case "coop-cancel": this.hooks.coop.cancelJoin(); this.render(); return;
      case "coop-remove": this.hooks.coop.removeLocal(); this.render(); return;
      case "coop-host": this.hooks.coop.host(); this.render(); return;
      case "coop-join":
        if (this.joinCode.length !== 6) { this.toast("Type the 6-letter code of your friend's game", "warn"); return; }
        this.hooks.coop.join(this.joinCode);
        this.render();
        return;
      case "coop-leave": this.hooks.coop.leave(); this.render(); return;
      case "save": this.save("manual"); this.toast("Game saved", "good"); return;
      case "title": this.save("manual"); this.hooks.toTitle(); return;
      case "mode":
        this.hooks.newGame(btn.dataset.mode as Mode);
        this.close();
        this.hideTitle();
        this.refreshHint();
        this.toast(btn.dataset.mode === "creative" ? "Creative run started: dig freely!" : "New game started. Good luck down there!", "good");
        return;
      case "bind": this.capture = btn.dataset.a as Action; this.render(); return;
      case "resetkeys": resetKeys(); this.refreshHint(); this.render(); return;
      case "gfx": setLowGraphics(btn.dataset.low === "1"); this.render(); return;
      case "minimap": setMinimap(btn.dataset.on === "1"); this.render(); return;
      case "map-in": this.map.zoomAt(1.4); return;
      case "map-out": this.map.zoomAt(1 / 1.4); return;
      case "map-me": this.map.centre(); return;
      case "map-all": this.map.whole(); return;
      case "ctx-ask": if (this.ctx) { this.ctx.ask = true; this.render(); this.panel.querySelector<HTMLInputElement>("[data-amount]")?.focus(); } return;
      case "ctx-close": this.closeCtx(); return;
      case "ctx-use": {
        const msg = this.ctx ? g.useItem(this.ctx.i) : null;
        this.ctx = null;
        if (msg) this.toast(msg, "good");
        this.save("local");
        if (msg?.startsWith("Teleported")) { this.close(); return; }
        break;
      }
      case "ctx-drop": {
        const n = Number(this.panel.querySelector<HTMLInputElement>("[data-amount]")?.value);
        const d = this.ctx ? g.drop(this.ctx.i, n) : null;
        this.ctx = null;
        if (d) this.toast(`Dropped ${d.n}× ${ITEMS[d.id].name}`);
        this.save("local");
        break;
      }
      case "buy": {
        const key = btn.dataset.key as UpgradeKey;
        if (g.buyUpgrade(key)) {
          const u = UPGRADES.find((x) => x.key === key)!;
          this.toast(`${u.name} upgraded to ${levelName(g.levels[key])}!`, "good");
          this.save("shop");
        }
        break;
      }
      case "prestige":
        if (!this.confirmPrestige) { this.confirmPrestige = true; break; }
        this.confirmPrestige = false;
        if (g.doPrestige()) {
          this.close();
          this.refreshHint();
          this.toast(`★${g.prestige} Prestige! A new mine, and +${g.prestige * 10}% on everything you earn.`, "ach");
          this.save("manual");
          return;
        }
        break;
      case "skillup": {
        const id = btn.dataset.skill as SkillId;
        if (g.upgradeSkill(id)) {
          this.toast(`${SKILL_INFO[id].name} level ${g.skillLevel[id]}: ${id === "water" ? `${g.waterBlocks} blocks` : `cooldown ${g.cooldownOf(id)} s`}`, "good");
          this.save("shop");
        }
        break;
      }
      case "pickskill": {
        const id = btn.dataset.skill as SkillId, free = g.skills.indexOf(null);
        if (free >= 0) {
          g.equipSkill(free, id);
          this.toast(`${SKILL_INFO[id].name} is active in slot ${free + 1}`, "good");
          this.refreshHint();
          this.save("local");
        } else this.swapSkill = id; // both slots full: ask which one to replace
        break;
      }
      case "swapskill": {
        const id = this.swapSkill, slot = Number(btn.dataset.slot);
        this.swapSkill = null;
        if (id && g.equipSkill(slot, id)) {
          this.toast(`${SKILL_INFO[id].name} is active in slot ${slot + 1}`, "good");
          this.refreshHint();
          this.save("local");
        }
        break;
      }
      case "swapcancel": this.swapSkill = null; break;
      case "buyscan": if (g.buyScanner()) { this.toast("Scanner unlocked!", "good"); this.refreshHint(); this.save("shop"); } break;
      case "buywater": if (g.buyWater()) { this.toast("Water Cannon unlocked!", "good"); this.refreshHint(); this.save("shop"); } break;
      case "buyover": if (g.buyOverdrive()) { this.toast("Overdrive Drill unlocked!", "good"); this.refreshHint(); this.save("shop"); } break;
      case "boost": if (g.buyBoost()) { this.toast("Turbo Boost unlocked!", "good"); this.refreshHint(); this.save("shop"); } break;
      case "repair": g.repair(); this.toast("Tank repaired", "good"); this.save("shop"); break;
      case "refuel": g.refuel(); this.toast("Tank filled", "good"); this.save("shop"); break;
      case "sell": if (id) { this.toast(`Sold for ${money(g.sell(id))}`, "good"); this.save("shop"); } break;
      case "sellall": this.toast(`Sold everything for ${money(g.sell())}`, "good"); this.save("shop"); break;
      case "tool": if (g.buyTool(btn.dataset.id as ToolId)) { this.toast(`Bought a ${ITEMS[btn.dataset.id as ItemId].name}`, "good"); this.save("shop"); } break;
      case "mtab": this.marketTab = btn.dataset.tab as "buy" | "sell" | "teleports"; break;
      case "deliver": {
        const pay = g.deliverContract(Number(btn.dataset.i));
        if (pay) { this.toast(`Contract delivered: +${money(pay)}`, "good"); this.save("shop"); }
        break;
      }
      case "otab": this.optionsTab = btn.dataset.tab as (typeof OPTION_TABS)[number]; this.capture = null; break;
      case "gtab": this.garageTab = btn.dataset.tab as "upgrades" | "skills"; this.swapSkill = null; break;
      case "towcable": if (g.buyTowCable()) { this.toast("Tow cable bought: pull a stranded teammate up with Use.", "good"); this.save("shop"); } break;
      case "rmbeacon":
        if (g.removeBeacon(Number(btn.dataset.i))) { this.toast("Lift beacon removed.", "good"); this.save("shop"); }
        break;
      case "tpb":
        if (g.teleportBeacon(Number(btn.dataset.i))) {
          this.close();
          this.toast("Teleported to your lift beacon", "good");
          this.save("shop");
          return;
        }
        break;
      case "waittow": this.close(); return;
      case "led": if (g.buyLed()) { this.toast(`LED light level ${g.led}: brighter down there!`, "good"); this.save("shop"); } break;
      case "tp":
        if (g.teleportTo(Number(btn.dataset.layer))) {
          this.close();
          this.toast(`Teleported to ${LAYERS[Number(btn.dataset.layer)].name}`, "good");
          this.save("shop");
          return;
        }
        break;
      case "paint": {
        const part = btn.dataset.part as PaintPart, pid = btn.dataset.paint || null;
        if (pid && !g.paints.includes(pid)) { this.toast("Unlock this colour first (below)", "warn"); return; }
        g.setPaint(part, pid);
        this.save("local");
        break;
      }
      case "mole": if (g.buyMole()) { this.toast(g.mole === 1 ? "A mole hops onto your tank! It points at what it smells." : `Your mole is now level ${g.mole}: it smells further.`, "good"); this.save("shop"); } break;
      case "shadow": g.setShadow(!g.shadow); this.save("shop"); break;
      case "crown": g.setCrown(!g.crown); this.save("shop"); break;
      case "pickaxe": g.setPickaxe(!g.pickaxe); this.save("shop"); break;
      case "molehat": g.setMoleHat(btn.dataset.id || null); this.save("shop"); break;
      case "buymolehat": if (g.buyMoleHat(btn.dataset.id!)) { this.toast("Your mole loves its new hat!", "good"); this.save("shop"); } break;
      case "smelt": {
        const made = g.smelt(btn.dataset.bar as ItemId, Number(btn.dataset.n) || 1);
        if (made) { this.toast(`Smelted ${made} ${ITEMS[btn.dataset.bar as ItemId].name}${made > 1 ? "s" : ""}`, "good"); this.save("shop"); }
        break;
      }
      case "sticker": g.setSticker(btn.dataset.id || null); this.save("shop"); break;
      case "buysticker": if (g.buySticker(btn.dataset.id!)) { this.toast("New sticker on your tank!", "good"); this.save("shop"); } break;
      case "horn": g.setHorn(btn.dataset.id!); g.honk(); this.save("shop"); break;
      case "buyhorn": if (g.buyHorn(btn.dataset.id!)) { g.honk(); this.toast("New horn! Honk with H (Y on a controller).", "good"); this.save("shop"); } break;
      case "buypaint": if (g.buyPaint(btn.dataset.paint!)) { this.toast("New colour unlocked!", "good"); this.save("shop"); } break;
      case "usecan": {
        const i = g.slots.findIndex((s) => s?.id === "jerrycan");
        if (i >= 0 && g.useItem(i)) { this.close(); this.toast("Back in business!", "good"); }
        return;
      }
      case "tow": g.tow(); this.close(); this.toast("Towed back to the garage. Your cargo waits in a crate.", "warn"); this.save("manual"); return;
      case "respawn": g.respawn(); this.close(); this.toast("New hull fitted. Your cargo waits in a crate.", "warn"); this.save("manual"); return;
    }
    this.render();
  }
}
