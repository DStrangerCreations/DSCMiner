// Achievements, tracked per run. Most come in tiers (for example 1, 25, 50, 100 and 250 ores).
import { METERS_PER_TILE } from "./config";
import { ITEMS, ORE_IDS, type ItemId } from "./items";
import { LAYERS } from "./world";

/** What a run has done so far; saved with the game. */
export interface Stats {
  mined: Partial<Record<ItemId, number>>; // ores and gems mined, per type
  ores: number; // all ores and gems mined
  tiles: number; // tiles driven
  upgrades: number; // upgrades bought
  earned: number; // money from selling
  deepest: number; // deepest row below the surface
  layers: number[]; // layers discovered
}

export const newStats = (): Stats => ({ mined: {}, ores: 0, tiles: 0, upgrades: 0, earned: 0, deepest: 0, layers: [0] });

export interface AchievementDef {
  id: string;
  name: string;
  /** What the number means, e.g. "ores mined". */
  unit: string;
  tiers: number[];
  money?: boolean;
  group: "general" | "explorer" | "collector";
  value: (s: Stats, daysAlive: number) => number;
}

const ORE_TIERS = [1, 25, 50, 100, 250];

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "ores", name: "Ore Miner", unit: "ores and gems mined", tiers: ORE_TIERS, group: "general", value: (s) => s.ores },
  { id: "km", name: "Road Trip", unit: "km driven", tiers: [1, 5, 10, 25, 50], group: "general", value: (s) => (s.tiles * METERS_PER_TILE) / 1000 },
  { id: "upgrades", name: "Mechanic", unit: "upgrades bought", tiers: [1, 5, 15, 35, 72], group: "general", value: (s) => s.upgrades },
  { id: "earned", name: "Money Maker", unit: "earned", money: true, tiers: [1000, 10000, 50000, 250000, 1000000], group: "general", value: (s) => s.earned },
  { id: "days", name: "Survivor", unit: "days without dying", tiers: [1, 3, 7, 14, 30], group: "general", value: (_s, d) => d },
  ...LAYERS.slice(1).map((l, i): AchievementDef => ({
    id: `layer${i + 1}`, name: l.name, unit: `reached ${l.from * METERS_PER_TILE} m`, tiers: [1], group: "explorer",
    value: (s) => (s.layers.includes(i + 1) ? 1 : 0),
  })),
  ...ORE_IDS.map((id): AchievementDef => ({
    id: `ore-${id}`, name: `${ITEMS[id].name} Collector`, unit: `${ITEMS[id].name.toLowerCase()} mined`, tiers: ORE_TIERS, group: "collector",
    value: (s) => s.mined[id] ?? 0,
  })),
];

/** How many tiers of an achievement are reached. */
export const tiersReached = (a: AchievementDef, s: Stats, daysAlive: number) => {
  const v = a.value(s, daysAlive);
  return a.tiers.filter((t) => v >= t).length;
};
