// Game state and rules: driving, digging, fuel, wear, cargo, the shops, time of day and achievements.
// The tank moves one tile at a time in four directions and turns to face where it goes.
import {
  BEACONS, BEACON_REMOVE, HORN_GAP, MOLE, RESCUE, WORM, BOOST, CONTRACT_BONUS, CRACK_HEAL, LAVA_FLOW, MAX_LED, METERS_PER_TILE, WATER, levelName, OVERDRIVE, SCANNER, SKILL_IDS, SKILL_SLOTS, type SkillId, DAY, DYNAMITE, FUEL, GAS_BLAST, HEAT, HULL, JERRYCAN_FUEL, LED, MAX_LEVEL, PHYS, REPAIR_KIT_HULL,
  MAX_SKILL_LEVEL, PRISMARINE, SKILL_UPGRADE, START_MONEY, STEPS, tierOf, TOOL_PRICE, TOW_CABLE, UPGRADES, armorWear, cargoSlots, drillPower, enginePower, heatFactor, speedBonus, tankLiters,
  upgradePrice, type Levels, type UpgradeKey,
} from "./config";
import { ACHIEVEMENTS, newStats, rewardOf, tiersReached, type AchievementDef, type Stats } from "./achievements";
import { BARS, ITEMS, ITEM_ORDER, RELICS, SMELT, type ItemId } from "./items";
import { MINER_NAMES, SHOP_NAMES, type LostMiner, type Offer, type Resident } from "./residents";
import {
  AIR, BEDROCK, BUILDINGS, CONCRETE, CORE, DEPTH, FOSSIL, GAS, H, LAVA, LAYERS, freshTile, METEORITE, ROCKS, SUPPORT, drillNeeded, isOre, partOf, decodeDug, encodeWorld, MARKET_DOOR, SPAWN_COL, SURF, W, World, diggable,
  hardnessOf, itemOf, layerOf, materialAt,
  type Building,
} from "./world";
import { FREE_PAINTS, PAINTS, PAINT_PARTS, hornById, moleHatById, paintById, stickerById, type PaintPart, type Paintjob } from "./paint";

export type Dir = "left" | "right" | "up" | "down";
export const DIRS: Record<Dir, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
export type Mode = "sandbox" | "creative";

/** `dir` is the direction key pressed last (and still held). */
export interface Input { dir: Dir | null }
const NO_INPUT: Input = { dir: null };
export interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number; grav: number }
export interface Floater { x: number; y: number; text: string; color: string; life: number }
/** One inventory slot: a stack of the same item. */
export interface Stack { id: ItemId; n: number }
/** Cargo left behind where the tank was destroyed or towed away; drive over it to pick it up again. */
export interface Crate { c: number; r: number; slots: (Stack | null)[]; money?: number }
/** Stack slots in the inventory (3 rows of 10). How much you can carry is counted in items, not stacks. */
export const STACK_SLOTS = 30;
export type ToolId = keyof typeof TOOL_PRICE;

export interface SaveData {
  v: 1 | 2 | 3; seed: number; money: number; levels: Levels; slots?: (Stack | null)[]; inv?: ItemId[];
  fuel: number; hull: number; x: number; y: number;
  /** Older saves: the whole mine. Newer saves keep only `dug`, the tiles dug out of the mine for `seed`. */
  world?: string; dug?: string;
  // added in v2
  mode?: Mode; clock?: number; lastDeath?: number; stats?: Stats; achieved?: Record<string, number>;
  led?: boolean | number; boost?: boolean; scanner?: boolean; overdrive?: boolean; water?: boolean; checkpoints?: Record<number, [number, number]>; crates?: Crate[];
  paint?: Paintjob; paints?: string[]; savedAt?: number;
  /** The second tank of local co-op (player 2 on this computer), so it is still there after Continue. */
  mate?: TankSave;
  /** Player 1's skill slots. */
  skills?: (SkillId | null)[];
  /** New Game+ level. */
  prestige?: number;
  /** Open market contracts, and the day they were last topped up. */
  contracts?: Contract[];
  contractDay?: number;
  /** Support beams players put down, like `dug`. */
  placed?: string;
  /** Lift beacons placed by the players: their own teleport points. */
  beacons?: [number, number][];
  /** The tow cable was bought. */
  tow?: boolean;
  /** Upgrade level (0-3) of every skill: a shorter cooldown. */
  skillLevel?: Partial<Record<SkillId, number>>;
  /** Width of the mine the save was made in (older saves). */
  w?: number;
  /** Lava that flowed into tunnels, like `dug`. */
  lava?: string;
  /** Stickers and horns bought (shared), and player 1's sticker and horn. */
  stickers?: string[]; horns?: string[]; sticker?: string | null; horn?: string;
  /** The Magma Worm was beaten. */
  worm?: boolean;
  /** Rescued miners living in town, the miner trapped right now, and today's offer from a resident. */
  residents?: Resident[]; lost?: LostMiner | null; offer?: Offer | null;
  /** The mole: its level (0 = none), the hats bought and the one it wears. */
  mole?: number; moleHats?: string[]; moleHat?: string | null;
  /** Clean Sweep's rewards: unlocked, and whether the Shadow skin and the crown are on. */
  swept?: boolean; shadow?: boolean; crown?: boolean;
  /** Every achievement complete: the mole's pickaxe is unlocked, and whether it carries it. */
  allDone?: boolean; pickaxe?: boolean;
}
/** One tank as it is saved. */
/** A market contract: deliver `n` of `item` until the end of day `until` for `reward`. */
export interface Contract { item: ItemId; n: number; reward: number; until: number }
/** How deep (rows below the surface) each ore starts, so contracts only ask for what you can find. */
const ORE_FROM: Partial<Record<ItemId, number>> = {
  coal: 2, copper: 16, iron: 90, silver: 180, gold: 320, cobalt: 520, emerald: 240, amethyst: 380, sapphire: 500, ruby: 660, diamond: 800,
  sunstone: CORE,
  copperbar: 16, ironbar: 90, silverbar: 180, goldbar: 320, cobaltbar: 520,
};
export const MAX_CONTRACTS = 3;
/** An old miner's buried crate: at most this much money and this many items, of ore no better than gold. */
export const CRATE = { money: 200, items: 3, best: "gold" as ItemId };

export interface TankSave { x: number; y: number; fuel: number; hull: number; slots: (Stack | null)[]; paint: Paintjob; skills?: (SkillId | null)[]; sticker?: string | null; horn?: string }
export interface Move { dc: number; dr: number; p: number }
export interface Dig { c: number; r: number; dir: Dir }
export type Tone = "warn" | "good";

/** One player's tank: where it is, what it carries, its fuel and hull. Money, upgrades and the mine are shared. */
export class Tank {
  /** The tile the tank is in (or moving out of). */
  col = SPAWN_COL;
  row = SURF - 1;
  dir: Dir = "right";
  lastSide: Dir = "right";
  move: Move | null = null;
  dig: Dig | null = null;
  fuel = tankLiters(0);
  hull = HULL.max;
  slots: (Stack | null)[] = emptySlots();
  paint: Paintjob = {};
  /** A sticker on the hull, and the horn this tank has. */
  sticker: string | null = null;
  horn = "classic";
  /** When the horn last sounded (game time), so it can't be spammed. */
  hornAt = -10;
  stranded = false;
  outTimer = 0;
  warned = { fuel: false, hull: false, full: -10, heat: false, gas: -60, lava: -60, hard: -10 };
  /** A stranded tank on a tow cable: the number of the tank pulling it. */
  towedBy: number | null = null;
  boostTime = 0;
  boostCooldown = 0;
  /** The skills in this player's two slots (Slot 1: Shift / LB, Slot 2: Q / RB). */
  skills: (SkillId | null)[] = [null, null];
  /** Scanner pulse and Overdrive Drill: seconds left, and seconds until they can be used again. */
  scanTime = 0;
  scanCooldown = 0;
  overTime = 0;
  overCooldown = 0;
  /** Water Cannon: seconds until it can be used again. */
  waterCooldown = 0;
  spin = 0;
  track = 0;
  shake = 0;
  /** The angle the tank is drawn at; it turns smoothly towards `dir` (drawing only). */
  angle = 0;
  /** Played from another computer (online co-op): it isn't saved with the game. */
  constructor(public remote = false) {}
}

