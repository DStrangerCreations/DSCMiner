// The mine: a grid of tiles, generated from a seed. One tile is 10 metres.
import type { ItemId } from "./items";
import { fromBase64, rng, toBase64 } from "./util";

export const SURF = 6; // first ground row; rows above it are sky
/**
 * The first version of the mine was 128 tiles wide and 560 rows (5600 m) deep. That mine is still made exactly the
 * same way and sits in the middle of today's mine, so older saves keep their tunnels, ores and caves; the
 * 25 columns on each side and The Core below it are new.
 */
export const LEGACY = { w: 128, depth: 560 };
export const SIDE = 25; // extra columns on each side of the first mine
export const W = LEGACY.w + 2 * SIDE; // tiles wide
export const DEPTH = 700; // diggable rows (7000 m)
export const H = SURF + DEPTH + 1; // + one row of bedrock at the bottom

// Tile ids. 1-5 and MAGMA are the base rock of each depth, ORE0+ are ores and gems inside that rock.
export const AIR = 0, DIRT = 1, CLAY = 2, STONE = 3, GRANITE = 4, BASALT = 5, BEDROCK = 6, CONCRETE = 7, ORE0 = 8;
export const ORES: ItemId[] = ["coal", "copper", "iron", "silver", "gold", "cobalt", "emerald", "amethyst", "sapphire", "ruby", "diamond", "meteorite", "sunstone"];
export const oreTile = (id: ItemId) => ORE0 + ORES.indexOf(id);
/**
 * Hazards, building blocks and the deepest rock, numbered well after the ores (room for 32 of those):
 * GAS looks like the rock around it and explodes when you drill it out;
 * LAVA can't be drilled or driven through and burns a tank standing next to it;
 * SUPPORT is a wooden support beam a player put down (it breaks easily and gives nothing);
 * FOSSIL is rock with a fossil in it: break it for a fossil or relic;
 * MAGMA is the glowing rock of The Core.
 */
export const GAS = 40, LAVA = 41, SUPPORT = 42, FOSSIL = 43, MAGMA = 44;
export const ROCKS = [DIRT, CLAY, STONE, GRANITE, BASALT, MAGMA];
export const isOre = (t: number) => t >= ORE0 && t < ORE0 + ORES.length;
/** Where the hazards start, in rows below the surface: gas from 1000 m, lava from 4000 m (Basalt Deep). */
export const HAZARDS = { gasFrom: 100, lavaFrom: 400 };

const MATERIAL_ITEMS: Record<number, ItemId> = { [DIRT]: "dirt", [CLAY]: "clay", [STONE]: "stone", [GRANITE]: "granite", [BASALT]: "basalt", [MAGMA]: "magma" };
/** Seconds to break a block with the stock drill. */
const MATERIAL_HARDNESS: Record<number, number> = { [DIRT]: 0.35, [CLAY]: 0.5, [STONE]: 0.7, [GRANITE]: 1.1, [BASALT]: 1.6, [MAGMA]: 2.2 };
/** Extra seconds an ore or gem adds on top of the rock around it. */
const ORE_HARDNESS: Partial<Record<ItemId, number>> = {
  coal: 0.3, copper: 0.5, iron: 0.7, silver: 0.8, gold: 0.9, cobalt: 1.6,
  emerald: 1.2, amethyst: 1.3, sapphire: 1.6, ruby: 1.9, diamond: 2.6, meteorite: 2.2, sunstone: 3,
};

/**
 * The layers of the mine; `from` is the depth in rows (×10 m) and `drill` the drill tier it takes to break its
 * rock (0 = stock, 1 = Copper, … 6 = Cobalt). Reaching one for the first time is announced.
 */
export const LAYERS = [
  { name: "Topsoil", from: 0, mat: DIRT, drill: 0 },
  { name: "Clay Pits", from: 50, mat: CLAY, drill: 0 },
  { name: "Stone Depths", from: 100, mat: STONE, drill: 1 },
  { name: "Granite Halls", from: 200, mat: GRANITE, drill: 2 },
  { name: "Crystal Caves", from: 300, mat: GRANITE, drill: 3 },
  { name: "Basalt Deep", from: 400, mat: BASALT, drill: 4 },
  { name: "The Abyss", from: 500, mat: BASALT, drill: 5 },
  { name: "The Core", from: 560, mat: MAGMA, drill: 6 },
];
/** The Core: rows below the surface where it starts. */
export const CORE = LAYERS[LAYERS.length - 1].from;
/** Meteorite is so hard that only an Obsidian drill (tier 7) breaks it. */
export const METEORITE_DRILL = 7;
export const METEORITE = ORE0 + ORES.indexOf("meteorite");

