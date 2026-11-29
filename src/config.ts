// All balance numbers live here, so the game can be tuned without touching the logic.

/** Upgrade tiers: tier 0 is the stock part, tiers 1-6 the materials. Every tier takes 3 upgrades. */
export const TIER_NAMES = ["Stock", "Copper", "Iron", "Gold", "Emerald", "Amethyst", "Cobalt"] as const;
export const TIER_COLORS = ["#8d8f96", "#c8743a", "#a9b2bd", "#f2c037", "#2fcf7a", "#a560e8", "#2f6bff"];
export const STEPS = 3;
export const MAX_LEVEL = 6 * STEPS; // 18 upgrades per part

export type UpgradeKey = "drill" | "armor" | "tank" | "cargo";
export type Levels = Record<UpgradeKey, number>;

/** The material tier a level belongs to (0 = stock, 1-3 = copper, 4-6 = iron, …). */
export const tierOf = (level: number) => Math.ceil(level / STEPS);
const ROMAN = ["I", "II", "III"];
/** "Stock", "Copper I", "Copper II", … "Cobalt III". */
export const levelName = (level: number) => (level === 0 ? "Stock" : `${TIER_NAMES[tierOf(level)]} ${ROMAN[(level - 1) % STEPS]}`);

/** Values per tier; the 3 upgrades of a tier each add a third of the step to the next tier. */
const per = (tiers: number[]) => (level: number) => {
  const t = level / STEPS, i = Math.floor(t), f = t - i;
  return i >= tiers.length - 1 ? tiers[tiers.length - 1] : tiers[i] + (tiers[i + 1] - tiers[i]) * f;
};
/** Dig speed multiplier. */
export const drillPower = per([1, 1.45, 2, 2.7, 3.6, 4.8, 6.4]);
/** Share of the underground wear that still reaches the tank. */
export const armorWear = per([1, 0.78, 0.6, 0.46, 0.35, 0.27, 0.2]);
/** Fuel tank size in litres. */
export const tankLiters = (l: number) => Math.round(per([12, 18, 26, 36, 50, 68, 90])(l));
/** How many items the cargo hold carries. */
export const cargoSlots = (l: number) => Math.round(per([25, 40, 55, 70, 85, 100, 120])(l));

const TIER_PRICE = [0, 150, 600, 2000, 6000, 16000, 40000];

export interface UpgradeDef {
  key: UpgradeKey;
  name: string;
  blurb: string;
  mult: number; // price multiplier for this upgrade line
  stat: (level: number) => string;
}

export const UPGRADES: UpgradeDef[] = [
  { key: "drill", name: "Drill", blurb: "Cracks and breaks rock faster.", mult: 1.1, stat: (l) => `${drillPower(l).toFixed(2)}× dig speed` },
  { key: "armor", name: "Armor", blurb: "Your tank wears down slower underground.", mult: 1, stat: (l) => `${Math.round((1 - armorWear(l)) * 100)}% less wear` },
  { key: "tank", name: "Fuel Tank", blurb: "Stay down longer before you run dry.", mult: 0.8, stat: (l) => `${tankLiters(l)} L tank` },
  { key: "cargo", name: "Cargo Hold", blurb: "Carry more blocks, ore and gems.", mult: 0.9, stat: (l) => `${cargoSlots(l)} items` },
];

/** Price of upgrade `level` (1-18): a third of the tier price, a bit more for each step within the tier. */
export const upgradePrice = (u: UpgradeDef, level: number) => {
  const step = (level - 1) % STEPS;
  return Math.round((TIER_PRICE[tierOf(level)] * u.mult * [0.8, 1, 1.2][step]) / STEPS / 5) * 5;
};

/** Movement in tiles per second. The tank moves one tile at a time in four directions; there is no gravity. */
export const PHYS = { speed: 4, climb: 2.6 };
/** Fuel use in litres per second (only underground), and the price per litre. */
export const FUEL = { drive: 0.09, climb: 0.144, dig: 0.126, price: 3 };
/**
 * Hull: wear per second underground grows by `layerMult` for every layer you go down,
 * armor scales it down. At 0 the tank is destroyed and you respawn at the garage.
 */
export const HULL = { max: 100, wearBase: 0.1, layerMult: 1.3, repairPrice: 2 };
export const START_MONEY = 25;
/** One tile is 10 metres. */
export const METERS_PER_TILE = 10;

/** Turbo boost skill (Shift): double speed for a few seconds, then a cooldown. */
export const BOOST = { price: 5000, duration: 5, cooldown: 30, speed: 2, fuel: 1.6 };
/** LED light: see further and less dark underground. */
export const LED = { price: 1000, light: 1.4, dark: 0.75 };
/** Items for sale at the market; they go in your inventory and are used with a right-click. */
export const TOOL_PRICE = { teleport: 250, repairkit: 150, jerrycan: 60 } as const;
export const REPAIR_KIT_HULL = 50;
export const JERRYCAN_FUEL = 0.25;

/** A day lasts 10 minutes: 7 minutes of daylight and 3 of night. */
export const DAY = { length: 600, light: 420 };
/** Cracks in rock you stopped drilling heal after this many seconds, at this rate per second. */
export const CRACK_HEAL = { after: 4, rate: 0.25 };
/** Seconds between automatic saves: on this device every 5 minutes, to the cloud every 15. */
export const AUTOSAVE = { local: 300, cloud: 900 };
