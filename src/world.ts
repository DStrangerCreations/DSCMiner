// The mine: a grid of tiles, generated from a seed. One tile is 5 metres.
import { firstLevel } from "./config";
import type { ItemId } from "./items";
import { fromBase64, rng, toBase64 } from "./util";

export const SURF = 6; // first ground row; rows above it are sky
export const W = 178; // tiles wide
export const DEPTH = 1400; // diggable rows (7000 m)
/** Below the last diggable row lies a floor of lava, LAVA_FLOOR rows thick: nobody gets through it. */
export const LAVA_FLOOR = 5;
export const H = SURF + DEPTH + LAVA_FLOOR;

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
export const HAZARDS = { gasFrom: 200, lavaFrom: 800 };

const MATERIAL_ITEMS: Record<number, ItemId> = { [DIRT]: "dirt", [CLAY]: "clay", [STONE]: "stone", [GRANITE]: "granite", [BASALT]: "basalt", [MAGMA]: "magma" };
/** Seconds to break a block with the stock drill, in the top part of its layer. */
const MATERIAL_HARDNESS: Record<number, number> = { [DIRT]: 0.35, [CLAY]: 0.5, [STONE]: 0.7, [GRANITE]: 1.1, [BASALT]: 1.6, [MAGMA]: 2.2 };
/** Every layer is cut in three parts; each part down is this much harder (×1, ×1.3, ×1.6). */
const PART_HARDER = 0.3;
/** Extra seconds an ore or gem adds on top of the rock around it. */
const ORE_HARDNESS: Partial<Record<ItemId, number>> = {
  coal: 0.3, copper: 0.5, iron: 0.7, silver: 0.8, gold: 0.9, cobalt: 1.6,
  emerald: 1.2, amethyst: 1.3, sapphire: 1.6, ruby: 1.9, diamond: 2.6, meteorite: 2.2, sunstone: 3,
};

/**
 * The layers of the mine; `from` is the depth in rows (×5 m) and `drill` the drill tier its rock takes
 * (0 = stock, 1 = Copper, … 6 = Cobalt). Each layer has three parts that need upgrade I, II and III of that tier.
 */
export const LAYERS = [
  { name: "Topsoil", from: 0, mat: DIRT, drill: 0 },
  { name: "Clay Pits", from: 100, mat: CLAY, drill: 0 },
  { name: "Stone Depths", from: 200, mat: STONE, drill: 1 },
  { name: "Granite Halls", from: 400, mat: GRANITE, drill: 2 },
  { name: "Crystal Caves", from: 600, mat: GRANITE, drill: 3 },
  { name: "Basalt Deep", from: 800, mat: BASALT, drill: 4 },
  { name: "The Abyss", from: 1000, mat: BASALT, drill: 5 },
  { name: "The Core", from: 1120, mat: MAGMA, drill: 6 },
];
/** The Core: rows below the surface where it starts. */
export const CORE = LAYERS[LAYERS.length - 1].from;
/** Meteorite is so hard that only an Obsidian drill (tier 7) breaks it. */
export const METEORITE_DRILL = 7;
export const METEORITE = ORE0 + ORES.indexOf("meteorite");

/** Layer index of a row (0 at the surface), used for wear, the depth meter and the announcements. */
export function layerOf(row: number): number {
  const d = row - SURF;
  let l = 0;
  for (let i = 0; i < LAYERS.length; i++) if (d >= LAYERS[i].from) l = i;
  return l;
}

/** Which third of its layer a row is in: 0 (top), 1 or 2 (bottom). */
export function partOf(row: number): number {
  const l = layerOf(row), from = LAYERS[l].from, to = LAYERS[l + 1]?.from ?? DEPTH;
  return Math.max(0, Math.min(2, Math.floor(((row - SURF - from) * 3) / (to - from))));
}

/**
 * The drill level needed to break tile t at row r: from Stone Depths down, the three parts of a layer need
 * upgrade I, II and III of its tier (Copper I-III, Iron I-III, …); meteorite needs Obsidian. Beams break with anything.
 */