/**
 * The drill tier (0 = stock, 1 = Copper, … 7 = Obsidian) needed to break tile t at row r: the rock of
 * every layer from Stone Depths down needs a better drill, meteorite needs Obsidian. Beams break with anything.
 */
export function drillNeeded(t: number, row: number): number {
  if (t === SUPPORT) return 0;
  if (t === METEORITE) return METEORITE_DRILL;
  return LAYERS[layerOf(row)].drill;
}

/** Layer index of a row (0 at the surface), used for wear, the depth meter and the announcements. */
export function layerOf(row: number): number {
  const d = row - SURF;
  let l = 0;
  for (let i = 0; i < LAYERS.length; i++) if (d >= LAYERS[i].from) l = i;
  return l;
}

/** The base rock at a given row. */
export const materialAt = (row: number) => LAYERS[layerOf(row)].mat;

/** What a broken block gives: its rock, ore or gem (a gas pocket or support beam gives nothing). */
export function itemOf(t: number): ItemId | null {
  if (isOre(t)) return ORES[t - ORE0] ?? null;
  return MATERIAL_ITEMS[t] ?? null;
}

export function hardnessOf(t: number, row: number): number {
  const rock = MATERIAL_HARDNESS[materialAt(row)] ?? 1;
  if (isOre(t)) return rock + (ORE_HARDNESS[ORES[t - ORE0]] ?? 1);
  if (t === GAS) return rock;
  if (t === FOSSIL) return rock + 0.6;
  if (t === SUPPORT) return 0.25;
  return MATERIAL_HARDNESS[t] ?? 1;
}

export const diggable = (t: number) => t !== AIR && t !== BEDROCK && t !== CONCRETE && t !== LAVA;

export type BuildingKey = "fuel" | "market" | "paint" | "garage";
export interface Building { key: BuildingKey; name: string; c0: number; c1: number }
/** The concrete platform with the shops sits in the middle, with as much mine to the left as to the right. */
const PAD_W = 37;
const padStart = (w: number) => Math.floor((w - PAD_W) / 2);
export const PAD0 = padStart(W), PAD1 = PAD0 + PAD_W - 1;
/** Shops on the surface (tile columns c0..c1), placed on the platform, left to right. */
export const BUILDINGS: Building[] = [
  { key: "paint", name: "Paint Shop", c0: PAD0 + 2, c1: PAD0 + 6 },
  { key: "market", name: "Market", c0: PAD0 + 10, c1: PAD0 + 15 },
  { key: "garage", name: "Garage", c0: PAD0 + 19, c1: PAD0 + 26 },
  { key: "fuel", name: "Fuel Station", c0: PAD0 + 30, c1: PAD0 + 34 },
];
/** You start, and respawn, in front of the garage door. */
export const SPAWN_COL = PAD0 + 22;
/** The teleport home puts you right in the market's doorway. */
export const MARKET_DOOR = PAD0 + 12;

interface Vein { tile: number; from: number; to: number; per100: number; size: [number, number]; into: number[] }
const ore = (id: ItemId, from: number, to: number, per100: number, size: [number, number]): Vein =>
  ({ tile: oreTile(id), from, to, per100, size, into: ROCKS });

