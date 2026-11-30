// Achievements, tracked per run. Most come in tiers (for example 1, 25, 50, 100 and 250 ores).
import { METERS_PER_TILE } from "./config";
import { ITEMS, ORE_IDS, RELICS, type ItemId } from "./items";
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
  found: Partial<Record<ItemId, number>>; // fossils and relics found, per type
  contracts: number; // contracts delivered
  cleared?: number; // 1 once every diggable block of the mine is gone
}

export const newStats = (): Stats => ({ mined: {}, ores: 0, tiles: 0, upgrades: 0, earned: 0, deepest: 0, layers: [0], found: {}, contracts: 0 });

export interface AchievementDef {
  id: string;
  name: string;
  /** What the number means, e.g. "ores mined". */
  unit: string;
  tiers: number[];
  money?: boolean;
  group: "general" | "explorer" | "collector" | "relics";
  value: (s: Stats, daysAlive: number) => number;
  /** Money for reaching tier n (1 = the first). */
  reward: (tier: number) => number;
  /** A fossil or relic: shown with its picture in the collection. */
  item?: ItemId;
  /** Hidden: shown as ??? until it's earned. */
  hidden?: boolean;
}

const ORE_TIERS = [1, 25, 50, 100, 250, 1000];
/** Rewards for the five tiers of the general achievements. */
const GENERAL_REWARD = [100, 500, 2000, 8000, 25000];
const step = (list: number[]) => (tier: number) => list[Math.min(tier, list.length) - 1] ?? 0;

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "ores", name: "Ore Miner", unit: "ores and gems mined", tiers: ORE_TIERS, group: "general", value: (s) => s.ores, reward: step([...GENERAL_REWARD, 60000]) },
  { id: "km", name: "Road Trip", unit: "km driven", tiers: [1, 5, 10, 25, 50], group: "general", value: (s) => (s.tiles * METERS_PER_TILE) / 1000, reward: step(GENERAL_REWARD) },
  { id: "upgrades", name: "Mechanic", unit: "upgrades bought", tiers: [1, 5, 15, 35, 90], group: "general", value: (s) => s.upgrades, reward: step(GENERAL_REWARD) },
  { id: "earned", name: "Money Maker", unit: "earned", money: true, tiers: [1000, 10000, 50000, 250000, 1000000], group: "general", value: (s) => s.earned, reward: step(GENERAL_REWARD) },
  { id: "contracts", name: "Contractor", unit: "contracts delivered", tiers: [1, 5, 15, 35, 75], group: "general", value: (s) => s.contracts, reward: step(GENERAL_REWARD) },
  {
    id: "clean", name: "Clean Sweep", unit: "the whole mine dug out", tiers: [1], group: "general", hidden: true,
    value: (s) => s.cleared ?? 0, reward: () => 250000,
  },
  { id: "days", name: "Survivor", unit: "days without dying", tiers: [1, 3, 7, 14, 30], group: "general", value: (_s, d) => d, reward: step(GENERAL_REWARD) },
  // a new layer pays more the deeper it is
  ...LAYERS.slice(1).map((l, i): AchievementDef => ({
    id: `layer${i + 1}`, name: l.name, unit: `reached ${l.from * METERS_PER_TILE} m`, tiers: [1], group: "explorer",
    value: (s) => (s.layers.includes(i + 1) ? 1 : 0), reward: () => [200, 500, 1500, 4000, 10000, 25000][i] ?? 25000,
  })),
  // collecting an ore pays by how valuable it is
  ...ORE_IDS.map((id): AchievementDef => ({
    id: `ore-${id}`, name: `${ITEMS[id].name} Collector`, unit: `${ITEMS[id].name.toLowerCase()} mined`, tiers: ORE_TIERS, group: "collector",
    value: (s) => s.mined[id] ?? 0,
    reward: (tier) => Math.min(50000, Math.max(50, Math.round((ITEMS[id].value * [5, 25, 40, 70, 150, 300][tier - 1]) / 10) * 10)),
  })),
  // every fossil or relic found once, and the whole collection
  ...RELICS.map(({ id }): AchievementDef => ({
    id: `relic-${id}`, name: ITEMS[id].name, unit: "found", tiers: [1], group: "relics", item: id,
    value: (s) => s.found[id] ?? 0, reward: () => Math.round(ITEMS[id].value / 2),
  })),
  {
    id: "curator", name: "Curator", unit: "different finds", tiers: [RELICS.length], group: "relics",
    value: (s) => RELICS.filter(({ id }) => (s.found[id] ?? 0) > 0).length, reward: () => 50000,
  },
];

/**
 * The money an achievement tier really pays: the first tier of a multi-tier achievement pays nothing,
 * ore achievements (Ore Miner and the collectors) pay a fifth, all others 30% of their base reward.
 */
export function rewardOf(a: AchievementDef, tier: number): number {
  if (a.tiers.length > 1 && tier <= 1) return 0;
  const share = a.id === "ores" || a.group === "collector" ? 0.2 : 0.3;
  return Math.round((a.reward(tier) * share) / 10) * 10;
}

/** How many tiers of an achievement are reached. */
export const tiersReached = (a: AchievementDef, s: Stats, daysAlive: number) => {
  const v = a.value(s, daysAlive);
  return a.tiers.filter((t) => v >= t).length;
};