export function drillNeeded(t: number, row: number): number {
  if (t === SUPPORT) return 0;
  if (t === METEORITE) return firstLevel(METEORITE_DRILL);
  const tier = LAYERS[layerOf(row)].drill;
  return tier ? firstLevel(tier) + partOf(row) : 0;
}

/** How deep a drill level reaches: the deepest layer and part (0-2) whose rock it breaks. */
export function drillReach(level: number): { layer: number; part: number } {
  let best = { layer: 0, part: 2 };
  LAYERS.forEach((l, i) => {
    for (let p = 0; p < 3; p++) if ((l.drill ? firstLevel(l.drill) + p : 0) <= level) best = { layer: i, part: p };
  });
  return best;
}

/** The base rock at a given row. */
export const materialAt = (row: number) => LAYERS[layerOf(row)].mat;

/** What a broken block gives: its rock, ore or gem (a gas pocket or support beam gives nothing). */
export function itemOf(t: number): ItemId | null {
  if (isOre(t)) return ORES[t - ORE0] ?? null;
  return MATERIAL_ITEMS[t] ?? null;
}

/** Seconds to break tile t at row `row` with the stock drill: harder rock deeper down, and harder in every part of a layer. */
export function hardnessOf(t: number, row: number): number {
  const harder = 1 + PART_HARDER * partOf(row);
  const rock = (MATERIAL_HARDNESS[materialAt(row)] ?? 1) * harder;
  if (isOre(t)) return rock + (ORE_HARDNESS[ORES[t - ORE0]] ?? 1);
  if (t === GAS) return rock;
  if (t === FOSSIL) return rock + 0.6;
  if (t === SUPPORT) return 0.25;
  return (MATERIAL_HARDNESS[t] ?? 1) * harder;
}

export const diggable = (t: number) => t !== AIR && t !== BEDROCK && t !== CONCRETE && t !== LAVA;

export type BuildingKey = "fuel" | "market" | "paint" | "garage" | "smelter" | "contracts";
export interface Building { key: BuildingKey; name: string; c0: number; c1: number }
/** The concrete platform with the shops sits in the middle, with as much mine to the left as to the right. */
const PAD_W = 54;
export const PAD0 = Math.floor((W - PAD_W) / 2), PAD1 = PAD0 + PAD_W - 1;
/** Shops on the surface (tile columns c0..c1), placed on the platform, left to right. */
export const BUILDINGS: Building[] = [
  { key: "paint", name: "Paint Shop", c0: PAD0 + 2, c1: PAD0 + 6 },
  { key: "market", name: "Market", c0: PAD0 + 10, c1: PAD0 + 15 },
  { key: "contracts", name: "Contract Office", c0: PAD0 + 19, c1: PAD0 + 23 },
  { key: "garage", name: "Garage", c0: PAD0 + 27, c1: PAD0 + 34 },
  { key: "smelter", name: "Smelter", c0: PAD0 + 38, c1: PAD0 + 43 },
  { key: "fuel", name: "Fuel Station", c0: PAD0 + 47, c1: PAD0 + 51 },
];
/** You start, and respawn, in front of the garage door. */
export const SPAWN_COL = PAD0 + 30;
/** The teleport home puts you right in the market's doorway. */
export const MARKET_DOOR = PAD0 + 12;

interface Vein { tile: number; from: number; to: number; per100: number; size: [number, number]; into: number[] }
const ore = (id: ItemId, from: number, to: number, per100: number, size: [number, number]): Vein =>
  ({ tile: oreTile(id), from, to, per100, size, into: ROCKS });

