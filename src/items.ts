// Everything you can carry: dug-out rock, ores and gems, rare fossils and relics, and tools bought at the market.
import { SELL_RATE } from "./config";

export type ItemId =
  | "dirt" | "clay" | "stone" | "granite" | "basalt"
  | "coal" | "copper" | "iron" | "silver" | "gold" | "cobalt"
  | "emerald" | "amethyst" | "sapphire" | "ruby" | "diamond" | "meteorite" | "sunstone" | "magma"
  | "teleport" | "repairkit" | "jerrycan" | "dynamite" | "beacon" | "support"
  | "ammonite" | "trilobite" | "oldpick" | "fossilbone" | "minerlamp" | "fossilskull" | "goldcoin" | "idol"
  | "copperbar" | "ironbar" | "silverbar" | "goldbar" | "cobaltbar";

export type ItemKind = "rock" | "ore" | "gem" | "relic" | "tool" | "bar";

export interface ItemDef {
  name: string;
  value: number; // what the market pays (tools can't be sold)
  color: string;
  kind: ItemKind;
}

export const ITEMS: Record<ItemId, ItemDef> = {
  dirt: { name: "Dirt", value: 1, color: "#7a5233", kind: "rock" },
  clay: { name: "Clay", value: 2, color: "#a0583c", kind: "rock" },
  stone: { name: "Stone", value: 2, color: "#7d8089", kind: "rock" },
  granite: { name: "Granite", value: 3, color: "#8e716c", kind: "rock" },
  basalt: { name: "Basalt", value: 5, color: "#3c3f4a", kind: "rock" },
  magma: { name: "Magma Rock", value: 8, color: "#8a2e16", kind: "rock" },
  coal: { name: "Coal", value: 8, color: "#26262c", kind: "ore" },
  copper: { name: "Copper", value: 18, color: "#d9773a", kind: "ore" },
  iron: { name: "Iron", value: 35, color: "#c9a588", kind: "ore" },
  silver: { name: "Silver", value: 70, color: "#dfe4ec", kind: "ore" },
  gold: { name: "Gold", value: 140, color: "#ffcf3a", kind: "ore" },
  cobalt: { name: "Cobalt", value: 300, color: "#4f86ff", kind: "ore" },
  emerald: { name: "Emerald", value: 240, color: "#2fd47e", kind: "gem" },
  amethyst: { name: "Amethyst", value: 400, color: "#b26bff", kind: "gem" },
  sapphire: { name: "Sapphire", value: 700, color: "#2348e0", kind: "gem" },
  ruby: { name: "Ruby", value: 1100, color: "#ff2d55", kind: "gem" },
  diamond: { name: "Diamond", value: 2000, color: "#c4f6ff", kind: "gem" },
  sunstone: { name: "Sunstone", value: 3000, color: "#ff9a2a", kind: "gem" },
  meteorite: { name: "Meteorite", value: 260, color: "#8a6cff", kind: "ore" },
  ammonite: { name: "Ammonite", value: 900, color: "#d8b98a", kind: "relic" },
  trilobite: { name: "Trilobite", value: 1200, color: "#8f8270", kind: "relic" },
  oldpick: { name: "Old Pickaxe", value: 1500, color: "#9aa3ad", kind: "relic" },
  fossilbone: { name: "Dino Bone", value: 2500, color: "#efe3c8", kind: "relic" },
  minerlamp: { name: "Miner's Lamp", value: 3000, color: "#e0a83a", kind: "relic" },
  fossilskull: { name: "Raptor Skull", value: 6000, color: "#f2e8d2", kind: "relic" },
  goldcoin: { name: "Ancient Coin", value: 8000, color: "#ffcf3a", kind: "relic" },
  idol: { name: "Golden Idol", value: 20000, color: "#f5b80f", kind: "relic" },
  // bars: their value is set below, from the ore they're made of
  copperbar: { name: "Copper Bar", value: 0, color: "#d9773a", kind: "bar" },
  ironbar: { name: "Iron Bar", value: 0, color: "#c9a588", kind: "bar" },
  silverbar: { name: "Silver Bar", value: 0, color: "#dfe4ec", kind: "bar" },
  goldbar: { name: "Gold Bar", value: 0, color: "#ffcf3a", kind: "bar" },
  cobaltbar: { name: "Cobalt Bar", value: 0, color: "#4f86ff", kind: "bar" },
  teleport: { name: "Teleport Home", value: 0, color: "#7c5cff", kind: "tool" },
  repairkit: { name: "Repair Kit", value: 0, color: "#4caf50", kind: "tool" },
  jerrycan: { name: "Jerrycan", value: 0, color: "#c0392b", kind: "tool" },
  dynamite: { name: "Dynamite", value: 0, color: "#d63a2a", kind: "tool" },
  beacon: { name: "Lift Beacon", value: 0, color: "#ffb02e", kind: "tool" },
  support: { name: "Support Beam", value: 0, color: "#a06a36", kind: "tool" },
};

/** Display order: cheap rock first, rare gems after, tools last. */
// what you earn is SELL_RATE of the list prices above (tools aren't sold)
for (const d of Object.values(ITEMS)) if (d.kind !== "tool" && d.kind !== "bar") d.value = Math.max(1, Math.round(d.value * SELL_RATE));

/** The smelter: SMELT.ore of an ore and one coal make a bar worth SMELT.bonus× the ore that went in. */
export const SMELT = { ore: 5, coal: 1, bonus: 1.5 };
export const BARS: { ore: ItemId; bar: ItemId }[] = [
  { ore: "copper", bar: "copperbar" }, { ore: "iron", bar: "ironbar" }, { ore: "silver", bar: "silverbar" },
  { ore: "gold", bar: "goldbar" }, { ore: "cobalt", bar: "cobaltbar" },
];
for (const { ore, bar } of BARS) ITEMS[bar].value = Math.round(ITEMS[ore].value * SMELT.ore * SMELT.bonus);

export const ITEM_ORDER = Object.keys(ITEMS) as ItemId[];
/** Fossils and relics, and from how deep (rows below the surface) each one can turn up. Deeper ones are rarer. */
export const RELICS: { id: ItemId; from: number; weight: number }[] = [
  { id: "ammonite", from: 100, weight: 10 }, { id: "trilobite", from: 200, weight: 8 }, { id: "oldpick", from: 200, weight: 7 },
  { id: "fossilbone", from: 300, weight: 6 }, { id: "minerlamp", from: 400, weight: 5 }, { id: "fossilskull", from: 500, weight: 4 },
  { id: "goldcoin", from: 700, weight: 3 }, { id: "idol", from: 900, weight: 2 },
];
/** Chance that a broken block of rock hides a fossil or relic. */
/** Ores and gems: these count for "ores mined" and each has its own collector achievement. */
export const ORE_IDS = ITEM_ORDER.filter((id) => ITEMS[id].kind === "ore" || ITEMS[id].kind === "gem");
