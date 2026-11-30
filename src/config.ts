// All balance numbers live here, so the game can be tuned without touching the logic.

/**
 * Upgrade tiers: tier 0 is the stock part, then the materials. Most tiers take 3 upgrades;
 * Prismarine, the last one, takes 5.
 */
export const TIER_NAMES = ["Stock", "Copper", "Iron", "Gold", "Emerald", "Amethyst", "Cobalt", "Obsidian", "Prismarine"] as const;
export const TIER_COLORS = ["#8d8f96", "#c8743a", "#a9b2bd", "#f2c037", "#2fcf7a", "#a560e8", "#2f6bff", "#4b3a63", "#3fd6c4"];
/** Tier colours for text and bars in the menus: dark Obsidian gets a lighter shade so it stays readable. */
export const TIER_UI_COLORS = TIER_COLORS.map((c, t) => (TIER_NAMES[t] === "Obsidian" ? "#9d84c9" : c));
/** Upgrades per tier (tier 0, the stock part, has none). */
export const TIER_STEPS = [0, 3, 3, 3, 3, 3, 3, 3, 5];
/** Upgrades per tier in the first version of the game (for loading old saves). */
export const STEPS = 3;
/** The level a part has once tier t is complete: 0, 3, 6, … 18, 21, 26. */
const TIER_END = TIER_STEPS.map((_, t) => TIER_STEPS.slice(0, t + 1).reduce((a, b) => a + b, 0));
export const MAX_LEVEL = TIER_END[TIER_END.length - 1]; // 26 upgrades per part
export const PRISMARINE = TIER_NAMES.indexOf("Prismarine");

export type UpgradeKey = "drill" | "engine" | "armor" | "tank" | "cargo" | "cooling";
export type Levels = Record<UpgradeKey, number>;

/** The material tier a level belongs to (0 = stock, 1-3 = copper, 4-6 = iron, … 22-26 = prismarine). */
export const tierOf = (level: number) => (level <= 0 ? 0 : TIER_END.findIndex((end) => level <= end));
/** Which upgrade of its tier a level is (0 = the first). */
export const stepOf = (level: number) => level - 1 - TIER_END[tierOf(level) - 1];
const ROMAN = ["I", "II", "III", "IV", "V"];
/** "Stock", "Copper I", "Copper II", … "Prismarine V". */
/** The first level of tier t (Copper I = 1, Iron I = 4, … Obsidian I = 19). */
export const firstLevel = (tier: number) => (tier <= 0 ? 0 : TIER_END[tier - 1] + 1);
export const OBSIDIAN = TIER_NAMES.indexOf("Obsidian");
export const levelName = (level: number) => (level === 0 ? "Stock" : `${TIER_NAMES[tierOf(level)]} ${ROMAN[stepOf(level)]}`);

/** Values per tier; each upgrade of a tier adds an equal part of the step to the next tier. */
const per = (tiers: number[]) => (level: number) => {
  if (level >= MAX_LEVEL) return tiers[tiers.length - 1];
  const t = Math.max(0, TIER_END.findIndex((end, i) => level >= end && level < TIER_END[i + 1]));
  const f = (level - TIER_END[t]) / (TIER_END[t + 1] - TIER_END[t]);
  return tiers[t] + (tiers[t + 1] - tiers[t]) * f;
};
// Obsidian is 10% better than Cobalt at everything, Prismarine another 25% better than Obsidian
const OBS = 1.1, PRISM = 1.25;
/** Dig speed multiplier. */
export const drillPower = per([1, 1.45, 2, 2.7, 3.6, 4.8, 6.4, 6.4 * OBS, 6.4 * OBS * PRISM]);
/** Driving and climbing speed multiplier from the engine: a little faster with every upgrade (1-2% a step). */
export const enginePower = per([1, 1.03, 1.06, 1.09, 1.12, 1.16, 1.2, 1.26, 1.35]);
/** Share of the underground wear that still reaches the tank (less is better). */
export const armorWear = per([1, 0.78, 0.6, 0.46, 0.35, 0.27, 0.2, 0.2 / OBS, 0.2 / OBS / PRISM]);
/** Fuel tank size in litres. */
export const tankLiters = (l: number) => Math.round(per([12, 18, 26, 36, 50, 68, 90, 90 * OBS, 90 * OBS * PRISM])(l));
/** How many items the cargo hold carries. */
export const cargoSlots = (l: number) => Math.round(per([25, 40, 55, 70, 85, 100, 120, 120 * OBS, 120 * OBS * PRISM])(l));
/** Share of the heat (below 3000 m and next to lava) that still reaches the tank (less is better). */
export const heatFactor = per([1, 0.8, 0.64, 0.5, 0.38, 0.28, 0.2, 0.2 / OBS, 0.2 / OBS / PRISM]);
/** Prismarine's special bonus: once every part has at least one Prismarine upgrade, the tank drives 1.2× as fast. */
export const PRISMARINE_SPEED = 1.2;
/** How many of the four parts have reached Prismarine. */
export const prismarineParts = (levels: Levels) => Object.values(levels).filter((l) => tierOf(l) >= PRISMARINE).length;
export const speedBonus = (levels: Levels) => (prismarineParts(levels) === Object.keys(levels).length ? PRISMARINE_SPEED : 1);