/** Clusters placed by a short random walk. Depths are rows below the surface (2 rows = 10 m). */
const VEINS: Vein[] = [
  // patches of the next rock type, so layers blend into each other
  { tile: CLAY, from: 72, to: 104, per100: 30, size: [4, 10], into: [DIRT] },
  { tile: STONE, from: 176, to: 208, per100: 30, size: [4, 10], into: [CLAY] },
  { tile: GRANITE, from: 370, to: 410, per100: 22, size: [4, 10], into: [STONE] },
  { tile: BASALT, from: 770, to: 810, per100: 22, size: [4, 10], into: [GRANITE] },
  { tile: MAGMA, from: 1090, to: 1128, per100: 22, size: [4, 10], into: [BASALT] },
  ore("coal", 2, 360, 24, [3, 7]),
  ore("copper", 16, 500, 20, [3, 6]),
  ore("iron", 90, 680, 16, [3, 6]),
  ore("silver", 180, 840, 12, [2, 5]),
  ore("gold", 320, 1060, 9, [2, 4]),
  ore("cobalt", 520, DEPTH, 8, [2, 4]),
  ore("emerald", 240, DEPTH, 6, [1, 2]),
  ore("amethyst", 380, DEPTH, 5, [1, 2]),
  ore("amethyst", 600, 800, 10, [1, 3]), // the crystal caves are full of them
  ore("sapphire", 500, DEPTH, 4, [1, 2]),
  ore("ruby", 660, DEPTH, 3.5, [1, 2]),
  ore("diamond", 800, DEPTH, 3, [1, 1]),
  ore("diamond", CORE, DEPTH, 3, [1, 2]),
  ore("sunstone", CORE, DEPTH, 4, [1, 2]),
];

/** The mine for a seed: rock, caves, veins, hazards, finds, The Core and the lava floor. */
function generate(seed: number): Uint8Array {
  const R = rng(seed);
  const t = new Uint8Array(W * H);
  const floor = SURF + DEPTH;
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      t[r * W + c] = r < SURF ? AIR : r >= floor ? LAVA : c === 0 || c === W - 1 ? BEDROCK : materialAt(r);
    }
  }
  // concrete pads under the shops
  for (let c = PAD0; c <= PAD1; c++) t[SURF * W + c] = CONCRETE;

  // caves: wandering tunnels of air, deeper than the first layer
  const carve = (x: number, y: number, rad: number) => {
    for (let r = Math.floor(y - rad); r <= y + rad; r++) {
      for (let c = Math.floor(x - rad); c <= x + rad; c++) {
        if (r > SURF + 40 && r < floor - 1 && c > 0 && c < W - 1 && (c - x) ** 2 + (r - y) ** 2 <= rad * rad) t[r * W + c] = AIR;
      }
    }
  };
  for (let i = 0; i < Math.round(((DEPTH / 14) * W) / 48); i++) {
    let x = 2 + R() * (W - 4), y = SURF + 50 + R() * (DEPTH - 60), ang = R() * Math.PI * 2;
    const len = 10 + R() * 30, rad = 0.6 + R() * 0.9;
    for (let s = 0; s < len; s++) {
      carve(x, y, rad);
      ang += (R() - 0.5) * 0.8;
      x = Math.max(1, Math.min(W - 2, x + Math.cos(ang)));
      y += Math.sin(ang) * 0.6;
    }
  }

  // ore veins and rock patches
  for (const v of VEINS) {
    const n = Math.round((v.per100 * (v.to - v.from) * W) / 100 / 48); // density per 48 columns
    for (let i = 0; i < n; i++) {
      let x = 1 + Math.floor(R() * (W - 2));
      let y = SURF + v.from + Math.floor(R() * (v.to - v.from));
      const size = v.size[0] + Math.floor(R() * (v.size[1] - v.size[0] + 1));
      for (let s = 0; s < size; s++) {
        if (y > SURF && y < floor && v.into.includes(t[y * W + x])) t[y * W + x] = v.tile;
        const d = Math.floor(R() * 4);
        x = Math.max(1, Math.min(W - 2, x + (d === 0 ? 1 : d === 1 ? -1 : 0)));
        y += d === 2 ? 1 : d === 3 ? -1 : 0;
      }
    }
  }
  hazards(t, seed);
  finds(t, seed);
  core(t, seed);
  return t;
}

/** A spot of plain rock (not the edge, the sky or the lava floor). */
const rockAt = (t: Uint8Array, x: number, y: number) => y > SURF && y < SURF + DEPTH && x > 0 && x < W - 1 && ROCKS.includes(t[y * W + x]);