const DIR_NAMES = Object.keys(DIRS) as Dir[];
const isDir = (d: unknown): d is Dir => DIR_NAMES.includes(d as Dir);
const num = (v: unknown, lo: number, hi: number, def: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
/** Only real items in positive whole numbers, so a save (or another player) can't smuggle in anything else. */
const okStack = (st: Stack | null | undefined): Stack | null =>
  (st && typeof st === "object" && typeof st.id === "string" && st.id in ITEMS && Number.isFinite(st.n) && st.n > 0 ? { id: st.id, n: Math.floor(st.n) } : null);
const okSlots = (slots: unknown): (Stack | null)[] =>
  (Array.isArray(slots) ? slots.slice(0, STACK_SLOTS).map(okStack).concat(emptySlots()).slice(0, STACK_SLOTS) : emptySlots());
/** Only colours from the paint shop. */
const okPaint = (paint: unknown): Paintjob => {
  const out: Paintjob = {};
  if (paint && typeof paint === "object") {
    for (const [part, color] of Object.entries(paint)) {
      if (PAINT_PARTS.some((p) => p.key === part) && PAINTS.some((p) => p.color === color)) out[part as PaintPart] = color as string;
    }
  }
  return out;
};

export class Game {
  world!: World;
  mode: Mode = "sandbox";
  money!: number;
  levels!: Levels;
  /** Every tank in the game: player 1 first. In online co-op the guest's tank is number 2. */
  players: Tank[] = [new Tank()];
  /** The tank that tank-related fields and methods act on (see `as`). */
  cur = 0;
  /** The tank this computer's player 1 drives: 0, or 1 when joining someone else's game online. */
  me = 0;
  /** Player 2's tank from the save, waiting until someone joins again on this computer. */
  private mateSave: TankSave | null = null;
  /** Dig progress (0-1) per tile index and when it was last drilled; cracks heal if you leave them. */
  cracks = new Map<number, { p: number; t: number }>();
  particles: Particle[] = [];
  floaters: Floater[] = [];
  /** When set, tiles dug out and floaters are also collected here (to send to the other player online). */
  log: { tiles: [number, number][]; floaters: Floater[] } | null = null;
  /** Real seconds played this session (for effects). */
  time = 0;
  /** In-game time in seconds since the run started; drives day and night. */
  clock = 0;
  private lastDeath = 0;
  stats: Stats = newStats();
  achieved: Record<string, number> = {};
  /** LED light level, 0 (none) to MAX_LED. */
  led = 0;
  boostOwned = false;
  /** New Game+ level: every prestige adds 10% to everything you earn. Kept when you prestige. */
  prestige = 0;
  scannerOwned = false;
  overdriveOwned = false;
  waterOwned = false;
  /** Upgrade level of every skill (shared by the team): a shorter cooldown, or one more lava block for the Water Cannon. */
  skillLevel: Record<SkillId, number> = { boost: 0, scanner: 0, overdrive: 0, water: 0 };
  /** Lava running into tunnels: the blocks it spreads from, and how far it has come. */
  private flows: { c: number; r: number; d: number; tries: number }[] = [];
  private flowTimer = 0;
  /** Support beams put over lava (tile index): when the beam breaks, the lava is back. */
  private lavaUnder = new Set<number>();
  towCable = false;
  /** Lift beacons, oldest first. */
  beacons: [number, number][] = [];
  checkpoints: Record<number, [number, number]> = {};
  crates: Crate[] = [];
  contracts: Contract[] = [];
  /** A glinting vein (random event): these tiles give double ore until `until` (in game time). */
  glint: { tiles: number[]; until: number } | null = null;
  /** Seconds of play underground until the next random event. */
  private eventTimer = 180 + Math.random() * 180;
  /** The day the contracts were last topped up (new ones arrive every morning). */
  private contractDay = 0;
  /** Colours unlocked at the paint shop (shared); each tank has its own paint job. */
  paints: string[] = [];
  /** Stickers and horns bought (shared); each tank shows its own. */
  stickers: string[] = [];
  horns: string[] = ["classic"];
  /** Rescued miners living in town (they give tips and discounts). */
  residents: Resident[] = [];
  /** A miner trapped in a cave right now, waiting to be pulled up on the tow cable. */
  lost: LostMiner | null = null;
  /** Today's tip or discount from a resident. */
  offer: Offer | null = null;
  /** The mole riding on the tank: level 0 (none) to 3, its hats, and the hat it wears. */
  mole = 0;
  moleHats: string[] = [];
  moleHat: string | null = null;
  /** Clean Sweep was earned: the Shadow skin and the crown are unlocked; and whether they're switched on. */
  swept = false;
  shadow = false;
  crown = false;
  /** Every achievement is complete: the mole may carry a pickaxe (just for looks). */
  allDone = false;
  pickaxe = false;
  /** How many diggable blocks were left at the last count, and the mine version it was counted at. */
  private leftCount = -1;
  private leftVersion = -1;
  private leftAt = -10;
  /** The Magma Worm was beaten (it doesn't come back). */
  wormBeaten = false;
  /** The Magma Worm while it's out: its body (head first), health and timers. Not saved: it comes back. */
  worm: { segs: [number, number][]; hp: number; step: number; spit: number; bite: number; hurt: number; target: number } | null = null;
  /** Its health between dives, and seconds until it shows up (again). */
  private wormHp: number = WORM.hp;
  private wormTimer: number = WORM.every;
  private achieveTimer = 0;

  onToast: (msg: string, tone?: Tone, player?: number) => void = () => {};
  onStranded: (why: "fuel" | "hull", player: number) => void = () => {};
  onLayer: (index: number, player: number) => void = () => {};
  onAchievement: (a: AchievementDef, tier: number, reward: number) => void = () => {};
  /** A find: a fossil or relic dug out, or a crate opened (a little ping for that player). */
  onPing: (kind: "relic" | "crate", player: number) => void = () => {};
  /** A tank sounded its horn. */
  onHorn: (horn: string, player: number) => void = () => {};

  constructor(save?: SaveData | null) {
    if (save) this.load(save);
    else this.reset();
  }

  // the fields of the current tank (`cur`), so the rules below read as if there were one tank
  private get t() { return this.players[this.cur]; }
  get col() { return this.t.col; } set col(v) { this.t.col = v; }
  get row() { return this.t.row; } set row(v) { this.t.row = v; }
  get dir() { return this.t.dir; } set dir(v) { this.t.dir = v; }
  private get lastSide() { return this.t.lastSide; } private set lastSide(v) { this.t.lastSide = v; }
  get move() { return this.t.move; } set move(v) { this.t.move = v; }
  get dig() { return this.t.dig; } set dig(v) { this.t.dig = v; }
  get fuel() { return this.t.fuel; } set fuel(v) { this.t.fuel = v; }
  get hull() { return this.t.hull; } set hull(v) { this.t.hull = v; }
  get slots() { return this.t.slots; } set slots(v) { this.t.slots = v; }
  get paint() { return this.t.paint; } set paint(v) { this.t.paint = v; }
  get sticker() { return this.t.sticker; } set sticker(v) { this.t.sticker = v; }
  get horn() { return this.t.horn; } set horn(v) { this.t.horn = v; }
  get stranded() { return this.t.stranded; } set stranded(v) { this.t.stranded = v; }
  private get outTimer() { return this.t.outTimer; } private set outTimer(v) { this.t.outTimer = v; }
  private get warned() { return this.t.warned; }
  get boostTime() { return this.t.boostTime; } set boostTime(v) { this.t.boostTime = v; }
  get boostCooldown() { return this.t.boostCooldown; } set boostCooldown(v) { this.t.boostCooldown = v; }
  get skills() { return this.t.skills; } set skills(v) { this.t.skills = v; }
  get scanTime() { return this.t.scanTime; } set scanTime(v) { this.t.scanTime = v; }
  get scanCooldown() { return this.t.scanCooldown; } set scanCooldown(v) { this.t.scanCooldown = v; }
  get overTime() { return this.t.overTime; } set overTime(v) { this.t.overTime = v; }
  get overCooldown() { return this.t.overCooldown; } set overCooldown(v) { this.t.overCooldown = v; }
  get waterCooldown() { return this.t.waterCooldown; } set waterCooldown(v) { this.t.waterCooldown = v; }
  get spin() { return this.t.spin; } set spin(v) { this.t.spin = v; }
  get track() { return this.t.track; } set track(v) { this.t.track = v; }
  get shake() { return this.t.shake; } set shake(v) { this.t.shake = v; }

  /** Runs `fn` for tank `i` (0 = player 1): shops, the inventory and the rules then act on that tank. */
  as<T>(i: number, fn: () => T): T {
    const prev = this.cur;
    this.cur = Math.min(Math.max(0, i), this.players.length - 1);
    try {
      return fn();
    } finally {
      this.cur = prev;
    }
  }

  private toast(msg: string, tone?: Tone) { this.onToast(msg, tone, this.cur); }

  /** A second player joins: on this computer, or from another one (`remote`). Returns their tank number. */
  addPlayer(remote: boolean): number {
    if (this.players.length >= 2) return -1;
    const t = new Tank(remote);
    this.players.push(t);
    const i = this.players.length - 1;
    this.as(i, () => {
      if (!remote && this.mateSave) this.applyTankSave(this.mateSave);
      else this.toSpawn(SPAWN_COL - 2);
      this.fuel = Math.min(this.fuel, this.tank);
      if (!this.skills.some(Boolean)) for (const id of SKILL_IDS) this.autoEquip(id);
    });
    if (!remote) this.mateSave = null;
    return i;
  }

  /** Player 2 leaves. A remote player's cargo stays behind in a crate; a local one keeps it for next time. */
  removePlayer(i: number) {
    if (i <= 0 || i >= this.players.length) return;
    const t = this.players[i];
    if (t.remote) this.as(i, () => this.leaveCrate());
    else this.mateSave = this.tankSave(t);
    this.players.splice(i, 1);
    this.cur = 0;
  }

  reset(mode: Mode = "sandbox", seed = Math.floor(Math.random() * 2 ** 31)) {
    this.world = new World(seed);
    this.mode = mode;
    this.prestige = 0;
    this.money = mode === "creative" ? 1e9 : START_MONEY;
    this.levels = { drill: 0, engine: 0, armor: 0, tank: 0, cargo: 0, cooling: 0 };
    // everyone who is playing starts over with a new tank
    this.players = this.players.map((p) => new Tank(p.remote));
    this.mateSave = null;
    this.cur = 0;
    this.clock = DAY.length * 0.05; // start in the early morning
    this.lastDeath = this.clock;
    this.stats = newStats();
    this.achieved = {};
    this.led = 0;
    this.boostOwned = false;
    this.scannerOwned = false;
    this.overdriveOwned = false;
    this.waterOwned = false;
    this.skillLevel = { boost: 0, scanner: 0, overdrive: 0, water: 0 };
    this.flows = [];
    this.lavaUnder.clear();
    this.towCable = false;
    this.beacons = [];
    this.checkpoints = {};
    this.crates = [];
    this.contracts = [];
    this.contractDay = 0;
    this.paints = [...FREE_PAINTS];
    this.stickers = [];
    this.horns = ["classic"];
    this.wormBeaten = false;
    this.worm = null;
    this.wormHp = WORM.hp;
    this.residents = [];
    this.lost = null;
    this.offer = null;
    this.mole = 0;
    this.swept = this.shadow = this.crown = false;
    this.allDone = this.pickaxe = false;
    this.leftCount = this.leftVersion = -1;
    this.moleHats = [];
    this.moleHat = null;
    this.cracks.clear();
    this.players.forEach((_, i) => this.as(i, () => this.toSpawn(i ? SPAWN_COL - 2 : SPAWN_COL)));
  }

  /** Loads a save (from this device or the cloud) into the running game. */
  restore(s: SaveData) {
    this.cracks.clear();
    this.particles = [];
    this.players = this.players.map((p) => new Tank(p.remote));
    this.cur = 0;
    this.load(s);
    // a second player who is still here keeps driving: put them back at the garage
    for (let i = 1; i < this.players.length; i++) {
      this.as(i, () => {
        if (!this.players[i].remote && this.mateSave) this.applyTankSave(this.mateSave);
        else this.toSpawn(SPAWN_COL - 2);
      });
    }
    if (this.players.length > 1 && !this.players[1].remote) this.mateSave = null;
  }

  /** One tank as it goes in the save. */
  private tankSave(t: Tank): TankSave {
    return { x: t.col, y: t.row, fuel: t.fuel, hull: t.hull, slots: t.slots.map((st) => (st ? { ...st } : null)), paint: { ...t.paint }, skills: [...t.skills], sticker: t.sticker, horn: t.horn };
  }

  /** Puts a saved tank into the current tank, checking every value. */
  private applyTankSave(s: TankSave) {
    this.slots = okSlots(s.slots);
    this.paint = okPaint(s.paint);
    this.sticker = typeof s.sticker === "string" && stickerById(s.sticker) ? s.sticker : null;
    this.horn = typeof s.horn === "string" && hornById(s.horn) ? s.horn : "classic";
    this.loadSkills(s.skills);
    this.fuel = num(s.fuel, 0, this.tank, this.tank);
    this.hull = num(s.hull, 1, HULL.max, HULL.max);
    this.toSpawn(SPAWN_COL - 2);
    const c = Math.floor(num(s.x, 0, W - 1, SPAWN_COL)), r = Math.floor(num(s.y, 0, H - 1, SURF - 1));
    if (!this.world.solid(c, r)) {
      this.col = c;
      this.row = r;
    }
  }

  // ---------------------------------------------------------------- online co-op: the live state of a tank

  /** Everything the other computer needs to draw a tank and show its numbers. */
  netTank(i: number) {
    const t = this.players[i];
    return {
      col: t.col, row: t.row, dir: t.dir, move: t.move, dig: t.dig, fuel: t.fuel, hull: t.hull, slots: t.slots,
      paint: t.paint, sticker: t.sticker, horn: t.horn, stranded: t.stranded, boostTime: t.boostTime, boostCooldown: t.boostCooldown, towedBy: t.towedBy,
      scanTime: t.scanTime, scanCooldown: t.scanCooldown, overTime: t.overTime, overCooldown: t.overCooldown, waterCooldown: t.waterCooldown, skills: t.skills,
    };
  }

  /** Takes over a tank's live state from the host, checking every value (it comes over the internet). */
  applyNetTank(i: number, d: Partial<ReturnType<Game["netTank"]>>) {
    const t = this.players[i];
    if (!t || !d || typeof d !== "object") return;
    const c = num(d.col, 0, W - 1, t.col), r = num(d.row, -1, H - 1, t.row);
    t.col = Math.floor(c);
    t.row = Math.floor(r);
    if (isDir(d.dir)) {
      if (d.dir === "left" || d.dir === "right") t.lastSide = d.dir;
      t.dir = d.dir;
    }
    const m = d.move;
    // keep our own progress through a move we already know about, so the tank glides instead of jumping back
    t.move = m && typeof m === "object" && [-1, 0, 1].includes(m.dc) && [-1, 0, 1].includes(m.dr)
      ? { dc: m.dc, dr: m.dr, p: t.move && t.move.dc === m.dc && t.move.dr === m.dr ? Math.max(t.move.p, num(m.p, 0, 1, 0)) : num(m.p, 0, 1, 0) }
      : null;
    const g = d.dig;
    t.dig = g && typeof g === "object" && isDir(g.dir) && Number.isInteger(g.c) && Number.isInteger(g.r) ? { c: g.c, r: g.r, dir: g.dir } : null;
    t.fuel = num(d.fuel, 0, 1e6, t.fuel);
    t.hull = num(d.hull, 0, HULL.max, t.hull);
    t.slots = okSlots(d.slots);
    t.paint = okPaint(d.paint);
    t.sticker = typeof d.sticker === "string" && stickerById(d.sticker) ? d.sticker : null;
    if (typeof d.horn === "string" && hornById(d.horn)) t.horn = d.horn;
    t.stranded = !!d.stranded;
    t.towedBy = d.towedBy === 0 || d.towedBy === 1 ? d.towedBy : null;
    t.boostTime = num(d.boostTime, 0, 60, 0);
    t.boostCooldown = num(d.boostCooldown, 0, 600, 0);
    t.scanTime = num(d.scanTime, 0, 60, 0);
    t.scanCooldown = num(d.scanCooldown, 0, 600, 0);
    t.overTime = num(d.overTime, 0, 60, 0);
    t.overCooldown = num(d.overCooldown, 0, 600, 0);
    t.waterCooldown = num(d.waterCooldown, 0, 600, 0);
    if (Array.isArray(d.skills)) t.skills = okSkills(d.skills);
  }

  private load(s: SaveData) {
    // saves from before the 5 m blocks (version 1 and 2) keep all their progress but get a new mine
    const sameSize = s.v === 3 && typeof s.dug === "string" && Number.isInteger(s.seed);
    this.world = sameSize
      ? decodeDug(s.seed, s.dug!, typeof s.placed === "string" ? s.placed : undefined, typeof s.lava === "string" ? s.lava : undefined)
      : new World(Number.isInteger(s.seed) ? s.seed : Math.floor(Math.random() * 2 ** 31));
    this.flows = [];
    this.lavaUnder.clear();
    this.mode = s.mode === "creative" ? "creative" : "sandbox";
    this.prestige = Number.isInteger(s.prestige) && s.prestige! > 0 ? Math.min(99, s.prestige!) : 0;
    this.money = Number.isFinite(s.money) ? Math.max(0, s.money) : START_MONEY;
    const l: Partial<Levels> = s.levels ?? {};
    // version 1 had 6 levels per part; now every tier takes 3 upgrades
    const scale = s.v === 1 ? STEPS : 1;
    const lv = (n?: number) => Math.min(MAX_LEVEL, Math.max(0, Math.floor((n ?? 0) * scale)));
    this.levels = { drill: lv(l.drill), engine: lv(l.engine), armor: lv(l.armor), tank: lv(l.tank), cargo: lv(l.cargo), cooling: lv(l.cooling) };
    this.slots = emptySlots();
    if (Array.isArray(s.slots)) this.slots = okSlots(s.slots);
    else for (const id of s.inv ?? []) if (id in ITEMS) this.addItem(id); // older saves: a flat list
    this.fuel = Number.isFinite(s.fuel) ? Math.max(0, Math.min(s.fuel, this.tank)) : this.tank;
    this.hull = Number.isFinite(s.hull) ? Math.max(1, Math.min(HULL.max, s.hull)) : HULL.max;
    this.clock = s.clock ?? DAY.length * 0.05;
    this.lastDeath = s.lastDeath ?? this.clock;
    this.stats = { ...newStats(), ...(s.stats ?? {}) };
    // depths and distances were counted in 10 m blocks before
    if (!sameSize && s.v !== 3) {
      this.stats.deepest = Math.min(DEPTH, this.stats.deepest * 2);
      this.stats.tiles *= 2;
    }
    this.achieved = { ...(s.achieved ?? {}) };
    this.led = okLed(s.led);
    this.boostOwned = !!s.boost;
    this.scannerOwned = !!s.scanner;
    this.overdriveOwned = !!s.overdrive;
    this.waterOwned = !!s.water;
    this.skillLevel = okSkillLevel(s.skillLevel);
    this.towCable = !!s.tow;
    this.beacons = sameSize ? okBeacons(s.beacons) : [];
    this.checkpoints = sameSize ? { ...(s.checkpoints ?? {}) } : {};
    this.crates = sameSize ? okCrates(s.crates) : [];
    this.contracts = okContracts(s.contracts);
    this.contractDay = Number.isInteger(s.contractDay) ? s.contractDay! : 0;
    this.paints = [...new Set([...(Array.isArray(s.paints) ? s.paints : []), ...FREE_PAINTS])].filter((id) => paintById(id));
    this.stickers = okList(s.stickers, (id) => !!stickerById(id));
    this.horns = [...new Set(["classic", ...okList(s.horns, (id) => !!hornById(id))])];
    this.wormBeaten = !!s.worm;
    this.worm = null;
    this.wormHp = WORM.hp;
    this.applyFriends(s, sameSize);
    this.sticker = typeof s.sticker === "string" && this.stickers.includes(s.sticker) ? s.sticker : null;
    this.horn = typeof s.horn === "string" && this.horns.includes(s.horn) ? s.horn : "classic";
    this.paint = okPaint(s.paint);
    this.loadSkills(s.skills);
    this.mateSave = sameSize && s.mate && typeof s.mate === "object" ? s.mate : null;
    this.col = Math.floor(s.x + 0.5);
    this.row = Math.floor(s.y + 0.5);
    if (!sameSize || this.world.solid(this.col, this.row)) this.toSpawn();
  }

  /** The game as it is saved: the world, the shared progress and player 1's tank (plus player 2 on this computer). */
  toSave(): SaveData {
    const copy = (slots: (Stack | null)[]) => slots.map((st) => (st ? { ...st } : null));
    const p1 = this.players[0];
    const local2 = this.players.find((p, i) => i > 0 && !p.remote);
    const mate = local2 ? this.tankSave(local2) : this.mateSave;
    return {
      v: 3, w: W, seed: this.world.seed, money: this.money, levels: { ...this.levels }, slots: copy(p1.slots),
      fuel: p1.fuel, hull: p1.hull, x: p1.col, y: p1.row, ...encodeWorld(this.world),
      mode: this.mode, clock: this.clock, lastDeath: this.lastDeath, stats: structuredClone(this.stats), achieved: { ...this.achieved },
      led: this.led, boost: this.boostOwned, scanner: this.scannerOwned, overdrive: this.overdriveOwned, water: this.waterOwned, skillLevel: { ...this.skillLevel }, tow: this.towCable, beacons: this.beacons.map((b) => [b[0], b[1]] as [number, number]),
      checkpoints: { ...this.checkpoints },
      crates: this.crates.map((c) => ({ c: c.c, r: c.r, slots: copy(c.slots), ...(c.money ? { money: c.money } : {}) })),
      paint: { ...p1.paint }, paints: [...this.paints], skills: [...p1.skills],
      stickers: [...this.stickers], horns: [...this.horns], sticker: p1.sticker, horn: p1.horn, worm: this.wormBeaten,
      residents: this.residents.map((r) => ({ ...r })), lost: this.lost ? { ...this.lost, carriedBy: null } : null, offer: this.offer ? { ...this.offer } : null,
      mole: this.mole, moleHats: [...this.moleHats], moleHat: this.moleHat, swept: this.swept, shadow: this.shadow, crown: this.crown, allDone: this.allDone, pickaxe: this.pickaxe,
      contracts: this.contracts.map((c) => ({ ...c })), contractDay: this.contractDay, prestige: this.prestige, savedAt: Date.now(),
      ...(mate ? { mate } : {}),
    };
  }

  /** The progress both players share online (what the host sends a few times a second): no mine, no tanks. */
  sharedState(): Partial<SaveData> {
    return {
      money: this.money, levels: this.levels, clock: Math.floor(this.clock), led: this.led, boost: this.boostOwned, scanner: this.scannerOwned,
      overdrive: this.overdriveOwned, water: this.waterOwned, skillLevel: this.skillLevel, paints: this.paints, tow: this.towCable,
      beacons: this.beacons, contracts: this.contracts, prestige: this.prestige, checkpoints: this.checkpoints,
      stickers: this.stickers, horns: this.horns, worm: this.wormBeaten,
      residents: this.residents, lost: this.lost, offer: this.offer, mole: this.mole, moleHats: this.moleHats, moleHat: this.moleHat,
      swept: this.swept, shadow: this.shadow, crown: this.crown, allDone: this.allDone, pickaxe: this.pickaxe,
      crates: this.crates.map((c) => ({ c: c.c, r: c.r, slots: c.slots, ...(c.money ? { money: c.money } : {}) })),
    };
  }

  /** Puts shared progress from the host into this (guest) copy of the game, checking every value. */
  applyShared(s: Partial<SaveData>) {
    if (!s || typeof s !== "object") return;
    this.money = num(s.money, 0, 1e12, this.money);
    const l: Partial<Levels> = s.levels ?? {};
    const lv = (n: unknown, def: number) => Math.floor(num(n, 0, MAX_LEVEL, def));
    this.levels = {
      drill: lv(l.drill, this.levels.drill), engine: lv(l.engine, this.levels.engine), armor: lv(l.armor, this.levels.armor), tank: lv(l.tank, this.levels.tank),
      cargo: lv(l.cargo, this.levels.cargo), cooling: lv(l.cooling, this.levels.cooling),
    };
    this.clock = num(s.clock, 0, 1e9, this.clock);
    this.led = okLed(s.led);
    this.boostOwned = !!s.boost;
    this.scannerOwned = !!s.scanner;
    this.overdriveOwned = !!s.overdrive;
    this.waterOwned = !!s.water;
    if (s.skillLevel) this.skillLevel = okSkillLevel(s.skillLevel);
    this.towCable = !!s.tow;
    this.beacons = okBeacons(s.beacons);
    this.prestige = Math.floor(num(s.prestige, 0, 99, this.prestige));
    if (Array.isArray(s.paints)) this.paints = s.paints.filter((id) => typeof id === "string" && paintById(id));
    if (Array.isArray(s.stickers)) this.stickers = okList(s.stickers, (id) => !!stickerById(id));
    if (Array.isArray(s.horns)) this.horns = [...new Set(["classic", ...okList(s.horns, (id) => !!hornById(id))])];
    if (typeof s.worm === "boolean") this.wormBeaten = s.worm;
    if ("residents" in s || "lost" in s || "mole" in s) this.applyFriends(s, true, true);
    if (s.checkpoints && typeof s.checkpoints === "object") {
      const cp: Record<number, [number, number]> = {};
      for (const [k, v] of Object.entries(s.checkpoints)) {
        if (Number(k) in LAYERS && Array.isArray(v) && Number.isInteger(v[0]) && Number.isInteger(v[1])) cp[Number(k)] = [v[0], v[1]];
      }
      this.checkpoints = cp;
    }
    this.crates = okCrates(s.crates);
    if (Array.isArray(s.contracts)) this.contracts = okContracts(s.contracts);
    if (s.stats && typeof s.stats === "object") {
      const st = s.stats;
      this.stats.layers = Array.isArray(st.layers) ? st.layers.filter((x) => Number.isInteger(x) && x in LAYERS) : this.stats.layers;
      this.stats.deepest = num(st.deepest, 0, H, this.stats.deepest);
      if (st.found && typeof st.found === "object") {
        const found: Partial<Record<ItemId, number>> = {};
        for (const { id } of RELICS) if (Number.isFinite(st.found[id])) found[id] = Math.max(0, Math.floor(st.found[id]!));
        this.stats.found = found;
      }
    }
  }

  private toSpawn(col = SPAWN_COL) {
    // a teleport or a respawn doesn't bring a trapped miner along: they slip off the cable
    if (this.lost) this.letGoOfMiner();
    this.col = col;
    this.row = SURF - 1;
    this.move = null;
    this.dig = null;
    this.dir = this.lastSide = "right";
  }

  /** Centre of the tank in tiles, including the part of a move already done. */
  get cx() { return this.col + 0.5 + (this.move ? this.move.dc * this.move.p : 0); }
  get cy() { return this.row + 0.5 + (this.move ? this.move.dr * this.move.p : 0); }
  get tank() { return tankLiters(this.levels.tank); }
  get cargoCap() { return cargoSlots(this.levels.cargo); }
  get creative() { return this.mode === "creative"; }
  get underground() { return this.cy > SURF; }
  /** Depth in tiles below the surface (each tile is 10 m). */
  get depth() { return Math.max(0, Math.floor(this.cy - SURF + 0.5)); }
  get layer() { return layerOf(Math.floor(this.cy)); }
  /** Hull points lost per second at the current depth. */
  get wearRate() { return HULL.wearBase * Math.pow(HULL.layerMult, this.layer) * armorWear(this.levels.armor); }
  /** Lava right next to the tank (left, right, above or below). */
  get nextToLava() {
    const w = this.world, c = this.col, r = this.row;
    return w.get(c - 1, r) === LAVA || w.get(c + 1, r) === LAVA || w.get(c, r - 1) === LAVA || w.get(c, r + 1) === LAVA;
  }
  /** Extra hull points lost per second to heat: deep down, and much more next to lava. Cooling reduces it. */
  get heatRate() {
    const d = this.depth - HEAT.from;
    const deep = (d >= 0 ? HEAT.base * Math.pow(HEAT.perLayer, d / 200) : 0) * (this.depth >= CORE ? HEAT.core : 1);
    return (deep + (this.nextToLava ? HEAT.lava : 0)) * heatFactor(this.levels.cooling);
  }
  /** Day number, starting at 1. */
  get day() { return Math.floor(this.clock / DAY.length) + 1; }
  /** 0 at sunrise; daylight until DAY.light / DAY.length, night after. */
  get dayPhase() { return (this.clock % DAY.length) / DAY.length; }
  /** How dark the surface is: 0 at noon-ish, 1 in the middle of the night, with a soft dusk and dawn. */
  get nightness() {
    const p = this.dayPhase, light = DAY.light / DAY.length, fade = 0.05;
    if (p < fade) return 1 - p / fade; // dawn
    if (p < light - fade) return 0;
    if (p < light) return (p - (light - fade)) / fade; // dusk
    return 1;
  }
  /** In-game clock as hours and minutes: daylight runs 06:00-20:00, the night 20:00-06:00. */
  get clockText() {
    const p = this.dayPhase, light = DAY.light / DAY.length;
    const hours = p < light ? 6 + (p / light) * 14 : 20 + ((p - light) / (1 - light)) * 10;
    const h = Math.floor(hours) % 24, m = Math.floor((hours % 1) * 60);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
  get daysAlive() { return Math.floor((this.clock - this.lastDeath) / DAY.length); }

  /** The shop the tank is parked in front of, if any. */
  building(): Building | null {
    if (this.move || this.row !== SURF - 1) return null;
    return BUILDINGS.find((b) => this.col >= b.c0 && this.col <= b.c1) ?? null;
  }

  // ---------------------------------------------------------------- simulation

  /**
   * One simulation step for every tank. `inputs[i]` steers tank i. A `puppet` game (the guest's copy in
   * online co-op) only animates: the host runs the real rules and sends the result.
   */
  update(dt: number, inputs: (Input | null)[], puppet = false) {
    this.time += dt;
    this.clock += dt;
    const prev = this.cur;
    for (let i = 0; i < this.players.length; i++) {
      this.cur = i;
      if (puppet) this.animate(dt);
      else this.updateTank(dt, inputs[i] ?? NO_INPUT);
      this.shake = Math.max(0, this.shake - dt * 4);
    }
    this.cur = prev;
    this.healCracks(dt);

    if (!puppet) {
      this.updateFlows(dt);
      this.updateWorm(dt);
      if (this.day !== this.contractDay) {
        if (this.contractDay !== 0) this.morning();
        this.newContracts();
      }
      if (this.glint && this.time > this.glint.until) this.glint = null;
      const under = this.players.findIndex((p, i) => !p.stranded && this.as(i, () => this.underground));
      if (under >= 0 && !this.creative && (this.eventTimer -= dt) <= 0) {
        this.eventTimer = 180 + Math.random() * 180;
        this.as(under, () => this.randomEvent());
      }
      this.achieveTimer -= dt;
      if (this.achieveTimer <= 0) {
        this.achieveTimer = 1;
        this.checkAchievements();
      }
    }

    for (const p of this.particles) {
      p.life -= dt;
      p.vy += 18 * p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const f of this.floaters) {
      f.life -= dt;
      f.y -= dt * 0.8;
    }
    this.floaters = this.floaters.filter((f) => f.life > 0);
  }

  /** The guest's copy of a tank: keep a move going and show the dust, without changing anything that counts. */
  private animate(dt: number) {
    if (this.cur === this.me) this.gasNearby();
    const m = this.move;
    if (m) {
      const boost = this.boostTime > 0 ? BOOST.speed : 1;
      const speed = (m.dr < 0 ? PHYS.climb : PHYS.speed) * boost * this.speedBonus;
      this.track += speed * dt;
      this.spin += dt * 1.5;
      m.p = Math.min(0.98, m.p + speed * dt);
      if (Math.random() < dt * 8) this.smoke();
      if (boost > 1 && Math.random() < dt * 40) this.flame();
    } else if (this.dig) {
      const d = this.dig, [dc, dr] = DIRS[d.dir];
      this.spin += dt * (this.overTime > 0 ? 14 : 6);
      this.shake = 1;
      this.overTime = Math.max(0, this.overTime - dt);
      if (this.overTime > 0 && Math.random() < dt * 30) this.sparks();
      if (Math.random() < dt * 25) this.debris(this.col + 0.5 + dc * 0.55, this.row + 0.5 + dr * 0.55, this.world.get(d.c, d.r), d.r, 1);
    }
  }

  private updateTank(dt: number, inp: Input) {
    const under = this.underground;
    const drains = under && !this.creative;
    // fuel only runs out underground; on the surface you can always drive to the pump
    const powered = !this.stranded && (!drains || this.fuel > 0);
    if (this.boostTime > 0) this.boostTime = Math.max(0, this.boostTime - dt);
    if (this.boostCooldown > 0) this.boostCooldown = Math.max(0, this.boostCooldown - dt);
    this.scanTime = Math.max(0, this.scanTime - dt);
    this.scanCooldown = Math.max(0, this.scanCooldown - dt);
    this.overTime = Math.max(0, this.overTime - dt);
    this.overCooldown = Math.max(0, this.overCooldown - dt);
    this.waterCooldown = Math.max(0, this.waterCooldown - dt);
    if (!this.stranded) {
      if (this.move) this.updateMove(dt, drains);
      else if (this.dig) this.updateDig(dt, inp, powered, drains);
      if (!this.move && !this.dig) this.decide(inp, powered);
    } else if (this.t.towedBy !== null) this.updateTowed(dt);
    this.gasNearby();

    if (drains && !this.stranded) {
      this.hull = Math.max(0, this.hull - (this.wearRate + this.heatRate) * dt);
      if (!this.warned.heat && this.depth >= HEAT.from) {
        this.warned.heat = true;
        this.toast("It's getting hot down here! Cooling at the Garage keeps the heat out.", "warn");
      }
      if (this.nextToLava && this.time - this.warned.lava > 20) {
        this.warned.lava = this.time;
        this.toast("Lava! It burns your hull: keep away, or cover it with a support beam.", "warn");
      }
      if (this.fuel <= 0) {
        this.fuel = 0;
        this.outTimer += dt;
      } else this.outTimer = 0;
      if (!this.warned.fuel && this.fuel < this.tank * 0.2) {
        this.warned.fuel = true;
        this.toast("Fuel low! Head back up.", "warn");
      }
      if (!this.warned.hull && this.hull < 30) {
        this.warned.hull = true;
        this.toast("Hull damaged! Repair it at the Garage.", "warn");
      }
    } else if (!under) {
      this.warned.fuel = this.fuel < this.tank * 0.2;
      this.warned.hull = this.hull < 30;
      this.warned.heat = false;
    }
    if (!this.stranded && (this.hull <= 0 || this.outTimer > 0.8)) {
      this.stranded = true;
      this.dig = null;
      this.move = null;
      if (this.hull <= 0) this.explode();
      this.dropTow();
      this.onStranded(this.hull <= 0 ? "hull" : "fuel", this.cur);
    }
  }

  /** Driving speed from the engine, times the Prismarine bonus (see config). */
  get speedBonus() { return enginePower(this.levels.engine) * speedBonus(this.levels); }

  /** Can the tank go up from where it is? Underground it drives up an open tunnel or drills into the rock above. */
  private canClimb(): boolean {
    if (this.row < SURF) return false; // on the surface there is no "up"
    const above = this.world.get(this.col, this.row - 1);
    return above === AIR || (diggable(above) && this.canDrill(above, this.row - 1));
  }

  /** Is the drill good enough for tile t at row r? Deeper layers need a better drill, meteorite needs Obsidian. */
  canDrill(t: number, r: number): boolean {
    return this.creative || this.levels.drill >= drillNeeded(t, r);
  }

  /** Drove into rock that's too hard: say which drill it takes (not too often). */
  private tooHard(t: number, r: number) {
    if (this.time - this.warned.hard < 3) return;
    this.warned.hard = this.time;
    const need = drillNeeded(t, r), part = ["top", "middle", "bottom"][partOf(r)];
    const what = t === METEORITE ? "Meteorite" : `The rock here (${LAYERS[layerOf(r)].name}, ${part} part)`;
    this.toast(`${what} is too hard for your drill: it takes at least ${levelName(need)} (Garage → Drill).`, "warn");
  }

  /**
   * Standing still on a tile: start the next move or dig. There is no gravity: the tank
   * stays exactly where you stop it, in a shaft, a wide hall or a cave.
   */
  private decide(inp: Input, powered: boolean) {
    const d = inp.dir;
    if (!powered || !d) return;
    if (d === "up" && !this.canClimb()) {
      const above = this.world.get(this.col, this.row - 1);
      if (this.row >= SURF && diggable(above) && !this.canDrill(above, this.row - 1)) this.tooHard(above, this.row - 1);
      return;
    }
    this.dir = d;
    if (d === "left" || d === "right") this.lastSide = d;
    const [dc, dr] = DIRS[d];
    const t = this.world.get(this.col + dc, this.row + dr);
    if (t === AIR) this.startMove(dc, dr);
    else if (diggable(t)) {
      if (this.canDrill(t, this.row + dr)) this.dig = { c: this.col + dc, r: this.row + dr, dir: d };
      else this.tooHard(t, this.row + dr);
    }
  }

  /** The tank starts driving one tile; a teammate on its tow cable follows into the tile it leaves. */
  private startMove(dc: number, dr: number) {
    const from = [this.col, this.row];
    this.move = { dc, dr, p: 0 };
    this.players.forEach((t, i) => {
      if (t.towedBy !== this.cur) return;
      // finish its last step first, then follow
      if (t.move) {
        t.col += t.move.dc;
        t.row += t.move.dr;
      }
      const tc = from[0] - t.col, tr = from[1] - t.row;
      if (Math.abs(tc) + Math.abs(tr) !== 1) {
        t.move = null;
        if (tc !== 0 || tr !== 0) this.as(i, () => this.dropTow());
        return;
      }
      t.move = { dc: tc, dr: tr, p: 0 };
      t.dir = tc > 0 ? "right" : tc < 0 ? "left" : tr > 0 ? "down" : "up";
    });
  }

  /** Lets go of the tow cable (from either end). */
  private dropTow() {
    const me = this.cur;
    for (const t of this.players) if (t.towedBy === me) { t.towedBy = null; t.move = null; }
    this.t.towedBy = null;
  }

  /** A tank on the tow cable drives along behind the one pulling it (no fuel of its own needed). */
  private updateTowed(dt: number) {
    const m = this.move;
    if (!m) return;
    const speed = m.dr < 0 ? PHYS.climb : PHYS.speed;
    this.track += speed * dt;
    m.p += speed * dt;
    if (m.p < 1) return;
    this.col += m.dc;
    this.row += m.dr;
    this.move = null;
    if (this.row < SURF) {
      // pulled out on top: on the surface fuel isn't needed, so it can drive to the pump
      this.t.towedBy = null;
      this.stranded = false;
      this.outTimer = 0;
      this.dir = this.lastSide;
      this.toast("Towed to the surface! Drive to the Fuel Station.", "good");
    }
  }

  /** Use (E) next to a teammate who ran out of fuel: hook them onto the tow cable. */
  towMate(): string | null {
    const mate = this.players.findIndex((t, i) => i !== this.cur && t.stranded && t.hull > 0 && t.towedBy === null
      && Math.abs(t.col - this.col) + Math.abs(t.row - this.row) === 1);
    if (mate < 0 || this.stranded) return null;
    if (!this.towCable) return "Buy a tow cable at the Market to pull your teammate up.";
    this.players[mate].towedBy = this.cur;
    this.players[mate].move = null;
    this.onToast("You're on the tow cable: hang on!", "good", mate);
    return "Tow cable attached: drive up to the surface.";
  }

  private updateMove(dt: number, drains: boolean) {
    const m = this.move!;
    const boost = this.boostTime > 0 ? BOOST.speed : 1;
    const speed = (m.dr < 0 ? PHYS.climb : PHYS.speed) * boost * this.speedBonus;
    this.track += speed * dt;
    this.spin += dt * 1.5;
    const towing = this.players.some((t) => t.towedBy === this.cur) ? TOW_CABLE.fuel : 1;
    if (drains) this.fuel -= (m.dr < 0 ? FUEL.climb : FUEL.drive) * (boost > 1 ? BOOST.fuel : 1) * towing * dt;
    if (Math.random() < dt * 8) this.smoke();
    if (boost > 1 && Math.random() < dt * 40) this.flame();
    m.p += speed * dt;
    if (m.p >= 1) {
      this.col += m.dc;
      this.row += m.dr;
      this.move = null;
      this.stats.tiles++;
      // back on the surface after climbing: level out again
      if (this.row === SURF - 1 && this.dir === "up") this.dir = this.lastSide;
      this.arrived();
    }
  }

  /** Called on every tile the tank reaches: new layers, the deepest point, and crates to pick up. */
  private arrived() {
    const d = this.row - SURF;
    if (d > this.stats.deepest) this.stats.deepest = d;
    this.rescueCheck();
    const l = layerOf(this.row);
    if (l > 0 && !this.checkpoints[l]) this.checkpoints[l] = [this.col, this.row];
    if (l > 0 && !this.stats.layers.includes(l)) {
      this.stats.layers.push(l);
      this.onLayer(l, this.cur);
      this.checkAchievements();
    }
    const crate = this.crates.find((c) => c.c === this.col && c.r === this.row);
    if (crate) this.openCrate(crate);
  }

  private updateDig(dt: number, inp: Input, powered: boolean, drains: boolean) {
    const d = this.dig!;
    const t = this.world.get(d.c, d.r);
    if (inp.dir !== d.dir || !powered || !diggable(t) || !this.canDrill(t, d.r)) {
      this.dig = null;
      return;
    }
    const key = d.r * W + d.c;
    const over = this.overTime > 0;
    const p = (this.cracks.get(key)?.p ?? 0) + (dt * drillPower(this.levels.drill) * (over ? OVERDRIVE.power : 1)) / hardnessOf(t, d.r);
    this.spin += dt * (over ? 14 : 6);
    this.shake = over ? 1.6 : 1;
    if (drains) this.fuel -= FUEL.dig * (over ? OVERDRIVE.fuel : 1) * dt;
    if (over && Math.random() < dt * 30) this.sparks();
    const [dc, dr] = DIRS[d.dir];
    // debris flies from the spot where the drill touches the block
    const hx = this.col + 0.5 + dc * 0.55, hy = this.row + 0.5 + dr * 0.55;
    if (Math.random() < dt * 25) this.debris(hx, hy, t, d.r, 1);
    if (p >= 1) {
      this.cracks.delete(key);
      if (t === SUPPORT && this.lavaBelowBeam(d.c, d.r)) {
        // the beam was holding back lava: it's back, and you don't drive into it
        this.cracks.delete(key);
        this.setTile(d.c, d.r, LAVA);
        this.dig = null;
        this.toast("The beam is gone: the lava under it is back.", "warn");
        return;
      }
      this.setTile(d.c, d.r, AIR);
      this.openTile(d.c, d.r);
      this.debris(d.c + 0.5, d.r + 0.5, t, d.r, 10);
      this.mined(itemOf(t), d.c + 0.5, d.r + 0.3);
      this.dig = null;
      if (t === FOSSIL) this.findRelic(d.c + 0.5, d.r + 0.3, d.r);
      if (t === GAS) this.blast(d.c, d.r, "gas");
      if (this.glint?.tiles.includes(key) && isOre(t)) {
        this.mined(itemOf(t), d.c + 0.5, d.r);
        this.addFloater({ x: d.c + 0.5, y: d.r - 0.2, text: "×2", color: "#fff3b0", life: 1.4 });
        this.glint.tiles = this.glint.tiles.filter((k) => k !== key);
      }
      if (!this.stranded) this.startMove(dc, dr); // drive into the hole
    } else this.cracks.set(key, { p, t: this.time });
  }

  /** Was there lava under this support beam (from the start, or put over flowing lava)? */
  private lavaBelowBeam(c: number, r: number): boolean {
    const key = r * W + c;
    const lava = this.lavaUnder.has(key) || freshTile(this.world.seed, c, r) === LAVA;
    this.lavaUnder.delete(key);
    return lava;
  }

  /** A block just opened: lava next to it (above or beside, not below) starts to run in. */
  private openTile(c: number, r: number) {
    for (const [nc, nr] of [[c - 1, r], [c + 1, r], [c, r - 1]]) {
      if (this.world.get(nc, nr) === LAVA && !this.flows.some((f) => f.c === nc && f.r === nr)) this.flows.push({ c: nc, r: nr, d: 0, tries: 0 });
    }
  }

  /**
   * Lava runs into open tunnels, one block per step: down if it can, otherwise to both sides, at most
   * LAVA_FLOW.reach blocks from where it came from. It waits for a tank in its way (and burns it meanwhile).
   */
  private updateFlows(dt: number) {
    if (!this.flows.length || (this.flowTimer += dt) < LAVA_FLOW.step) return;
    this.flowTimer = 0;
    const next: typeof this.flows = [];
    const blocked = (c: number, r: number) =>
      this.players.some((p) => (p.col === c && p.row === r) || (p.move && p.col + p.move.dc === c && p.row + p.move.dr === r))
      || this.crates.some((k) => k.c === c && k.r === r);
    for (const f of this.flows) {
      if (this.world.get(f.c, f.r) !== LAVA || f.d >= LAVA_FLOW.reach) continue;
      const below = this.world.get(f.c, f.r + 1) === AIR && f.r + 1 < SURF + DEPTH;
      const spots = below ? [[f.c, f.r + 1]] : [[f.c - 1, f.r], [f.c + 1, f.r]];
      let waiting = false;
      for (const [c, r] of spots) {
        if (r < SURF || this.world.get(c, r) !== AIR) continue;
        if (blocked(c, r)) { waiting = true; continue; }
        this.setTile(c, r, LAVA);
        next.push({ c, r, d: f.d + 1, tries: 0 });
      }
      if (waiting && f.tries < 40) next.push({ ...f, tries: f.tries + 1 });
    }
    this.flows = next;
  }

  /** Close to a gas pocket: green wisps seep out of the rock, and a warning now and then. */
  private gasNearby() {
    if (!this.underground || Math.random() > 0.08) return;
    const c0 = this.col, r0 = this.row;
    for (let r = r0 - 2; r <= r0 + 2; r++) {
      for (let c = c0 - 2; c <= c0 + 2; c++) {
        if (this.world.get(c, r) !== GAS) continue;
        this.particles.push({
          x: c + 0.2 + Math.random() * 0.6, y: r + 0.2 + Math.random() * 0.6, vx: (Math.random() - 0.5) * 0.3, vy: -0.25 - Math.random() * 0.3,
          life: 1.1, max: 1.1, color: Math.random() < 0.5 ? "#8fe36b" : "#c6f28a", size: 0.05 + Math.random() * 0.05, grav: 0,
        });
        if (this.time - this.warned.gas > 30) {
          this.warned.gas = this.time;
          this.toast("You smell gas… one of these rocks will blow if you drill it.", "warn");
        }
        return;
      }
    }
  }

  /** Puts a tile in the mine (and tells the other player online). */
  private setTile(c: number, r: number, t: number) {
    this.world.set(c, r, t);
    this.cracks.delete(r * W + c);
    this.log?.tiles.push([r * W + c, t]);
  }

  /**
   * An explosion around (c0, r0): the 3×3 blocks there break (their rock and ore go to the tank that set
   * it off, if there's room), gas pockets in it go off too, and tanks close by are hurt.
   */
  private blast(c0: number, r0: number, cause: "gas" | "dynamite") {
    const queue: [number, number][] = [[c0, r0]];
    const done = new Set<number>();
    let gasBlasts = cause === "gas" ? 1 : 0;
    while (queue.length) {
      const [bc, br] = queue.shift()!;
      done.add(br * W + bc);
      for (let r = br - 1; r <= br + 1; r++) {
        for (let c = bc - 1; c <= bc + 1; c++) {
          const t = this.world.get(c, r);
          if (r < SURF || !diggable(t) || !this.canDrill(t, r)) continue;
          // dynamite doesn't get rid of lava: a beam over lava goes, the lava stays
          if (t === SUPPORT && this.lavaBelowBeam(c, r)) { this.setTile(c, r, LAVA); continue; }
          this.setTile(c, r, AIR);
          this.openTile(c, r);
          this.debris(c + 0.5, r + 0.5, t, r, 4);
          if (t === GAS) {
            if (!done.has(r * W + c)) queue.push([c, r]);
            gasBlasts++;
          } else if (t === FOSSIL) this.findRelic(c + 0.5, r + 0.3, r);
          else this.mined(itemOf(t), c + 0.5, r + 0.3);
        }
      }
      // fire and smoke
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 4;
        this.particles.push({
          x: bc + 0.5, y: br + 0.5, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          life: 0.4 + Math.random() * 0.5, max: 0.9, color: ["#ffef9a", "#ff8a1e", "#e0483a", "#5a5d66"][i % 4], size: 0.1 + Math.random() * 0.12, grav: 0.3,
        });
      }
    }
    // everyone close enough gets hurt; dynamite only dents the tank that lit it
    this.players.forEach((t, i) => this.as(i, () => {
      const dist = Math.hypot(this.cx - (c0 + 0.5), this.cy - (r0 + 0.5));
      let dmg = 0;
      // a bigger pocket hits harder, but never more than GAS_BLAST.max at once
      if (gasBlasts && dist < 2.6) dmg += Math.min(GAS_BLAST.max, GAS_BLAST.first + GAS_BLAST.more * (gasBlasts - 1)) * (0.5 + 0.5 * armorWear(this.levels.armor));
      if (cause === "dynamite" && i === this.cur) dmg += DYNAMITE.selfDamage;
      if (this.creative || dmg <= 0 || t.stranded) return;
      this.hull = Math.max(0, this.hull - dmg);
      this.shake = 3;
      if (gasBlasts) this.toast(`Gas explosion! −${Math.round(dmg)}% hull`, "warn");
    }));
  }

  /** Rock you started drilling but left alone slowly grows back together. */
  private healCracks(dt: number) {
    for (const [key, c] of this.cracks) {
      if (this.players.some((p) => p.dig && key === p.dig.r * W + p.dig.c)) continue;
      if (this.time - c.t < CRACK_HEAL.after) continue;
      c.p -= CRACK_HEAL.rate * dt;
      if (c.p <= 0) this.cracks.delete(key);
    }
  }

  private smoke() {
    const [dc, dr] = DIRS[this.dir];
    this.particles.push({
      x: this.cx - dc * 0.45, y: this.cy - dr * 0.45 - (this.underground ? 0 : 0.2), vx: (Math.random() - 0.5) * 0.4, vy: -0.6 - Math.random() * 0.4,
      life: 0.7, max: 0.7, color: "#8c8f96", size: 0.06 + Math.random() * 0.05, grav: 0,
    });
  }

  /** Overdrive: sparks fly off the drill tip. */
  private sparks() {
    const [dc, dr] = DIRS[this.dir];
    const x = this.col + 0.5 + dc * 0.75, y = this.row + 0.5 + dr * 0.75;
    this.particles.push({
      x, y, vx: (Math.random() - 0.5) * 5 - dc * 2, vy: (Math.random() - 0.5) * 5 - dr * 2 - 1,
      life: 0.3, max: 0.3, color: Math.random() < 0.5 ? "#fff3b0" : "#ffb02e", size: 0.04 + Math.random() * 0.04, grav: 0.6,
    });
  }

  /** Flames out of the back while the boost is on. */
  private flame() {
    const [dc, dr] = DIRS[this.dir];
    this.particles.push({
      x: this.cx - dc * 0.5 + (Math.random() - 0.5) * 0.15, y: this.cy - dr * 0.5 + (Math.random() - 0.5) * 0.15,
      vx: -dc * (2 + Math.random() * 2), vy: -dr * (2 + Math.random() * 2),
      life: 0.25, max: 0.25, color: Math.random() < 0.5 ? "#ff8a1e" : "#ffe07a", size: 0.1 + Math.random() * 0.08, grav: 0,
    });
  }

  private explode() {
    this.letGoOfMiner();
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 5;
      this.particles.push({
        x: this.cx, y: this.cy, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 2,
        life: 0.6 + Math.random() * 0.6, max: 1.2, color: ["#ff8a1e", "#ffd21f", "#5a5d66", "#2a2d35"][i % 4], size: 0.08 + Math.random() * 0.1, grav: 1,
      });
    }
    this.shake = 3;
  }

  private debris(x: number, y: number, tile: number, row: number, n: number) {
    const item = itemOf(tile);
    const rock = itemOf(materialAt(row));
    for (let i = 0; i < n; i++) {
      const id = item && ITEMS[item].kind !== "rock" && Math.random() < 0.5 ? item : rock ?? item;
      this.particles.push({
        x, y, vx: (Math.random() - 0.5) * 4, vy: -Math.random() * 4,
        life: 0.4 + Math.random() * 0.4, max: 0.8, color: id ? ITEMS[id].color : "#777", size: 0.05 + Math.random() * 0.06, grav: 1,
      });
    }
  }

  /** A block broke: count it for the stats and put it in the cargo hold if there is room. */
  private mined(item: ItemId | null, x: number, y: number) {
    if (!item) return;
    const def = ITEMS[item];
    if (def.kind === "ore" || def.kind === "gem") {
      this.stats.ores++;
      this.stats.mined[item] = (this.stats.mined[item] ?? 0) + 1;
    }
    if (this.carried >= this.cargoCap) {
      if (this.time - this.warned.full > 2.5) {
        this.warned.full = this.time;
        this.toast("Cargo full! Press I to drop some rocks.", "warn");
      }
      return;
    }
    this.addItem(item);
    if (def.kind !== "rock") this.addFloater({ x, y, text: `+${def.name}`, color: def.color, life: 1.4 });
  }

  private addFloater(f: Floater) {
    this.floaters.push(f);
    this.log?.floaters.push({ ...f });
  }

  /** A fossil stone broke: a fossil or relic from around that depth (deeper finds are rarer and worth more). */
  private findRelic(x: number, y: number, row: number) {
    const can = RELICS.filter((r) => row - SURF >= r.from);
    if (!can.length) return;
    let pick = Math.random() * can.reduce((n, r) => n + r.weight, 0);
    const r = can.find((c) => (pick -= c.weight) < 0) ?? can[0];
    // a find always fits, even in a full cargo hold
    this.addItem(r.id);
    this.stats.found[r.id] = (this.stats.found[r.id] ?? 0) + 1;
    const def = ITEMS[r.id];
    this.addFloater({ x, y: y - 0.3, text: `★ ${def.name}!`, color: def.color, life: 2.4 });
    this.toast(`You found a rare ${def.name}! Sell it at the Market or keep it.`, "good");
    this.onPing("relic", this.cur);
    this.checkAchievements();
  }

  /** Reports achievement tiers reached since the last check, and pays their rewards. */
  checkAchievements() {
    if (this.creative) return; // creative runs don't count
    if (!this.stats.cleared && this.world.version !== this.leftVersion && this.time - this.leftAt > 5) {
      this.leftVersion = this.world.version;
      this.leftAt = this.time;
      this.leftCount = this.blocksLeft();
      if (this.leftCount === 0) this.stats.cleared = 1;
    }
    if (this.stats.cleared && !this.swept) {
      this.swept = this.shadow = this.crown = true;
      if (!this.moleHats.includes("crown")) this.moleHats = [...this.moleHats, "crown"];
      this.toast("100% cleared! The Shadow skin and a crown for your tank and mole are yours (Paint Shop).", "good");
    }
    for (const a of ACHIEVEMENTS) {
      const n = tiersReached(a, this.stats, this.daysAlive);
      const had = this.achieved[a.id] ?? 0;
      if (n > had) {
        this.achieved[a.id] = n;
        let reward = 0;
        for (let t = had + 1; t <= n; t++) reward += rewardOf(a, t);
        reward = Math.round(reward * this.moneyMult);
        this.money += reward;
        this.onAchievement(a, n, reward);
      }
    }
    if (!this.allDone && ACHIEVEMENTS.every((a) => (this.achieved[a.id] ?? 0) >= a.tiers.length)) {
      this.allDone = this.pickaxe = true;
      this.toast("Every achievement done! Your mole gets a pickaxe to carry (Paint Shop).", "good");
    }
  }

  /** Something happens nearby: a vein of ore starts to glint, or you hear an old miner's crate. */
  private randomEvent() {
    if (Math.random() < 0.5 && this.glintVein()) return;
    if (!this.buryCrate()) this.glintVein();
  }

  /** The ores closest to the tank (within 8 tiles) glint for 40 seconds and give double. */
  private glintVein(): boolean {
    const near: [number, number][] = [];
    for (let r = this.row - 8; r <= this.row + 8; r++) {
      for (let c = this.col - 8; c <= this.col + 8; c++) {
        if (isOre(this.world.get(c, r))) near.push([r * W + c, Math.hypot(c - this.col, r - this.row)]);
      }
    }
    if (!near.length) return false;
    near.sort((a, b) => a[1] - b[1]);
    this.glint = { tiles: near.slice(0, 6).map((n) => n[0]), until: this.time + 40 };
    this.toast("A rich vein glints nearby! Its ore gives double for a while.", "good");
    return true;
  }

  /** An old miner's crate is buried 5-12 tiles away: some money and a handful of ore. */
  private buryCrate(): boolean {
    for (let tries = 0; tries < 30; tries++) {
      const a = Math.random() * Math.PI * 2, d = 5 + Math.random() * 7;
      const c = Math.round(this.col + Math.cos(a) * d), r = Math.round(this.row + Math.sin(a) * d);
      const t = this.world.get(c, r);
      if (r < SURF + 2 || c < 1 || c > W - 2 || r > H - 2 || !(t === AIR || ROCKS.includes(t))) continue;
      if (this.crates.some((k) => k.c === c && k.r === r)) continue;
      if (t !== AIR) this.setTile(c, r, AIR);
      // a few ores from around this depth (never better than gold) and a little money
      const ores = (Object.keys(ORE_FROM) as ItemId[])
        .filter((id) => ORE_FROM[id]! <= Math.max(1, r - SURF) && ITEMS[id].value <= ITEMS[CRATE.best].value);
      const id = ores[Math.floor(Math.random() * ores.length)] ?? "coal";
      const slots = emptySlots();
      slots[0] = { id, n: 1 + Math.floor(Math.random() * CRATE.items) };
      const money = Math.min(CRATE.money, Math.round((50 + (r - SURF) * 0.2 + Math.random() * 50) / 10) * 10);
      this.crates.push({ c, r, slots, money });
      this.toast("You hear a rattle… an old miner's crate is buried nearby. Look for the glow!", "good");
      return true;
    }
    return false;
  }

  /** A new day: contracts that ran out go, and new ones fill the list up to three. */
  private newContracts() {
    const first = this.contractDay === 0;
    this.contractDay = this.day;
    this.contracts = this.contracts.filter((c) => c.until >= this.day);
    // only ores you can reach (or almost): cheap ones in big numbers, rare ones a few at a time
    const can = (Object.keys(ORE_FROM) as ItemId[]).filter((id) => ORE_FROM[id]! <= this.stats.deepest + 60);
    let added = 0;
    while (this.contracts.length < MAX_CONTRACTS && can.length) {
      const item = can[Math.floor(Math.random() * can.length)];
      if (this.contracts.some((c) => c.item === item)) {
        if (can.length <= this.contracts.length) break;
        continue;
      }
      const value = ITEMS[item].value;
      // never more than fits in the cargo hold
      const most = Math.max(2, Math.floor(this.cargoCap * 0.8));
      const n = Math.max(2, Math.min(40, most, Math.round(160 / Math.sqrt(value) * (0.8 + Math.random() * 0.4))));
      const reward = Math.round((n * value * CONTRACT_BONUS) / 10) * 10;
      this.contracts.push({ item, n, reward, until: this.day + Math.floor(Math.random() * 3) });
      added++;
    }
    if (added && !first) this.onToast("New contracts at the Market!", "good");
  }

  /** Delivers contract i from the current tank's cargo. Returns the money paid, or 0. */
  deliverContract(i: number): number {
    const c = this.contracts[i];
    if (!c || c.until < this.day || this.count(c.item) < c.n) return 0;
    let left = c.n;
    for (let k = 0; k < this.slots.length && left > 0; k++) {
      const st = this.slots[k];
      if (st?.id !== c.item) continue;
      const take = Math.min(left, st.n);
      st.n -= take;
      left -= take;
      if (st.n <= 0) this.slots[k] = null;
    }
    const pay = Math.round(c.reward * this.moneyMult);
    this.money += pay;
    this.stats.earned += pay;
    this.stats.contracts++;
    this.contracts.splice(i, 1);
    this.checkAchievements();
    return pay;
  }

  /** Every part has reached Prismarine: you may start over with a prestige level (not in creative). */
  get canPrestige() {
    return !this.creative && UPGRADES.every((u) => tierOf(this.levels[u.key]) >= PRISMARINE);
  }

  /** New Game+: a new mine and a fresh start, one prestige level higher; unlocked paints stay. */
  doPrestige(): boolean {
    if (!this.canPrestige) return false;
    const level = this.prestige + 1, paints = [...this.paints];
    this.reset("sandbox");
    this.prestige = level;
    this.paints = paints;
    return true;
  }

  /** Prestige makes everything you earn worth more (+10% per level). */
  get moneyMult() { return 1 + 0.1 * this.prestige; }

  // ---------------------------------------------------------------- cargo

  /** Total number of items carried (this is what the cargo hold limits). */
  get carried() {
    return this.slots.reduce((s, st) => s + (st?.n ?? 0), 0);
  }

  /** Puts an item on its stack, or on the first free slot. */
  private addItem(id: ItemId, n = 1) {
    const st = this.slots.find((x) => x?.id === id);
    if (st) st.n += n;
    else {
      const i = this.slots.indexOf(null);
      if (i >= 0) this.slots[i] = { id, n };
    }
  }

  /** A few colours of what is in the hopper, for drawing the ore pile. */
  cargoColors(): string[] {
    return this.slots.flatMap((st) => (st && ITEMS[st.id].kind !== "tool" ? Array(Math.min(st.n, 2)).fill(ITEMS[st.id].color) : [])).slice(0, 6);
  }

  /** Items in the tank grouped by type, cheapest first. */
  counts(): [ItemId, number][] {
    const m = new Map<ItemId, number>();
    for (const st of this.slots) if (st) m.set(st.id, (m.get(st.id) ?? 0) + st.n);
    return ITEM_ORDER.filter((id) => m.has(id)).map((id) => [id, m.get(id)!]);
  }

  count(id: ItemId) {
    return this.slots.reduce((s, st) => s + (st?.id === id ? st.n : 0), 0);
  }

  cargoValue() {
    return this.slots.reduce((s, st) => s + (st ? st.n * ITEMS[st.id].value : 0), 0);
  }

  /** Throws away `amount` items from slot i (all of them when left out). */
  drop(i: number, amount?: number): Stack | null {
    const st = this.slots[i];
    if (!st) return null;
    const n = Math.max(1, Math.min(st.n, Math.floor(amount ?? st.n)));
    st.n -= n;
    if (st.n <= 0) this.slots[i] = null;
    return { id: st.id, n };
  }

  /** Moves a stack to another slot: swaps with what is there, or merges the same item. */
  moveSlot(from: number, to: number) {
    if (from === to) return;
    const a = this.slots[from], b = this.slots[to];
    if (a && b && a.id === b.id) {
      b.n += a.n;
      this.slots[from] = null;
    } else {
      this.slots[from] = b;
      this.slots[to] = a;
    }
  }

  /** Leaves the cargo in a crate at the current spot (merged with a crate that is already there). */
  private leaveCrate() {
    if (!this.slots.some(Boolean)) return;
    let crate = this.crates.find((c) => c.c === this.col && c.r === this.row);
    if (!crate) this.crates.push((crate = { c: this.col, r: this.row, slots: emptySlots() }));
    for (const st of this.slots) {
      if (!st) continue;
      const same = crate.slots.find((x) => x?.id === st.id);
      if (same) same.n += st.n;
      else {
        const i = crate.slots.indexOf(null);
        if (i >= 0) crate.slots[i] = { ...st };
      }
    }
    this.slots = emptySlots();
  }

  /** Takes what fits from a crate; the rest stays inside. */
  private openCrate(crate: Crate) {
    this.onPing("crate", this.cur);
    if (crate.money) {
      const pay = Math.round(crate.money * this.moneyMult);
      crate.money = 0;
      this.money += pay;
      this.stats.earned += pay;
      this.addFloater({ x: this.cx, y: this.cy - 0.8, text: `+€${pay.toLocaleString("en-US")}`, color: "#ffd21f", life: 2 });
      this.toast(`An old miner's crate: +€${pay.toLocaleString("en-US")}!`, "good");
    }
    let took = 0;
    for (let i = 0; i < crate.slots.length; i++) {
      const st = crate.slots[i];
      if (!st) continue;
      const n = Math.min(st.n, this.cargoCap - this.carried);
      if (n <= 0) break;
      this.addItem(st.id, n);
      st.n -= n;
      took += n;
      if (st.n <= 0) crate.slots[i] = null;
    }
    if (!crate.slots.some(Boolean)) this.crates = this.crates.filter((c) => c !== crate);
    if (took && crate.money === 0) this.addFloater({ x: this.cx, y: this.cy - 0.4, text: `+${took} items`, color: "#ffd21f", life: 1.6 });
    else if (took) {
      this.addFloater({ x: this.cx, y: this.cy - 0.4, text: `+${took} recovered`, color: "#ffd21f", life: 1.6 });
      this.toast(crate.slots.some(Boolean) ? "Cargo recovered, but some is still in the crate." : "Cargo recovered!", "good");
    } else if (crate.slots.some(Boolean)) this.toast("Your cargo hold is full: the crate stays here.", "warn");
  }

  // ---------------------------------------------------------------- tools (right-click → Use)

  /** Uses one tool from inventory slot i. Returns a message for the player, or null if nothing happened. */
  useItem(i: number): string | null {
    const st = this.slots[i];
    if (!st || ITEMS[st.id].kind !== "tool") return null;
    let msg: string;
    if (st.id === "teleport") {
      if (this.stranded && this.hull <= 0) return null;
      this.toSpawn(MARKET_DOOR);
      this.stranded = false;
      this.outTimer = 0;
      msg = "Teleported to the market.";
    } else if (st.id === "dynamite") {
      if (this.building() || (this.row < SURF && this.col >= BUILDINGS[0].c0 - 1 && this.col <= BUILDINGS[BUILDINGS.length - 1].c1 + 1)) return "Not next to the shops!";
      this.blast(this.col, this.row, "dynamite");
      if (this.worm?.segs.some(([c, r]) => Math.hypot(c - this.col, r - this.row) <= 2.5)) this.hurtWorm(WORM.dynamite, "dynamite");
      msg = "Boom!";
    } else if (st.id === "beacon") {
      if (!this.underground) return "Place a lift beacon underground.";
      this.beacons.push([this.col, this.row]);
      if (this.beacons.length > BEACONS) this.beacons.shift();
      msg = `Lift beacon placed at ${this.depth * 10} m. Teleport here from the Market.`;
    } else if (st.id === "support") {
      const [dc, dr] = DIRS[this.dir];
      const c = this.col + dc, r = this.row + dr;
      const t = this.world.get(c, r);
      const taken = this.players.some((p) => (p.col === c && p.row === r) || (p.move && p.col + p.move.dc === c && p.row + p.move.dr === r))
        || this.crates.some((k) => k.c === c && k.r === r);
      if (r < SURF || r >= SURF + DEPTH || (t !== AIR && t !== LAVA) || taken) return "Face an open spot (or lava) to put a support beam there.";
      if (t === LAVA) this.lavaUnder.add(r * W + c);
      this.setTile(c, r, SUPPORT);
      msg = t === LAVA ? "Lava covered with a support beam." : "Support beam placed.";
    } else if (st.id === "repairkit") {
      if (this.hull >= HULL.max) return "Your hull is already fully repaired.";
      this.hull = Math.min(HULL.max, this.hull + REPAIR_KIT_HULL);
      msg = `Repaired +${REPAIR_KIT_HULL}% hull.`;
    } else {
      if (this.fuel >= this.tank) return "Your tank is already full.";
      this.fuel = Math.min(this.tank, this.fuel + this.tank * JERRYCAN_FUEL);
      this.outTimer = 0;
      if (this.stranded && this.hull > 0) {
        this.stranded = false;
        this.dropTow();
      }
      msg = `Added ${Math.round(JERRYCAN_FUEL * 100)}% fuel.`;
    }
    this.drop(i, 1);
    return msg;
  }

  // ---------------------------------------------------------------- shops

  private pay(price: number): boolean {
    if (this.money < price) return false;
    this.money -= price;
    return true;
  }

  sell(id?: ItemId): number {
    let total = 0;
    this.slots = this.slots.map((st) => {
      if (!st || (id && st.id !== id) || ITEMS[st.id].kind === "tool") return st;
      total += st.n * ITEMS[st.id].value;
      return null;
    });
    total = Math.round(total * this.moneyMult);
    this.money += total;
    this.stats.earned += total;
    this.checkAchievements();
    return total;
  }

  /** Market price of an item; dynamite costs more for every layer you have reached. */
  toolPrice(id: ToolId) {
    const base = id !== "dynamite" ? TOOL_PRICE[id] : TOOL_PRICE.dynamite + DYNAMITE.perLayer * layerOf(SURF + this.stats.deepest);
    return Math.round(base * this.discount("market"));
  }

  buyTool(id: ToolId): boolean {
    if (this.carried >= this.cargoCap || !this.pay(this.toolPrice(id))) return false;
    this.addItem(id);
    return true;
  }

  buyTowCable(): boolean {
    if (this.towCable || !this.pay(TOW_CABLE.price)) return false;
    this.towCable = true;
    return true;
  }

  /** Price of the next LED level, or null at the top. */
  ledPrice(): number | null { return this.led >= MAX_LED ? null : LED.prices[this.led]; }

  /** One LED level up: further light and a less dark mine. */
  buyLed(): boolean {
    const price = this.ledPrice();
    if (price === null || !this.pay(price)) return false;
    this.led++;
    return true;
  }

  /** Takes lift beacon i away again (Market → Teleports), for BEACON_REMOVE. */
  removeBeacon(i: number): boolean {
    if (!this.beacons[i] || !this.pay(this.creative ? 0 : BEACON_REMOVE)) return false;
    this.beacons = this.beacons.filter((_, k) => k !== i);
    return true;
  }

  buyBoost(): boolean {
    if (this.boostOwned || !this.pay(BOOST.price)) return false;
    this.boostOwned = true;
    this.autoEquip("boost");
    return true;
  }

  buyScanner(): boolean {
    if (this.scannerOwned || !this.pay(SCANNER.price)) return false;
    this.scannerOwned = true;
    this.autoEquip("scanner");
    return true;
  }

  buyWater(): boolean {
    if (this.waterOwned || !this.pay(WATER.price)) return false;
    this.waterOwned = true;
    this.autoEquip("water");
    return true;
  }

  buyOverdrive(): boolean {
    if (this.overdriveOwned || !this.pay(OVERDRIVE.price)) return false;
    this.overdriveOwned = true;
    this.autoEquip("overdrive");
    return true;
  }

  /** Cooldown of a skill in seconds: shorter for every upgrade level. */
  cooldownOf(id: SkillId): number {
    if (id === "water") return WATER.cooldown;
    const base = id === "boost" ? BOOST.cooldown : id === "scanner" ? SCANNER.cooldown : OVERDRIVE.cooldown;
    return base - SKILL_UPGRADE.cut[this.skillLevel[id]];
  }

  /** How long a skill lasts once used, in seconds. */
  durationOf(id: SkillId): number {
    return id === "boost" ? BOOST.duration : id === "scanner" ? SCANNER.duration : id === "water" ? 1 : OVERDRIVE.duration;
  }

  /** Seconds a skill still runs, and seconds until it can be used again. */
  skillTimers(id: SkillId): [number, number] {
    return id === "boost" ? [this.boostTime, this.boostCooldown] : id === "scanner" ? [this.scanTime, this.scanCooldown]
      : id === "water" ? [0, this.waterCooldown] : [this.overTime, this.overCooldown];
  }

  /** How many lava blocks the Water Cannon cools at once (one more per upgrade). */
  get waterBlocks() { return WATER.blocks + this.skillLevel.water; }

  /** Water Cannon: the nearest lava blocks within reach (the ones in front of the tank first) turn into open space. */
  tryWater(): boolean {
    if (!this.waterOwned || this.waterCooldown > 0 || this.stranded) return false;
    const [dc, dr] = DIRS[this.dir], fx = this.col + dc * 0.6, fy = this.row + dr * 0.6, R = Math.ceil(WATER.reach);
    const lava: [number, number, number][] = [];
    for (let r = this.row - R; r <= this.row + R; r++) {
      for (let c = this.col - R; c <= this.col + R; c++) {
        // the lava floor at the very bottom doesn't cool
        if (this.world.get(c, r) !== LAVA || r >= SURF + DEPTH) continue;
        // aim at the worm first: its body counts as closer
        const dist = Math.hypot(c - fx, r - fy) - (this.worm?.segs.some(([wc, wr]) => wc === c && wr === r) ? 2 : 0);
        if (dist <= WATER.reach) lava.push([c, r, dist]);
      }
    }
    if (!lava.length) {
      this.toast("No lava within reach of the water cannon.", "warn");
      return false;
    }
    lava.sort((a, b) => a[2] - b[2]);
    const cooled = lava.slice(0, this.waterBlocks);
    const hits = this.worm ? cooled.filter(([c, r]) => this.worm!.segs.some(([wc, wr]) => wc === c && wr === r)).length : 0;
    if (hits) this.hurtWorm(hits * WORM.water, "water");
    for (const [c, r] of cooled) {
      this.setTile(c, r, AIR);
      this.lavaUnder.delete(r * W + c);
      for (let i = 0; i < 14; i++) {
        this.particles.push({
          x: c + 0.5, y: r + 0.5, vx: (Math.random() - 0.5) * 2, vy: -1 - Math.random() * 2,
          life: 0.8 + Math.random() * 0.6, max: 1.4, color: i % 3 ? "#e8eef5" : "#7cc4ff", size: 0.08 + Math.random() * 0.08, grav: -0.2,
        });
      }
    }
    this.waterCooldown = WATER.cooldown;
    this.addFloater({ x: this.cx, y: this.cy - 0.7, text: "Psssh!", color: "#7cc4ff", life: 1.4 });
    return true;
  }

  /** Price of the next upgrade of a skill, or null when it is at the top level. */
  skillUpgradePrice(id: SkillId): number | null {
    const lv = this.skillLevel[id];
    return lv >= MAX_SKILL_LEVEL ? null : SKILL_UPGRADE.prices[lv];
  }

  /** Garage → Skills: a shorter cooldown for a skill the team owns (three levels). */
  upgradeSkill(id: SkillId): boolean {
    const price = this.skillUpgradePrice(id);
    if (!this.ownsSkill(id) || price === null || !this.pay(price)) return false;
    this.skillLevel = { ...this.skillLevel, [id]: this.skillLevel[id] + 1 };
    return true;
  }

  /** Whether the team has bought this skill. */
  ownsSkill(id: SkillId) {
    return id === "boost" ? this.boostOwned : id === "scanner" ? this.scannerOwned : id === "water" ? this.waterOwned : this.overdriveOwned;
  }

  /** Puts an owned skill in a slot of the current tank (null empties it); if it was in the other slot, they swap. */
  equipSkill(slot: number, id: SkillId | null): boolean {
    if (slot < 0 || slot >= SKILL_SLOTS || (id && !this.ownsSkill(id))) return false;
    const s = [...this.skills];
    const other = id ? s.indexOf(id) : -1;
    if (other >= 0 && other !== slot) s[other] = s[slot];
    s[slot] = id;
    this.skills = s;
    return true;
  }

  /** A newly bought skill goes in a free slot. */
  private autoEquip(id: SkillId) {
    if (!this.ownsSkill(id) || this.skills.includes(id)) return;
    const free = this.skills.indexOf(null);
    if (free >= 0) this.equipSkill(free, id);
  }

  /** Uses the skill in slot 0 or 1. Returns false if the slot is empty or the skill isn't ready. */
  useSkill(slot: number): boolean {
    const id = this.skills[slot];
    if (id === "boost") return this.tryBoost();
    if (id === "scanner") return this.tryScan();
    if (id === "overdrive") return this.tryOverdrive();
    if (id === "water") return this.tryWater();
    return false;
  }

  /** Skill slots from a save: owned skills only; an old save without slots fills them with what was bought. */
  private loadSkills(saved: unknown) {
    this.skills = Array.isArray(saved) ? okSkills(saved).map((id) => (id && this.ownsSkill(id) ? id : null)) : [null, null];
    if (!Array.isArray(saved)) for (const id of SKILL_IDS) this.autoEquip(id);
  }

  /** Q: a sonar pulse that shows what's hidden around the tank for a few seconds. */
  tryScan(): boolean {
    if (!this.scannerOwned || this.scanCooldown > 0 || (this.stranded && this.hull <= 0)) return false;
    this.scanTime = SCANNER.duration;
    this.scanCooldown = this.cooldownOf("scanner");
    return true;
  }

  /** R: the drill runs much faster for a few seconds, then cools down. */
  tryOverdrive(): boolean {
    if (!this.overdriveOwned || this.overCooldown > 0 || this.stranded) return false;
    this.overTime = OVERDRIVE.duration;
    this.overCooldown = this.cooldownOf("overdrive");
    return true;
  }

  /** Shift: double speed for a few seconds, then a cooldown. */
  tryBoost(): boolean {
    if (!this.boostOwned || this.boostCooldown > 0 || this.stranded) return false;
    this.boostTime = BOOST.duration;
    this.boostCooldown = this.cooldownOf("boost");
    return true;
  }

  /** Fee to teleport to a layer's checkpoint: more for deeper layers. */
  teleportFee(layer: number) { return this.creative ? 0 : (50 + (LAYERS[layer].from * METERS_PER_TILE) / 5) * 2; }

  teleportTo(layer: number): boolean {
    const cp = this.checkpoints[layer];
    if (!cp || !this.pay(this.teleportFee(layer))) return false;
    this.jumpTo(cp[0], cp[1]);
    return true;
  }

  /** Teleport to lift beacon i. */
  teleportBeacon(i: number): boolean {
    const b = this.beacons[i];
    if (!b || !this.pay(this.beaconFee(i))) return false;
    this.jumpTo(b[0], b[1]);
    return true;
  }

  beaconFee(i: number) {
    const b = this.beacons[i];
    return this.creative || !b ? 0 : (50 + (Math.max(0, b[1] - SURF) * METERS_PER_TILE) / 5) * 2;
  }

  /** Puts the tank on a spot it teleports to; the spot is opened up if it was filled in since. */
  private jumpTo(c: number, r: number) {
    this.letGoOfMiner();
    if (this.world.get(c, r) !== AIR) this.setTile(c, r, AIR);
    this.col = c;
    this.row = r;
    this.move = this.dig = null;
    this.dir = "down";
    this.dropTow();
  }

  // ---------------------------------------------------------------- lost miners and residents

  /** Price factor at a shop today: 1, or less when a resident gave a discount there. */
  discount(shop: "fuel" | "garage" | "market"): number {
    const o = this.offer;
    return o && o.kind === shop && o.day === this.day ? 1 - o.pct : 1;
  }

  /** Every morning: maybe a miner gets trapped somewhere you can reach, and maybe a resident offers something. */
  private morning() {
    if (this.creative) return;
    if (!this.lost && this.stats.deepest >= RESCUE.from && Math.random() < RESCUE.chance) this.trapMiner();
    this.offer = null;
    if (this.residents.length && Math.random() < RESCUE.offerChance) {
      const by = this.residents[Math.floor(Math.random() * this.residents.length)];
      const kinds = ["fuel", "garage", "market", "tip"] as const;
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      if (kind === "tip") {
        const spot = this.tipCrate();
        if (spot) {
          this.offer = { by: by.name, kind, pct: 0, c: spot[0], r: spot[1], day: this.day };
          this.onToast(`☀ ${by.name}: "I once hid a crate at ${(spot[1] - SURF) * METERS_PER_TILE} m. Look for the glow!" (marked on your depth meter)`, "good");
        }
      } else {
        const pct = Math.round((RESCUE.pct[0] + Math.random() * (RESCUE.pct[1] - RESCUE.pct[0])) * 20) / 20;
        this.offer = { by: by.name, kind, pct, c: 0, r: 0, day: this.day };
        this.onToast(`☀ ${by.name}: "${Math.round(pct * 100)}% off ${SHOP_NAMES[kind]} today, just for you!"`, "good");
      }
    }
  }

  /** A miner gets trapped in a small cave somewhere between half your depth and a bit deeper than you've been. */
  private trapMiner() {
    const used = new Set([...this.residents.map((r) => r.name)]);
    const names = MINER_NAMES.filter((n) => !used.has(n));
    const name = names.length ? names[Math.floor(Math.random() * names.length)] : `Miner ${this.residents.length + 1}`;
    for (let tries = 0; tries < 60; tries++) {
      const r = SURF + Math.floor(this.stats.deepest * 0.5 + Math.random() * (this.stats.deepest * 0.5 + 40));
      const c = 6 + Math.floor(Math.random() * (W - 12));
      if (r > SURF + DEPTH - 6 || r < SURF + 40) continue;
      // a 3×2 pocket of rock, with no lava or gas around it
      let ok = true;
      for (let rr = r - 2; rr <= r + 1 && ok; rr++) for (let cc = c - 2; cc <= c + 2 && ok; cc++) {
        const t = this.world.get(cc, rr);
        if (t === LAVA || t === GAS || t === AIR) ok = false;
      }
      if (!ok) continue;
      for (let rr = r - 1; rr <= r; rr++) for (let cc = c - 1; cc <= c + 1; cc++) this.setTile(cc, rr, AIR);
      this.lost = { c, r, name, look: Math.floor(Math.random() * 1440), carriedBy: null };
      this.onToast(`📡 SOS! ${name} is trapped at ${(r - SURF) * METERS_PER_TILE} m. Dig there and pull them up with a Tow Cable.`, "warn");
      return;
    }
  }

  /** A resident's tip: a crate with some money and ore buried at a depth you know, marked on the depth meter. */
  private tipCrate(): [number, number] | null {
    for (let tries = 0; tries < 40; tries++) {
      const r = SURF + 40 + Math.floor(Math.random() * Math.max(20, this.stats.deepest - 40));
      const c = 3 + Math.floor(Math.random() * (W - 6));
      if (!ROCKS.includes(this.world.get(c, r)) || this.crates.some((k) => k.c === c && k.r === r)) continue;
      const ores = (Object.keys(ORE_FROM) as ItemId[]).filter((id) => ORE_FROM[id]! <= r - SURF && ITEMS[id].kind !== "bar" && ITEMS[id].value <= ITEMS[CRATE.best].value);
      const slots = emptySlots();
      slots[0] = { id: ores[Math.floor(Math.random() * ores.length)] ?? "coal", n: 1 + Math.floor(Math.random() * CRATE.items) };
      this.setTile(c, r, AIR);
      this.crates.push({ c, r, slots, money: Math.min(CRATE.money, Math.round((80 + (r - SURF) * 0.2) / 10) * 10) });
      return [c, r];
    }
    return null;
  }

  /** On every tile: next to the trapped miner, they grab the tow cable; on the surface with them, they're rescued. */
  private rescueCheck() {
    const m = this.lost;
    if (!m) return;
    if (m.carriedBy === null && Math.abs(this.col - m.c) + Math.abs(this.row - m.r) <= 1) {
      if (this.towCable) {
        m.carriedBy = this.cur;
        this.toast(`${m.name} grabs your tow cable! Drive up to the surface.`, "good");
      } else if (this.time - this.warned.hard > 3) {
        this.warned.hard = this.time;
        this.toast(`${m.name} can't climb out alone: buy a Tow Cable at the Market to pull them up.`, "warn");
      }
    }
    if (m.carriedBy === this.cur && this.row < SURF) {
      const pay = Math.round((RESCUE.base + (m.r - SURF) * RESCUE.perRow) * this.moneyMult);
      this.money += pay;
      this.stats.earned += pay;
      this.residents = [...this.residents, { name: m.name, look: m.look, from: m.r - SURF }];
      this.lost = null;
      this.onPing("relic", this.cur);
      this.toast(`${m.name} is safe! +€${pay.toLocaleString("en-US")}. They'll live in town now and help you out.`, "good");
    }
  }

  /** The tank lost the miner on its cable (teleported or destroyed): they're back in their cave. */
  private letGoOfMiner() {
    if (this.lost?.carriedBy === this.cur) {
      this.lost.carriedBy = null;
      this.toast(`${this.lost.name} slipped off the cable and is back in the cave.`, "warn");
    }
  }

  /** Residents, the lost miner, today's offer and the mole from a save or the host, checked. */
  private applyFriends(s: Partial<SaveData>, sameMine: boolean, live = false) {
    const okLook = (v: unknown) => (Number.isInteger(v) ? Math.max(0, Math.min(100000, v as number)) : 0);
    this.residents = Array.isArray(s.residents)
      ? s.residents.filter((r) => r && typeof r.name === "string").slice(0, 30)
        .map((r) => ({ name: r.name.slice(0, 20), look: okLook(r.look), from: okLook(r.from) })) : [];
    const l = s.lost;
    this.lost = sameMine && l && typeof l.name === "string" && Number.isInteger(l.c) && Number.isInteger(l.r) && l.c > 0 && l.c < W - 1 && l.r > SURF && l.r < SURF + DEPTH
      ? { c: l.c, r: l.r, name: l.name.slice(0, 20), look: okLook(l.look), carriedBy: live && (l.carriedBy === 0 || l.carriedBy === 1) ? l.carriedBy : null } : null;
    const o = s.offer;
    this.offer = o && typeof o.by === "string" && ["fuel", "garage", "market", "tip"].includes(o.kind) && Number.isInteger(o.day)
      ? { by: o.by.slice(0, 20), kind: o.kind, pct: Math.max(0, Math.min(0.5, Number(o.pct) || 0)), c: okLook(o.c), r: okLook(o.r), day: o.day } : null;
    this.mole = Number.isInteger(s.mole) ? Math.max(0, Math.min(MOLE.prices.length, s.mole!)) : 0;
    this.moleHats = okList(s.moleHats, (id) => !!moleHatById(id));
    this.moleHat = typeof s.moleHat === "string" && this.moleHats.includes(s.moleHat) ? s.moleHat : null;
    this.swept = !!s.swept;
    this.shadow = this.swept && !!s.shadow;
    this.crown = this.swept && !!s.crown;
    this.allDone = !!s.allDone;
    this.pickaxe = this.allDone && !!s.pickaxe;
  }

  // ---------------------------------------------------------------- the mole

  /** Diggable blocks still in the mine (lava, bedrock, the shops' concrete and your support beams don't count). */
  blocksLeft(): number {
    let n = 0;
    for (const t of this.world.tiles) if (t !== AIR && t !== BEDROCK && t !== CONCRETE && t !== LAVA && t !== SUPPORT) n++;
    return n;
  }

  /** Clean Sweep's rewards: the Shadow skin and the crown, on or off. */
  setShadow(on: boolean) { if (this.swept) this.shadow = !!on; }
  setCrown(on: boolean) { if (this.swept) this.crown = !!on; }
  /** The mole's pickaxe, on or off (once every achievement is complete). */
  setPickaxe(on: boolean) { if (this.allDone) this.pickaxe = !!on; }

  /** Price of the mole or its next level, or null at the top. */
  molePrice(): number | null { return this.mole >= MOLE.prices.length ? null : MOLE.prices[this.mole]; }

  buyMole(): boolean {
    const price = this.molePrice();
    if (price === null || !this.pay(price)) return false;
    this.mole++;
    return true;
  }

  buyMoleHat(id: string): boolean {
    const h = moleHatById(id);
    if (!h || h.reward || !this.mole || this.moleHats.includes(id) || !this.pay(h.price)) return false;
    this.moleHats = [...this.moleHats, id];
    this.moleHat = id;
    return true;
  }

  setMoleHat(id: string | null) {
    if (id === null || this.moleHats.includes(id)) this.moleHat = id;
  }

  /**
   * What the mole smells from (col, row): the nearest fossil stone or crate (level 1), gem (level 2) or rich ore
   * (level 3) within its range, and always a trapped miner. Null when there's nothing (or no mole).
   */
  sniff(col: number, row: number): { c: number; r: number; kind: "fossil" | "crate" | "gem" | "ore" | "miner" } | null {
    if (!this.mole) return null;
    const R = MOLE.range[this.mole - 1];
    let best: { c: number; r: number; kind: "fossil" | "crate" | "gem" | "ore" | "miner" } | null = null, bd = Infinity;
    const consider = (c: number, r: number, kind: "fossil" | "crate" | "gem" | "ore" | "miner") => {
      const d = Math.hypot(c - col, r - row);
      if (d <= R && d < bd) { bd = d; best = { c, r, kind }; }
    };
    for (const k of this.crates) consider(k.c, k.r, "crate");
    if (this.lost && this.lost.carriedBy === null) consider(this.lost.c, this.lost.r, "miner");
    const rich = ITEMS.gold.value;
    for (let r = Math.max(SURF, row - R); r <= Math.min(SURF + DEPTH - 1, row + R); r++) {
      for (let c = Math.max(1, col - R); c <= Math.min(W - 2, col + R); c++) {
        const t = this.world.get(c, r);
        if (t === FOSSIL) consider(c, r, "fossil");
        else if (this.mole >= 2 && isOre(t)) {
          const def = ITEMS[itemOf(t)!];
          if (def.kind === "gem") consider(c, r, "gem");
          else if (this.mole >= 3 && def.value >= rich) consider(c, r, "ore");
        }
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- the smelter

  /** How many bars of `bar` the current tank can make now (ore and coal). */
  canSmelt(bar: ItemId): number {
    const b = BARS.find((x) => x.bar === bar);
    if (!b) return 0;
    return Math.min(Math.floor(this.count(b.ore) / SMELT.ore), Math.floor(this.count("coal") / SMELT.coal));
  }

  /** Smelts up to `n` bars (SMELT.ore ore and a coal each). Returns how many were made. */
  smelt(bar: ItemId, n = 1): number {
    const b = BARS.find((x) => x.bar === bar);
    if (!b) return 0;
    const make = Math.max(0, Math.min(Math.floor(n), this.canSmelt(bar)));
    if (!make) return 0;
    this.take(b.ore, make * SMELT.ore);
    this.take("coal", make * SMELT.coal);
    this.addItem(bar, make);
    return make;
  }

  /** Takes `n` of an item out of the cargo hold (from the last stacks first). */
  private take(id: ItemId, n: number) {
    for (let k = this.slots.length - 1; k >= 0 && n > 0; k--) {
      const st = this.slots[k];
      if (st?.id !== id) continue;
      const t = Math.min(n, st.n);
      st.n -= t;
      n -= t;
      if (st.n <= 0) this.slots[k] = null;
    }
  }

  // ---------------------------------------------------------------- stickers and horns

  buySticker(id: string): boolean {
    const st = stickerById(id);
    if (!st || this.stickers.includes(id) || !this.pay(st.price)) return false;
    this.stickers = [...this.stickers, id];
    this.sticker = id;
    return true;
  }

  /** Puts an owned sticker on this tank (null takes it off). */
  setSticker(id: string | null) {
    if (id === null || this.stickers.includes(id)) this.sticker = id;
  }

  buyHorn(id: string): boolean {
    const h = hornById(id);
    if (!h || this.horns.includes(id) || !this.pay(h.price)) return false;
    this.horns = [...this.horns, id];
    this.horn = id;
    return true;
  }

  setHorn(id: string) {
    if (this.horns.includes(id)) this.horn = id;
  }

  /** Honk! (H, or Y on a controller). */
  honk(): boolean {
    if (this.time - this.t.hornAt < HORN_GAP) return false;
    this.t.hornAt = this.time;
    this.addFloater({ x: this.cx, y: this.cy - 0.75, text: "HONK!", color: "#ffd21f", life: 0.9 });
    this.onHorn(this.horn, this.cur);
    return true;
  }

  // ---------------------------------------------------------------- the Magma Worm

  /**
   * While someone is in The Core and the worm isn't beaten, it shows up in lava near them now and then.
   * It swims through lava towards its target, pushes lava at it and bites a tank next to its head.
   */
  private updateWorm(dt: number) {
    if (this.wormBeaten || this.creative) { this.worm = null; return; }
    const inCore = this.players.map((_, i) => i).filter((i) => !this.players[i].stranded && this.players[i].row - SURF >= CORE);
    if (!this.worm) {
      if (!inCore.length || (this.wormTimer -= dt) > 0) return;
      this.wormTimer = WORM.every * (0.7 + Math.random() * 0.6);
      this.spawnWorm(inCore[Math.floor(Math.random() * inCore.length)]);
      return;
    }
    const w = this.worm;
    if (!inCore.includes(w.target)) {
      // its prey left The Core: it sinks back into the lava
      this.worm = null;
      return;
    }
    w.hurt = Math.max(0, w.hurt - dt);
    w.bite = Math.max(0, w.bite - dt);
    const t = this.players[w.target];
    const [hc, hr] = w.segs[0];
    // a bite when its head is right next to the tank
    if (w.bite <= 0 && Math.abs(hc - t.col) + Math.abs(hr - t.row) <= 1) {
      w.bite = WORM.biteEvery;
      this.as(w.target, () => {
        this.hull = Math.max(0, this.hull - WORM.bite * (0.5 + 0.5 * armorWear(this.levels.armor)));
        this.shake = 3;
        this.toast("The Magma Worm bites!", "warn");
      });
    }
    // swim one block through the lava, towards the tank
    if ((w.step -= dt) <= 0) {
      w.step = WORM.step;
      const next = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
        .map(([dc, dr]) => [hc + dc, hr + dr] as [number, number])
        .filter(([c, r]) => this.world.get(c, r) === LAVA && r < SURF + DEPTH && !w.segs.slice(0, -1).some(([sc, sr]) => sc === c && sr === r))
        .sort((a, b) => Math.hypot(a[0] - t.col, a[1] - t.row) - Math.hypot(b[0] - t.col, b[1] - t.row) + (Math.random() - 0.5) * 1.5);
      if (next.length) w.segs = [next[0], ...w.segs.slice(0, -1)];
    }
    // push lava at the tank: an open block next to its head, on the tank's side, fills with lava that runs on
    if ((w.spit -= dt) <= 0) {
      w.spit = WORM.spit;
      if (Math.hypot(hc - t.col, hr - t.row) <= 7) {
        const open = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
          .map(([dc, dr]) => [hc + dc, hr + dr] as [number, number])
          .filter(([c, r]) => this.world.get(c, r) === AIR && r < SURF + DEPTH && !this.players.some((p) => p.col === c && p.row === r))
          .sort((a, b) => Math.hypot(a[0] - t.col, a[1] - t.row) - Math.hypot(b[0] - t.col, b[1] - t.row));
        if (open.length) {
          const [c, r] = open[0];
          this.setTile(c, r, LAVA);
          this.flows.push({ c, r, d: LAVA_FLOW.reach - 4, tries: 0 });
        }
      }
    }
  }

  /** The worm comes up in a lava pool 4-12 blocks from tank i (if there is one). */
  private spawnWorm(i: number) {
    const t = this.players[i], spots: [number, number][] = [];
    for (let r = t.row - 12; r <= t.row + 12; r++) {
      for (let c = t.col - 12; c <= t.col + 12; c++) {
        const d = Math.hypot(c - t.col, r - t.row);
        if (d >= 4 && d <= 12 && r < SURF + DEPTH && this.world.get(c, r) === LAVA) spots.push([c, r]);
      }
    }
    if (!spots.length) return;
    const [c, r] = spots[Math.floor(Math.random() * spots.length)];
    this.worm = { segs: Array.from({ length: WORM.length }, () => [c, r] as [number, number]), hp: this.wormHp, step: 0, spit: WORM.spit, bite: 0, hurt: 0, target: i };
    this.onToast("The ground trembles… the Magma Worm is swimming through the lava! Water and dynamite hurt it.", "warn", i);
  }

  /** Water or dynamite hit the worm: it loses health and dives, or is beaten. */
  private hurtWorm(dmg: number, how: "water" | "dynamite") {
    const w = this.worm;
    if (!w) return;
    w.hp = Math.max(0, w.hp - dmg);
    this.wormHp = w.hp;
    const [hc, hr] = w.segs[0];
    this.addFloater({ x: hc + 0.5, y: hr - 0.3, text: `−${dmg}`, color: "#7cc4ff", life: 1.2 });
    if (w.hp <= 0) {
      this.worm = null;
      this.wormBeaten = true;
      if (!this.paints.includes("magma")) this.paints = [...this.paints, "magma"];
      const pay = Math.round(WORM.reward * this.moneyMult);
      this.money += pay;
      this.stats.earned += pay;
      this.toast(`You beat the Magma Worm! +${pay.toLocaleString("en-US")} · new paint: Magma`, "good");
      this.onPing("relic", this.cur);
      return;
    }
    this.worm = null; // it dives…
    this.wormTimer = WORM.back; // …and comes back
    this.toast(how === "water" ? `Psssh! The worm dives away (${w.hp} health left).` : `Boom! The worm dives away (${w.hp} health left).`, "good");
  }

  buyPaint(id: string): boolean {
    const p = paintById(id);
    if (!p || p.boss || this.paints.includes(id) || !this.pay(p.price)) return false;
    this.paints.push(id);
    return true;
  }

  /** Paints a part with an unlocked colour, or back to its upgrade colour (null). */
  setPaint(part: PaintPart, id: string | null) {
    if (id === null) delete this.paint[part];
    else if (this.paints.includes(id)) this.paint[part] = paintById(id)!.color;
  }

  /** What a litre costs today (a resident may give a discount). */
  get fuelPrice() { return FUEL.price * this.discount("fuel"); }

  refuelCost() { return Math.ceil((this.tank - this.fuel) * this.fuelPrice); }

  refuel() {
    const cost = this.refuelCost();
    if (cost <= this.money) {
      this.money -= cost;
      this.fuel = this.tank;
    } else {
      this.fuel += this.money / this.fuelPrice;
      this.money = 0;
    }
  }

  /** What a % of hull costs today (a resident may give a discount). */
  get repairPrice() { return HULL.repairPrice * this.discount("garage"); }

  repairCost() { return Math.ceil((HULL.max - this.hull) * this.repairPrice); }

  repair() {
    const cost = this.repairCost();
    if (cost <= this.money) {
      this.money -= cost;
      this.hull = HULL.max;
    } else {
      this.hull += this.money / this.repairPrice;
      this.money = 0;
    }
  }

  buyUpgrade(key: UpgradeKey): boolean {
    const lvl = this.levels[key];
    const def = UPGRADES.find((u) => u.key === key)!;
    if (lvl >= MAX_LEVEL || !this.pay(upgradePrice(def, lvl + 1))) return false;
    this.levels[key] = lvl + 1;
    this.stats.upgrades++;
    this.checkAchievements();
    return true;
  }

  towFee() { return Math.min(Math.floor(this.money), Math.round(25 + this.depth * 0.6)); }

  /** Out of fuel: a tow truck pulls you to the garage. Your cargo stays behind in a crate, and you pay a fee. */
  tow() {
    this.dropTow();
    this.money -= this.towFee();
    this.leaveCrate();
    this.fuel = Math.max(this.fuel, this.tank * 0.3);
    this.stranded = false;
    this.outTimer = 0;
    this.toSpawn();
  }

  /** Destroyed: you respawn at the garage with a new hull; your cargo waits in a crate where you died. */
  respawn() {
    this.leaveCrate();
    this.hull = HULL.max;
    this.fuel = Math.max(this.fuel, this.tank * 0.3);
    this.stranded = false;
    this.outTimer = 0;
    this.lastDeath = this.clock;
    this.toSpawn();
  }
}

function emptySlots(): (Stack | null)[] {
  return new Array(STACK_SLOTS).fill(null);
}

/** Two skill slots with real skills (or empty), no skill twice. */
function okSkills(v: unknown[]): (SkillId | null)[] {
  const out: (SkillId | null)[] = [];
  for (let i = 0; i < SKILL_SLOTS; i++) {
    const id = v[i];
    out.push(typeof id === "string" && SKILL_IDS.includes(id as SkillId) && !out.includes(id as SkillId) ? (id as SkillId) : null);
  }
  return out;
}

/** Contracts from a save or the host: real ores, sensible numbers, at most three. */
function okContracts(v: unknown): Contract[] {
  if (!Array.isArray(v)) return [];
  return v.filter((c) => c && typeof c.item === "string" && c.item in ORE_FROM && Number.isInteger(c.n) && c.n > 0 && c.n <= 100
    && Number.isFinite(c.reward) && c.reward >= 0 && c.reward < 1e8 && Number.isInteger(c.until))
    // contracts from before pay no more than the market plus the bonus
    .slice(0, MAX_CONTRACTS).map((c) => ({ item: c.item, n: c.n, reward: Math.min(Math.round(c.reward), Math.round((c.n * ITEMS[c.item as ItemId].value * CONTRACT_BONUS) / 10) * 10), until: c.until }));
}

/** Lift beacons from a save or the host: real tiles only. */
function okBeacons(b: unknown): [number, number][] {
  if (!Array.isArray(b)) return [];
  return b.filter((x) => Array.isArray(x) && Number.isInteger(x[0]) && Number.isInteger(x[1]) && x[0] > 0 && x[0] < W - 1 && x[1] >= SURF && x[1] < H - 1)
    .slice(-BEACONS).map((x) => [x[0], x[1]] as [number, number]);
}

/** Skill levels from a save or the host: whole numbers from 0 to the top level. */
function okSkillLevel(v: unknown): Record<SkillId, number> {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const lv = (x: unknown) => (Number.isInteger(x) ? Math.max(0, Math.min(MAX_SKILL_LEVEL, x as number)) : 0);
  return { boost: lv(o.boost), scanner: lv(o.scanner), overdrive: lv(o.overdrive), water: lv(o.water) };
}

/** A list of ids from a save or the host: strings that pass `ok`, each once. */
function okList(v: unknown, ok: (id: string) => boolean): string[] {
  return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && ok(x)))].slice(0, 50) : [];
}

/** LED level from a save or the host (older saves: true = level 1). */
function okLed(v: unknown): number {
  if (v === true) return 1;
  return Number.isInteger(v) ? Math.max(0, Math.min(MAX_LED, v as number)) : 0;
}

/** Crates from a save or from the host: real places and real items only, at most 50. */
function okCrates(crates: unknown): Crate[] {
  if (!Array.isArray(crates)) return [];
  // (a crate may hold only money)
  return crates.filter((c) => c && Number.isInteger(c.c) && Number.isInteger(c.r) && Array.isArray(c.slots))
    .slice(0, 50).map((c) => ({ c: c.c, r: c.r, slots: okSlots(c.slots), ...(Number.isFinite(c.money) && c.money > 0 ? { money: Math.min(CRATE.money, Math.round(c.money)) } : {}) }));
}