/** Clusters placed by a short random walk. Depths are rows below the surface. (The first mine: never change.) */
const VEINS: Vein[] = [
  // patches of the next rock type, so layers blend into each other
  { tile: CLAY, from: 36, to: 52, per100: 30, size: [4, 10], into: [DIRT] },
  { tile: STONE, from: 88, to: 104, per100: 30, size: [4, 10], into: [CLAY] },
  { tile: GRANITE, from: 185, to: 205, per100: 22, size: [4, 10], into: [STONE] },
  { tile: BASALT, from: 385, to: 405, per100: 22, size: [4, 10], into: [GRANITE] },
  ore("coal", 1, 180, 24, [3, 7]),
  ore("copper", 8, 250, 20, [3, 6]),
  ore("iron", 45, 340, 16, [3, 6]),
  ore("silver", 90, 420, 12, [2, 5]),
  ore("gold", 160, 530, 9, [2, 4]),
  ore("cobalt", 260, 560, 8, [2, 4]),
  ore("emerald", 120, 560, 6, [1, 2]),
  ore("amethyst", 190, 560, 5, [1, 2]),
  ore("amethyst", 300, 400, 10, [1, 3]), // the crystal caves are full of them
  ore("sapphire", 250, 560, 4, [1, 2]),
  ore("ruby", 330, 560, 3.5, [1, 2]),
  ore("diamond", 400, 560, 3, [1, 1]),
];
/** The whole mine of today: the same veins reaching down into The Core, plus its own riches. */
const VEINS_NOW: Vein[] = [
  ...VEINS.map((v) => (v.to === LEGACY.depth ? { ...v, to: DEPTH } : v)),
  { tile: MAGMA, from: CORE - 15, to: CORE + 4, per100: 22, size: [4, 10], into: [BASALT] },
  ore("diamond", CORE, DEPTH, 3, [1, 2]),
  ore("sunstone", CORE, DEPTH, 4, [1, 2]),
];

/**
 * A mine `w` tiles wide and `depth` rows deep from one random stream: rock, caves, veins, hazards and finds.
 * With the first mine's numbers (and VEINS) it gives exactly the mine it always gave.
 */
function mine(seed: number, w: number, depth: number, veins: Vein[]): Uint8Array {
  const h = SURF + depth + 1;
  const R = rng(seed);
  const t = new Uint8Array(w * h);
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      t[r * w + c] = r < SURF ? AIR : r === h - 1 || c === 0 || c === w - 1 ? BEDROCK : materialAt(r);
    }
  }
  // concrete pads under the shops
  for (let c = padStart(w); c < padStart(w) + PAD_W; c++) t[SURF * w + c] = CONCRETE;

  // caves: wandering tunnels of air, deeper than the first layer
  const carve = (x: number, y: number, rad: number) => {
    for (let r = Math.floor(y - rad); r <= y + rad; r++) {
      for (let c = Math.floor(x - rad); c <= x + rad; c++) {
        if (r > SURF + 20 && r < h - 1 && c > 0 && c < w - 1 && (c - x) ** 2 + (r - y) ** 2 <= rad * rad) t[r * w + c] = AIR;
      }
    }
  };
  for (let i = 0; i < Math.round(((depth / 14) * w) / 48); i++) {
    let x = 2 + R() * (w - 4), y = SURF + 25 + R() * (depth - 30), ang = R() * Math.PI * 2;
    const len = 10 + R() * 30, rad = 0.6 + R() * 0.9;
    for (let s = 0; s < len; s++) {
      carve(x, y, rad);
      ang += (R() - 0.5) * 0.8;
      x = Math.max(1, Math.min(w - 2, x + Math.cos(ang)));
      y += Math.sin(ang) * 0.6;
    }
  }

  // ore veins and rock patches
  for (const v of veins) {
    const n = Math.round((v.per100 * (v.to - v.from) * w) / 100 / 48); // density per 48 columns
    for (let i = 0; i < n; i++) {
      let x = 1 + Math.floor(R() * (w - 2));
      let y = SURF + v.from + Math.floor(R() * (v.to - v.from));
      const size = v.size[0] + Math.floor(R() * (v.size[1] - v.size[0] + 1));
      for (let s = 0; s < size; s++) {
        if (y > SURF && y < h - 1 && v.into.includes(t[y * w + x])) t[y * w + x] = v.tile;
        const d = Math.floor(R() * 4);
        x = Math.max(1, Math.min(w - 2, x + (d === 0 ? 1 : d === 1 ? -1 : 0)));
        y += d === 2 ? 1 : d === 3 ? -1 : 0;
      }
    }
  }
  hazards(t, seed, w, depth);
  finds(t, seed, w, depth);
  if (depth > CORE) core(t, seed, w, depth);
  return t;
}

/**
 * Gas pockets and lava veins. They use their own random stream and come after everything else,
 * so the caves and ores of a seed stay exactly where they were before hazards existed (saves
 * only store what was dug out compared with the fresh mine).
 */