const TIER_PRICE = [0, 150, 600, 2000, 6000, 16000, 40000, 100000, 250000];

export interface UpgradeDef {
  key: UpgradeKey;
  name: string;
  blurb: string;
  mult: number; // price multiplier for this upgrade line
  stat: (level: number) => string;
}

export const UPGRADES: UpgradeDef[] = [
  { key: "drill", name: "Drill", blurb: "Cracks and breaks rock faster.", mult: 1.1, stat: (l) => `${drillPower(l).toFixed(2)}× dig speed` },
  { key: "engine", name: "Engine", blurb: "Drives and climbs faster through your tunnels.", mult: 1.05, stat: (l) => `${enginePower(l).toFixed(2)}× speed` },
  { key: "armor", name: "Armor", blurb: "Your tank wears down slower underground.", mult: 1, stat: (l) => `${Math.round((1 - armorWear(l)) * 100)}% less wear` },
  { key: "tank", name: "Fuel Tank", blurb: "Stay down longer before you run dry.", mult: 0.8, stat: (l) => `${tankLiters(l)} L tank` },
  { key: "cargo", name: "Cargo Hold", blurb: "Carry more blocks, ore and gems.", mult: 0.9, stat: (l) => `${cargoSlots(l)} items` },
  { key: "cooling", name: "Cooling", blurb: "Keeps the heat out below 3000 m and next to lava.", mult: 0.85, stat: (l) => `${Math.round((1 - heatFactor(l)) * 100)}% less heat` },
];

