// Everything you can carry: dug-out rock, ores and gems, and tools bought at the market.

export type ItemId =
  | "dirt" | "clay" | "stone" | "granite" | "basalt"
  | "coal" | "copper" | "iron" | "silver" | "gold" | "cobalt"
  | "emerald" | "amethyst" | "sapphire" | "ruby" | "diamond"
  | "teleport" | "repairkit" | "jerrycan" | "dynamite" | "beacon" | "support";

export type ItemKind = "rock" | "ore" | "gem" | "tool";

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
  teleport: { name: "Teleport Home", value: 0, color: "#7c5cff", kind: "tool" },
  repairkit: { name: "Repair Kit", value: 0, color: "#4caf50", kind: "tool" },
  jerrycan: { name: "Jerrycan", value: 0, color: "#c0392b", kind: "tool" },
  dynamite: { name: "Dynamite", value: 0, color: "#d63a2a", kind: "tool" },
  beacon: { name: "Lift Beacon", value: 0, color: "#ffb02e", kind: "tool" },
  support: { name: "Support Beam", value: 0, color: "#a06a36", kind: "tool" },
};

/** Display order: cheap rock first, rare gems after, tools last. */
export const ITEM_ORDER = Object.keys(ITEMS) as ItemId[];
/** Ores and gems: these count for "ores mined" and each has its own collector achievement. */
export const ORE_IDS = ITEM_ORDER.filter((id) => ITEMS[id].kind === "ore" || ITEMS[id].kind === "gem");