function hazards(t: Uint8Array, seed: number, w: number, depth: number) {
  const h = SURF + depth + 1;
  const R = rng((seed ^ 0x5bd1e995) >>> 0);
  const rock = (x: number, y: number) => y > SURF && y < h - 1 && x > 0 && x < w - 1 && ROCKS.includes(t[y * w + x]);
  // gas: small pockets of 1-3 blocks hidden in the rock, more of them deeper down
  const gasRows = depth - HAZARDS.gasFrom;
  for (let i = 0; i < Math.round((2.4 * gasRows * w) / 100 / 48); i++) {
    let x = 1 + Math.floor(R() * (w - 2));
    // deeper is likelier: square root spreads them towards the bottom
    let y = SURF + HAZARDS.gasFrom + Math.floor(Math.sqrt(R()) * gasRows);
    const size = 1 + Math.floor(R() * 3);
    for (let s = 0; s < size; s++) {
      if (rock(x, y)) t[y * w + x] = GAS;
      if (R() < 0.5) x += R() < 0.5 ? 1 : -1;
      else y += R() < 0.5 ? 1 : -1;
    }
  }
  // lava: winding veins, mostly sideways, in Basalt Deep and The Abyss
  const lavaRows = Math.min(depth, LEGACY.depth) - HAZARDS.lavaFrom;
  for (let i = 0; i < Math.round((5 * lavaRows * w) / 100 / 48); i++) {
    let x = 1 + Math.floor(R() * (w - 2));
    let y = SURF + HAZARDS.lavaFrom + Math.floor(R() * lavaRows);
    const len = 6 + Math.floor(R() * 10);
    let dx = R() < 0.5 ? 1 : -1;
    for (let s = 0; s < len; s++) {
      if (rock(x, y)) t[y * w + x] = LAVA;
      if (R() < 0.7) x = Math.max(1, Math.min(w - 2, x + dx));
      else y += R() < 0.5 ? 1 : -1;
      if (R() < 0.15) dx = -dx;
    }
  }
}

/**
 * Fossil stones and meteorites, on a random stream of their own and after everything else, so the caves,
 * ores and hazards of existing saves stay where they were.
 */
function finds(t: Uint8Array, seed: number, w: number, depth: number) {
  const h = SURF + depth + 1;
  const R = rng((seed ^ 0x27d4eb2f) >>> 0);
  const rock = (x: number, y: number) => y > SURF && y < h - 1 && x > 0 && x < w - 1 && ROCKS.includes(t[y * w + x]);
  // fossil stones: single blocks from 200 m down
  for (let i = 0; i < Math.round((1.8 * (depth - 20) * w) / 100 / 48); i++) {
    const x = 1 + Math.floor(R() * (w - 2)), y = SURF + 20 + Math.floor(R() * (depth - 20));
    if (rock(x, y)) t[y * w + x] = FOSSIL;
  }
  // meteorites: small clumps from the Crystal Caves down
  const from = 300;
  for (let i = 0; i < Math.round((3 * (depth - from) * w) / 100 / 48); i++) {
    let x = 1 + Math.floor(R() * (w - 2)), y = SURF + from + Math.floor(R() * (depth - from));
    const size = 1 + Math.floor(R() * 3);
    for (let s = 0; s < size; s++) {
      if (rock(x, y)) t[y * w + x] = METEORITE;
      if (R() < 0.5) x += R() < 0.5 ? 1 : -1;
      else y += R() < 0.5 ? 1 : -1;
    }
  }
}

/** The Core: rivers of lava winding through the magma, far more of them than in the Abyss. */
function core(t: Uint8Array, seed: number, w: number, depth: number) {
  const h = SURF + depth + 1;
  const R = rng((seed ^ 0x165667b1) >>> 0);
  const rows = depth - CORE;
  const rock = (x: number, y: number) => y > SURF + CORE && y < h - 1 && x > 0 && x < w - 1 && ROCKS.includes(t[y * w + x]);
  for (let i = 0; i < Math.round((14 * rows * w) / 100 / 48); i++) {
    let x = 1 + Math.floor(R() * (w - 2));
    let y = SURF + CORE + 2 + Math.floor(R() * (rows - 2));
    const len = 8 + Math.floor(R() * 16);
    let dx = R() < 0.5 ? 1 : -1;
    for (let s = 0; s < len; s++) {
      if (rock(x, y)) t[y * w + x] = LAVA;
      if (R() < 0.75) x = Math.max(1, Math.min(w - 2, x + dx));
      else y += R() < 0.5 ? 1 : -1;
      if (R() < 0.12) dx = -dx;
    }
  }
}