/** Gas pockets and lava veins, on a random stream of their own. */
function hazards(t: Uint8Array, seed: number) {
  const R = rng((seed ^ 0x5bd1e995) >>> 0);
  // gas: small pockets of 1-3 blocks hidden in the rock, more of them deeper down
  const gasRows = DEPTH - HAZARDS.gasFrom;
  for (let i = 0; i < Math.round((2.4 * gasRows * W) / 100 / 48); i++) {
    let x = 1 + Math.floor(R() * (W - 2));
    // deeper is likelier: square root spreads them towards the bottom
    let y = SURF + HAZARDS.gasFrom + Math.floor(Math.sqrt(R()) * gasRows);
    const size = 1 + Math.floor(R() * 3);
    for (let s = 0; s < size; s++) {
      if (rockAt(t, x, y)) t[y * W + x] = GAS;
      if (R() < 0.5) x += R() < 0.5 ? 1 : -1;
      else y += R() < 0.5 ? 1 : -1;
    }
  }
  // lava: winding veins, mostly sideways, in Basalt Deep and The Abyss
  const lavaRows = CORE - HAZARDS.lavaFrom;
  for (let i = 0; i < Math.round((5 * lavaRows * W) / 100 / 48); i++) {
    let x = 1 + Math.floor(R() * (W - 2));
    let y = SURF + HAZARDS.lavaFrom + Math.floor(R() * lavaRows);
    const len = 6 + Math.floor(R() * 10);
    let dx = R() < 0.5 ? 1 : -1;
    for (let s = 0; s < len; s++) {
      if (rockAt(t, x, y)) t[y * W + x] = LAVA;
      if (R() < 0.7) x = Math.max(1, Math.min(W - 2, x + dx));
      else y += R() < 0.5 ? 1 : -1;
      if (R() < 0.15) dx = -dx;
    }
  }
}

/** Fossil stones (from 200 m) and meteorites (from the Crystal Caves), on a random stream of their own. */
function finds(t: Uint8Array, seed: number) {
  const R = rng((seed ^ 0x27d4eb2f) >>> 0);
  for (let i = 0; i < Math.round((1.8 * (DEPTH - 40) * W) / 100 / 48); i++) {
    const x = 1 + Math.floor(R() * (W - 2)), y = SURF + 40 + Math.floor(R() * (DEPTH - 40));
    if (rockAt(t, x, y)) t[y * W + x] = FOSSIL;
  }
  const from = LAYERS[4].from;
  for (let i = 0; i < Math.round((3 * (DEPTH - from) * W) / 100 / 48); i++) {
    let x = 1 + Math.floor(R() * (W - 2)), y = SURF + from + Math.floor(R() * (DEPTH - from));
    const size = 1 + Math.floor(R() * 3);
    for (let s = 0; s < size; s++) {
      if (rockAt(t, x, y)) t[y * W + x] = METEORITE;
      if (R() < 0.5) x += R() < 0.5 ? 1 : -1;
      else y += R() < 0.5 ? 1 : -1;
    }
  }
}

/** The Core: rivers of lava winding through the magma, far more of them than in the Abyss. */
function core(t: Uint8Array, seed: number) {
  const R = rng((seed ^ 0x165667b1) >>> 0);
  const rows = DEPTH - CORE;
  for (let i = 0; i < Math.round((14 * rows * W) / 100 / 48); i++) {
    let x = 1 + Math.floor(R() * (W - 2));
    let y = SURF + CORE + 4 + Math.floor(R() * (rows - 4));
    const len = 8 + Math.floor(R() * 16);
    let dx = R() < 0.5 ? 1 : -1;
    for (let s = 0; s < len; s++) {
      if (rockAt(t, x, y)) t[y * W + x] = LAVA;
      if (R() < 0.75) x = Math.max(1, Math.min(W - 2, x + dx));
      else y += R() < 0.5 ? 1 : -1;
      if (R() < 0.12) dx = -dx;
    }
  }
}

/** The freshly generated mine for a seed; kept for the last seed, so saving doesn't regenerate it every time. */
let fresh: { seed: number; tiles: Uint8Array } | null = null;
export const freshTiles = (seed: number) => (fresh?.seed === seed ? fresh.tiles : (fresh = { seed, tiles: generate(seed) }).tiles);
/** The tile at (c, r) in the fresh mine of a seed (what was there before anyone dug). */
export const freshTile = (seed: number, c: number, r: number) => freshTiles(seed)[r * W + c];

