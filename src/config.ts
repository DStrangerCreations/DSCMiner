// All balance numbers live here, so the game can be tuned without touching the logic.

/** Upgrade tiers: level 0 is the stock part, levels 1-6 are the six upgrades. */
export const TIER_NAMES = ["Stock", "Copper", "Iron", "Gold", "Emerald", "Amethyst", "Cobalt"] as const;
export const TIER_COLORS = ["#8d8f96", "#c8743a", "#a9b2bd", "#f2c037", "#2fcf7a", "#a560e8", "#2f6bff"];
export const MAX_LEVEL = 6;

export type UpgradeKey = "drill" | "armor" | "tank" | "cargo";
export type Levels = Record<UpgradeKey, number>;

/** Dig speed multiplier per drill level. */
export const DRILL_POWER = [1, 1.45, 2, 2.7, 3.6, 4.8, 6.4];
/** Share of the underground wear that still reaches the cart, per armor level. */
export const ARMOR_WEAR = [1, 0.78, 0.6, 0.46, 0.35, 0.27, 0.2];
/** Fuel tank size in litres, per tank level. */
export const TANK_LITERS = [12, 18, 26, 36, 50, 68, 90];
/** Inventory slots, per cargo level (every dug block takes one slot). */
export const CARGO_SLOTS = [25, 40, 55, 70, 85, 100, 120];

const BASE_PRICE = [0, 150, 600, 2000, 6000, 16000, 40000];

export interface UpgradeDef {
  key: UpgradeKey;
  name: string;
  blurb: string;
  mult: number; // price multiplier for this upgrade line
  stat: (level: number) => string;
}

export const UPGRADES: UpgradeDef[] = [
  { key: "drill", name: "Drill", blurb: "Cracks and breaks rock faster.", mult: 1.1, stat: (l) => `${DRILL_POWER[l]}× dig speed` },
  { key: "armor", name: "Armor", blurb: "Your cart wears down slower underground.", mult: 1, stat: (l) => `${Math.round((1 - ARMOR_WEAR[l]) * 100)}% less wear` },
  { key: "tank", name: "Fuel Tank", blurb: "Stay down longer before you run dry.", mult: 0.8, stat: (l) => `${TANK_LITERS[l]} L tank` },
  { key: "cargo", name: "Cargo Hold", blurb: "Carry more blocks, ore and gems.", mult: 0.9, stat: (l) => `${CARGO_SLOTS[l]} slots` },
];

export const upgradePrice = (u: UpgradeDef, level: number) => Math.round((BASE_PRICE[level] * u.mult) / 5) * 5;

/** Physics in tiles and seconds. */
export const PHYS = { gravity: 20, thrust: 36, accel: 26, maxSpeed: 4.2, maxRise: 5.5, maxFall: 14, friction: 18, airFriction: 4 };
/** The cart's collision box in tiles (it fits through a one-tile tunnel). */
export const CART = { w: 0.84, h: 0.7 };
/** Fuel use in litres per second (only underground), and the price per litre. */
export const FUEL = { drive: 0.1, dig: 0.14, thrust: 0.18, price: 3 };
/**
 * Hull: wear per second underground grows by `layerMult` for every layer you go down,
 * armor scales it down. A hard landing above `fallSafe` tiles/s also costs hull.
 */
export const HULL = { max: 100, wearBase: 0.2, layerMult: 1.3, repairPrice: 2, fallSafe: 9, fallDamage: 7 };
/** Rows per underground layer. */
export const LAYER_ROWS = 40;
export const START_MONEY = 25;
