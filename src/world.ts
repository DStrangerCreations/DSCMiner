// The mine: a grid of tiles, generated from a seed.
import { LAYER_ROWS } from "./config";
import type { ItemId } from "./items";
import { rng } from "./util";

export const W = 128; // tiles wide
export const SURF = 6; // first ground row; rows above it are sky
export const DEPTH = 420; // diggable rows
export const H = SURF + DEPTH + 1; // + one row of bedrock at the bottom

// Tile ids. 1-4 are the base rock of each depth, ORE0+ are ores and gems inside that rock.
export const AIR = 0, DIRT = 1, STONE = 2, GRANITE = 3, BASALT = 4, BEDROCK = 5, CONCRETE = 6, ORE0 = 7;
export const ORES: ItemId[] = ["coal", "copper", "iron", "silver", "gold", "cobalt", "emerald", "amethyst", "sapphire", "ruby", "diamond"];
export const oreTile = (id: ItemId) => ORE0 + ORES.indexOf(id);

const MATERIAL_ITEMS: (ItemId | null)[] = [null, "dirt", "stone", "granite", "basalt"];
/** Seconds to break a block with the stock drill. */
const MATERIAL_HARDNESS = [0, 0.35, 0.7, 1.1, 1.6];
/** Extra seconds an ore or gem adds on top of the rock around it. */
const ORE_HARDNESS: Partial<Record<ItemId, number>> = {
  coal: 0.3, copper: 0.5, iron: 0.7, silver: 0.8, gold: 0.9, cobalt: 1.6,
  emerald: 1.2, amethyst: 1.3, sapphire: 1.6, ruby: 1.9, diamond: 2.6,
};

export const LAYER_NAMES = [
  "Topsoil", "Clay Beds", "Stone", "Old Stone", "Iron Rock", "Granite",
  "Crystal Caves", "Deep Granite", "Basalt", "Magma Rock", "The Abyss",
];

/** Underground layer of a row (0 at the surface), used for wear and the HUD. */
export const layerOf = (row: number) => Math.max(0, Math.min(LAYER_NAMES.length - 1, Math.floor((row - SURF) / LAYER_ROWS)));

/** The base rock at a given row. */
export function materialAt(row: number): number {
  const l = layerOf(row);
  return l <= 1 ? DIRT : l <= 4 ? STONE : l <= 7 ? GRANITE : BASALT;
}

export function itemOf(t: number): ItemId | null {
  if (t >= ORE0) return ORES[t - ORE0] ?? null;
  return MATERIAL_ITEMS[t] ?? null;
}

export function hardnessOf(t: number, row: number): number {
  if (t >= ORE0) return MATERIAL_HARDNESS[materialAt(row)] + (ORE_HARDNESS[ORES[t - ORE0]] ?? 1);
  return MATERIAL_HARDNESS[t] ?? 1;
}

export const diggable = (t: number) => t !== AIR && t !== BEDROCK && t !== CONCRETE;

export type BuildingKey = "fuel" | "market" | "garage";
export interface Building { key: BuildingKey; name: string; c0: number; c1: number }
/** The concrete platform with the shops sits in the middle, with as much mine to the left as to the right. */
const PAD_W = 28;
export const PAD0 = Math.floor((W - PAD_W) / 2), PAD1 = PAD0 + PAD_W - 1;
/** Shops on the surface (tile columns c0..c1), placed on the platform. */
export const BUILDINGS: Building[] = [
  { key: "fuel", name: "Fuel Station", c0: PAD0 + 2, c1: PAD0 + 6 },
  { key: "market", name: "Ore Market", c0: PAD0 + 10, c1: PAD0 + 15 },
  { key: "garage", name: "Garage", c0: PAD0 + 19, c1: PAD0 + 26 },
];
/** You start, and respawn, in front of the garage door. */
export const SPAWN_COL = PAD0 + 22;

interface Vein { tile: number; from: number; to: number; per100: number; size: [number, number]; into: number[] }
const ROCK = [DIRT, STONE, GRANITE, BASALT];
const ore = (id: ItemId, from: number, to: number, per100: number, size: [number, number]): Vein =>
  ({ tile: oreTile(id), from, to, per100, size, into: ROCK });

/** Clusters placed by a short random walk. Depths are rows below the surface. */
const VEINS: Vein[] = [
  // patches of the next rock type, so layers blend into each other
  { tile: STONE, from: 12, to: 80, per100: 30, size: [4, 10], into: [DIRT] },
  { tile: GRANITE, from: 150, to: 200, per100: 22, size: [4, 10], into: [STONE] },
  { tile: BASALT, from: 280, to: 320, per100: 22, size: [4, 10], into: [GRANITE] },
  ore("coal", 1, 140, 26, [3, 7]),
  ore("copper", 6, 190, 22, [3, 6]),
  ore("iron", 35, 260, 18, [3, 6]),
  ore("silver", 70, 320, 14, [2, 5]),
  ore("gold", 120, 400, 11, [2, 4]),
  ore("cobalt", 200, 420, 9, [2, 4]),
  ore("emerald", 90, 420, 7, [1, 2]),
  ore("amethyst", 140, 420, 6, [1, 2]),
  ore("sapphire", 190, 420, 5, [1, 2]),
  ore("ruby", 250, 420, 4, [1, 2]),
  ore("diamond", 300, 420, 3, [1, 1]),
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