/** Price of upgrade `level` (1-26): the tier price spread over its upgrades, a bit more for each step within the tier. */
export const upgradePrice = (u: UpgradeDef, level: number) => {
  const t = tierOf(level), n = TIER_STEPS[t];
  const factor = 0.8 + (0.4 * stepOf(level)) / (n - 1);
  return Math.round((TIER_PRICE[t] * u.mult * factor) / n / 5) * 5;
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
export const METERS_PER_TILE = 5;

/** Turbo boost skill (Shift): double speed for a few seconds, then a cooldown. */
export const BOOST = { price: 5000, duration: 5, cooldown: 30, speed: 2, fuel: 1.6 };
/**
 * Skill upgrades (Garage → Skills, after buying a skill): three levels, each one shortens the cooldown.
 * `cut` is the total number of seconds off the cooldown at level 0-3.
 */
export const SKILL_UPGRADE = { prices: [10000, 25000, 50000], cut: [0, 3, 7, 13] };
export const MAX_SKILL_LEVEL = SKILL_UPGRADE.prices.length;
/** Skills: bought once in the garage; each player puts two of them in their skill slots. */
export type SkillId = "boost" | "scanner" | "overdrive" | "water";
export const SKILL_IDS: SkillId[] = ["boost", "scanner", "overdrive", "water"];
export const SKILL_SLOTS = 2;
export const SKILL_INFO: Record<SkillId, { name: string; short: string; icon: string }> = {
  boost: { name: "Turbo Boost", short: "Boost", icon: "🔥" },
  scanner: { name: "Scanner", short: "Scan", icon: "📡" },
  overdrive: { name: "Overdrive Drill", short: "Overdrive", icon: "⚙️" },
  water: { name: "Water Cannon", short: "Water", icon: "💧" },
};
/** Scanner skill: a sonar pulse that shows ores, gems, gas and lava within `radius` tiles for a few seconds. */
export const SCANNER = { price: 5000, duration: 4, cooldown: 25, radius: 8 };
/** Overdrive Drill skill: the drill works `power`× as fast for a few seconds, burning `fuel`× fuel while drilling. */
export const OVERDRIVE = { price: 5000, duration: 6, cooldown: 30, power: 3, fuel: 1.5 };
/**
 * Water Cannon skill: cools the nearest `blocks` lava blocks within `reach` tiles away (they turn into open space),
 * one more block for every upgrade level. Its upgrades don't change the cooldown.
 */
export const WATER = { price: 5000, cooldown: 20, blocks: 1, reach: 3.5 };
/**
 * LED light, three levels (Market): each one lights further and makes the dark less dark.
 * `light` and `dark` are per level, 0 = no LED.
 */
export const LED = { prices: [2000, 6000, 15000], light: [1, 1.4, 1.75, 2.1], dark: [1, 0.75, 0.6, 0.48] };
export const MAX_LED = LED.prices.length;
/**
 * Items for sale at the market; they go in your inventory and are used with a right-click.
 * Dynamite costs more the deeper you have been (see Game.toolPrice).
 */
export const TOOL_PRICE = { teleport: 500, repairkit: 300, jerrycan: 120, dynamite: 240, beacon: 800, support: 200 } as const;
/** Dynamite: blows up the 3×3 blocks around the tank (their cargo is yours) and dents your own hull a little. */
export const DYNAMITE = { perLayer: 120, selfDamage: 8 };
/** Lift beacons: your own teleport points; the oldest goes when you place one more. */
export const BEACONS = 3;
/** Taking a lift beacon away again (Market → Teleports). */
export const BEACON_REMOVE = 500;
/** Tow cable (market, once): pull a teammate who ran out of fuel up to the surface. Towing burns more fuel. */
export const TOW_CABLE = { price: 1600, fuel: 1.5 };
/**
 * Hazards. Heat: below `from` rows (3000 m) the tank takes `base` extra wear per second, growing `perLayer`×
 * every 100 rows; lava burns `lava` per second while you stand next to it. Cooling reduces both.
 * Gas: a pocket explodes when you drill it out: `first` damage, `more` for every other block of the
 * pocket that goes off with it, at most `max` (armor softens it).
 */
export const HEAT = { from: 600, base: 0.35, perLayer: 1.5, lava: 8, core: 2.5 };
export const GAS_BLAST = { first: 25, more: 10, max: 45 };
export const REPAIR_KIT_HULL = 25;
export const JERRYCAN_FUEL = 0.25;
/**
 * The Magma Worm, boss of The Core. It swims through lava (a step every `step` s), pushes lava at you every
 * `spit` s and bites a tank next to its head. Water on it does `water` damage per block, dynamite `dynamite`;
 * after a hit it dives and comes back `back` s later. It shows up `every` s or so while you're in The Core.
 */
export const WORM = { hp: 12, length: 7, step: 0.45, spit: 4, bite: 12, biteEvery: 1.6, water: 2, dynamite: 4, back: 8, every: 25, reward: 5000 };
/**
 * Lost miners: from `from` rows deep (1500 m) on, each morning there is a `chance` that someone is trapped in a
 * cave; bringing them up pays `base` + `perRow` per row of depth. Residents give a discount (`pct` range) or a tip.
 */
export const RESCUE = { from: 300, chance: 0.35, base: 200, perRow: 1.5, offerChance: 0.65, pct: [0.15, 0.3] };
/** The mole (Market): three levels, each sniffs further: level 1 fossils and crates, 2 also gems, 3 also rich ore. */
export const MOLE = { prices: [5000, 8000, 15000], range: [15, 20, 25] };
/** Pressing the horn again only works after this many seconds. */
export const HORN_GAP = 0.8;
/** Lava runs into tunnels you open next to it: one block every `step` seconds, at most `reach` blocks from where it was. */
export const LAVA_FLOW = { step: 0.35, reach: 10 };
/** Everything you sell is worth this share of its list price (the game got 20% stingier). */
export const SELL_RATE = 0.8;
/** Contracts pay this much more than the market does. */
export const CONTRACT_BONUS = 1.2;

/** A day lasts 10 minutes: 7 minutes of daylight and 3 of night. */
export const DAY = { length: 600, light: 420 };
/** Cracks in rock you stopped drilling heal after this many seconds, at this rate per second. */
export const CRACK_HEAL = { after: 4, rate: 0.25 };
/** Seconds between automatic saves: on this device every 5 minutes, to the cloud every 15. */
export const AUTOSAVE = { local: 300, cloud: 900 };
