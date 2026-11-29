// The mine: a grid of tiles, generated from a seed. One tile is 10 metres.
import type { ItemId } from "./items";
import { fromBase64, rng, toBase64 } from "./util";

export const W = 128; // tiles wide
export const SURF = 6; // first ground row; rows above it are sky
export const DEPTH = 560; // diggable rows (5600 m)
export const H = SURF + DEPTH + 1; // + one row of bedrock at the bottom

// Tile ids. 1-5 are the base rock of each depth, ORE0+ are ores and gems inside that rock.
export const AIR = 0, DIRT = 1, CLAY = 2, STONE = 3, GRANITE = 4, BASALT = 5, BEDROCK = 6, CONCRETE = 7, ORE0 = 8;
export const ROCKS = [DIRT, CLAY, STONE, GRANITE, BASALT];
export const ORES: ItemId[] = ["coal", "copper", "iron", "silver", "gold", "cobalt", "emerald", "amethyst", "sapphire", "ruby", "diamond"];
export const oreTile = (id: ItemId) => ORE0 + ORES.indexOf(id);

const MATERIAL_ITEMS: (ItemId | null)[] = [null, "dirt", "clay", "stone", "granite", "basalt"];
/** Seconds to break a block with the stock drill. */
const MATERIAL_HARDNESS = [0, 0.35, 0.5, 0.7, 1.1, 1.6];
/** Extra seconds an ore or gem adds on top of the rock around it. */
const ORE_HARDNESS: Partial<Record<ItemId, number>> = {
  coal: 0.3, copper: 0.5, iron: 0.7, silver: 0.8, gold: 0.9, cobalt: 1.6,
  emerald: 1.2, amethyst: 1.3, sapphire: 1.6, ruby: 1.9, diamond: 2.6,
};

/** The layers of the mine; `from` is the depth in rows (×10 m). Reaching one for the first time is announced. */
export const LAYERS = [
  { name: "Topsoil", from: 0, mat: DIRT },
  { name: "Clay Pits", from: 50, mat: CLAY },
  { name: "Stone Depths", from: 100, mat: STONE },
  { name: "Granite Halls", from: 200, mat: GRANITE },
  { name: "Crystal Caves", from: 300, mat: GRANITE },
  { name: "Basalt Deep", from: 400, mat: BASALT },
  { name: "The Abyss", from: 500, mat: BASALT },
];

/** Layer index of a row (0 at the surface), used for wear, the depth meter and the announcements. */
export function layerOf(row: number): number {
  const d = row - SURF;
  let l = 0;
  for (let i = 0; i < LAYERS.length; i++) if (d >= LAYERS[i].from) l = i;
  return l;
}

/** The base rock at a given row. */
export const materialAt = (row: number) => LAYERS[layerOf(row)].mat;

export function itemOf(t: number): ItemId | null {
  if (t >= ORE0) return ORES[t - ORE0] ?? null;
  return MATERIAL_ITEMS[t] ?? null;
}

export function hardnessOf(t: number, row: number): number {
  if (t >= ORE0) return MATERIAL_HARDNESS[materialAt(row)] + (ORE_HARDNESS[ORES[t - ORE0]] ?? 1);
  return MATERIAL_HARDNESS[t] ?? 1;
}

export const diggable = (t: number) => t !== AIR && t !== BEDROCK && t !== CONCRETE;

export type BuildingKey = "fuel" | "market" | "paint" | "garage";
export interface Building { key: BuildingKey; name: string; c0: number; c1: number }
/** The concrete platform with the shops sits in the middle, with as much mine to the left as to the right. */
const PAD_W = 37;
export const PAD0 = Math.floor((W - PAD_W) / 2), PAD1 = PAD0 + PAD_W - 1;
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

/** Clusters placed by a short random walk. Depths are rows below the surface. */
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

function generate(seed: number): Uint8Array {
  const R = rng(seed);
  const t = new Uint8Array(W * H);
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      t[r * W + c] = r < SURF ? AIR : r === H - 1 || c === 0 || c === W - 1 ? BEDROCK : materialAt(r);
    }
  }
  // concrete pads under the shops
  for (let c = PAD0; c <= PAD1; c++) t[SURF * W + c] = CONCRETE;

  // caves: wandering tunnels of air, deeper than the first layer
  const carve = (x: number, y: number, rad: number) => {
    for (let r = Math.floor(y - rad); r <= y + rad; r++) {
      for (let c = Math.floor(x - rad); c <= x + rad; c++) {
        if (r > SURF + 20 && r < H - 1 && c > 0 && c < W - 1 && (c - x) ** 2 + (r - y) ** 2 <= rad * rad) t[r * W + c] = AIR;
      }
    }
  };
  for (let i = 0; i < Math.round(((DEPTH / 14) * W) / 48); i++) {
    let x = 2 + R() * (W - 4), y = SURF + 25 + R() * (DEPTH - 30), ang = R() * Math.PI * 2;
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
        if (y > SURF && y < H - 1 && v.into.includes(t[y * W + x])) t[y * W + x] = v.tile;
        const d = Math.floor(R() * 4);
        x = Math.max(1, Math.min(W - 2, x + (d === 0 ? 1 : d === 1 ? -1 : 0)));
        y += d === 2 ? 1 : d === 3 ? -1 : 0;
      }
    }
  }
  return t;
}

/** The freshly generated mine for a seed; kept for the last seed, so saving doesn't regenerate it every time. */
let fresh: { seed: number; tiles: Uint8Array } | null = null;
const freshTiles = (seed: number) => (fresh?.seed === seed ? fresh.tiles : (fresh = { seed, tiles: generate(seed) }).tiles);

/**
 * What you dug out, compared with the fresh mine from the same seed, as alternating run lengths
 * (untouched, dug, untouched, …) in varints. A save then holds a few KB instead of the whole mine.
 */
export function encodeDug(world: World): string {
  const base = freshTiles(world.seed), out: number[] = [];
  const varint = (n: number) => {
    while (n > 127) { out.push((n & 127) | 128); n >>>= 7; }
    out.push(n);
  };
  let dug = false, run = 0;
  for (let i = 0; i < world.tiles.length; i++) {
    const d = world.tiles[i] === AIR && base[i] !== AIR;
    if (d === dug) run++;
    else { varint(run); dug = d; run = 1; }
  }
  varint(run);
  return toBase64(Uint8Array.from(out));
}

/** Rebuilds a mine from its seed plus the dug-out tiles of a save. */
export function decodeDug(seed: number, b64: string): World {
  const world = new World(seed, freshTiles(seed).slice());
  const bytes = fromBase64(b64);
  let i = 0, pos = 0, dug = false;
  while (i < bytes.length && pos < world.tiles.length) {
    let n = 0, shift = 0, b: number;
    do { b = bytes[i++]; n |= (b & 127) << shift; shift += 7; } while (b & 128 && i < bytes.length);
    if (dug) world.tiles.fill(AIR, pos, Math.min(world.tiles.length, pos + n));
    pos += n;
    dug = !dug;
  }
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