/**
 * Today's mine for a seed: the whole wide, deep mine (from a stream of its own), with the first mine of that
 * seed laid over its middle exactly as it always was (without that mine's bedrock edges and bottom).
 */
function generate(seed: number): Uint8Array {
  const t = mine((seed ^ 0x3c6ef372) >>> 0, W, DEPTH, VEINS_NOW);
  const old = mine(seed, LEGACY.w, LEGACY.depth, VEINS);
  for (let r = 0; r < SURF + LEGACY.depth; r++) {
    for (let c = 1; c < LEGACY.w - 1; c++) t[r * W + c + SIDE] = old[r * LEGACY.w + c];
  }
  return t;
}

/** The freshly generated mine for a seed; kept for the last seed, so saving doesn't regenerate it every time. */
let fresh: { seed: number; tiles: Uint8Array } | null = null;
const freshTiles = (seed: number) => (fresh?.seed === seed ? fresh.tiles : (fresh = { seed, tiles: generate(seed) }).tiles);

/**
 * The tiles of a mine that match `hit`, as alternating run lengths (no, yes, no, …) in varints.
 * A save then holds a few KB instead of the whole mine.
 */
function encodeRuns(world: World, hit: (now: number, fresh: number) => boolean): string {
  const base = freshTiles(world.seed), out: number[] = [];
  const varint = (n: number) => {
    while (n > 127) { out.push((n & 127) | 128); n >>>= 7; }
    out.push(n);
  };
  let on = false, run = 0;
  for (let i = 0; i < world.tiles.length; i++) {
    const d = hit(world.tiles[i], base[i]);
    if (d === on) run++;
    else { varint(run); on = d; run = 1; }
  }
  varint(run);
  return toBase64(Uint8Array.from(out));
}

/** Calls `mark(i)` for every index in the "yes" runs of `b64` (an array of `size` tiles). */
function decodeRuns(b64: string, size: number, mark: (from: number, to: number) => void) {
  const bytes = fromBase64(b64);
  let i = 0, pos = 0, on = false;
  while (i < bytes.length && pos < size) {
    let n = 0, shift = 0, b: number;
    do { b = bytes[i++]; n |= (b & 127) << shift; shift += 7; } while (b & 128 && i < bytes.length);
    if (on) mark(pos, Math.min(size, pos + n));
    pos += n;
    on = !on;
  }
}

/** What you dug out, compared with the fresh mine from the same seed. */
export const encodeDug = (world: World) => encodeRuns(world, (now, fresh) => now === AIR && fresh !== AIR);
/** Support beams players put down (on open space or over lava). */
export const encodePlaced = (world: World) => encodeRuns(world, (now, fresh) => now === SUPPORT && fresh !== SUPPORT);

/**
 * Rebuilds a mine from its seed plus the dug-out tiles (and placed beams) of a save. `legacy` means the save
 * was made in the first, 128-wide mine: its tiles are moved SIDE columns to the right, into the middle.
 */
export function decodeDug(seed: number, b64: string, placed?: string, legacy = false): World {
  const world = new World(seed, freshTiles(seed).slice());
  const w = legacy ? LEGACY.w : W, size = legacy ? LEGACY.w * (SURF + LEGACY.depth + 1) : W * H;
  const put = (tile: number) => (from: number, to: number) => {
    for (let i = from; i < to; i++) {
      const r = Math.floor(i / w), c = (i % w) + (legacy ? SIDE : 0);
      if (!legacy || r < SURF + LEGACY.depth) world.set(c, r, tile);
    }
  };
  decodeRuns(b64, size, put(AIR));
  if (placed) decodeRuns(placed, size, put(SUPPORT));
  return world;
}

export class World {
  readonly tiles: Uint8Array;

  constructor(readonly seed: number, data?: Uint8Array) {
    this.tiles = data && data.length === W * H ? data : generate(seed);
  }

  get(c: number, r: number): number {
    if (r < 0) return AIR;
    if (c < 0 || c >= W || r >= H) return BEDROCK;
    return this.tiles[r * W + c];
  }

  set(c: number, r: number, t: number) {
    if (c >= 0 && c < W && r >= 0 && r < H) this.tiles[r * W + c] = t;
  }

  solid(c: number, r: number) {
    return this.get(c, r) !== AIR;
  }
}