/** Run lengths (no, yes, no, …) written as varints. */
class Runs {
  private out: number[] = [];
  private on = false;
  private run = 0;
  add(yes: boolean) {
    if (yes === this.on) this.run++;
    else { this.varint(this.run); this.on = yes; this.run = 1; }
  }
  private varint(n: number) {
    while (n > 127) { this.out.push((n & 127) | 128); n >>>= 7; }
    this.out.push(n);
  }
  done(): string {
    this.varint(this.run);
    return toBase64(Uint8Array.from(this.out));
  }
}

/**
 * What changed in a mine compared with the fresh mine of its seed, in one pass: the tiles dug out,
 * the support beams put down and the lava that flowed in, each as run lengths. A save then holds a few KB
 * instead of the whole mine. The result is kept until the mine changes again, so saving twice costs nothing.
 */
export function encodeWorld(world: World): { dug: string; placed: string; lava: string } {
  if (world.encoded?.version === world.version) return world.encoded.data;
  const base = freshTiles(world.seed), tiles = world.tiles;
  const dug = new Runs(), placed = new Runs(), lava = new Runs();
  for (let i = 0; i < tiles.length; i++) {
    const now = tiles[i], was = base[i];
    dug.add(now === AIR && was !== AIR);
    placed.add(now === SUPPORT && was !== SUPPORT);
    lava.add(now === LAVA && was !== LAVA);
  }
  const data = { dug: dug.done(), placed: placed.done(), lava: lava.done() };
  world.encoded = { version: world.version, data };
  return data;
}

/** Fills every tile in the "yes" runs of `b64` with `tile`. */
function decodeRuns(world: World, b64: string, tile: number) {
  world.version++;
  world.changed = null;
  const bytes = fromBase64(b64);
  let i = 0, pos = 0, on = false;
  while (i < bytes.length && pos < world.tiles.length) {
    let n = 0, shift = 0, b: number;
    do { b = bytes[i++]; n |= (b & 127) << shift; shift += 7; } while (b & 128 && i < bytes.length);
    if (on) world.tiles.fill(tile, pos, Math.min(world.tiles.length, pos + n));
    pos += n;
    on = !on;
  }
}

/** What you dug out, compared with the fresh mine from the same seed. */
export const encodeDug = (world: World) => encodeWorld(world).dug;

/** Rebuilds a mine from its seed plus the dug-out tiles (and placed beams and flowed lava) of a save. */
export function decodeDug(seed: number, b64: string, placed?: string, lava?: string): World {
  const world = new World(seed, freshTiles(seed).slice());
  decodeRuns(world, b64, AIR);
  if (placed) decodeRuns(world, placed, SUPPORT);
  if (lava) decodeRuns(world, lava, LAVA);
  return world;
}

/** More changed tiles than this between two looks of the map, and it simply redraws everything. */
const MAX_CHANGED = 2048;

export class World {
  readonly tiles: Uint8Array;
  /** Goes up with every change, so an encoding of the mine can be reused until something changes. */
  version = 0;
  encoded: { version: number; data: { dug: string; placed: string; lava: string } } | null = null;
  /**
   * The tiles (index r * W + c) changed one by one since the map last looked, so it only redraws those.
   * null: nobody is keeping track, too much changed, or a save was loaded in one go (the map redraws everything).
   */
  changed: number[] | null = null;

  constructor(readonly seed: number, data?: Uint8Array) {
    // the fresh mine of a seed is generated once and kept (saving compares against it)
    this.tiles = data && data.length === W * H ? data : freshTiles(seed).slice();
  }

  get(c: number, r: number): number {
    if (r < 0) return AIR;
    if (c < 0 || c >= W || r >= H) return BEDROCK;
    return this.tiles[r * W + c];
  }

  set(c: number, r: number, t: number) {
    if (c >= 0 && c < W && r >= 0 && r < H && this.tiles[r * W + c] !== t) {
      this.tiles[r * W + c] = t;
      this.version++;
      if (this.changed) {
        if (this.changed.length < MAX_CHANGED) this.changed.push(r * W + c);
        else this.changed = null;
      }
    }
  }

  solid(c: number, r: number) {
    return this.get(c, r) !== AIR;
  }
}
