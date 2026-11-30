// Miners lost in the mine: rescue them with the tow cable and they come to live in town, where they help you out.

/** A rescued miner living in town. `look` picks their clothes, skin, helmet and beard; `from` is where they were found (rows). */
export interface Resident { name: string; look: number; from: number }

/** A miner trapped in a little cave, waiting for you. `carriedBy` is the tank pulling them up on its tow cable. */
export interface LostMiner { c: number; r: number; name: string; look: number; carriedBy: number | null }

/**
 * What a resident offers today: a discount at a shop (`pct` off) or a tip where a crate is buried (`c`, `r`).
 * It lasts for the day it was given.
 */
export interface Offer { by: string; kind: "fuel" | "garage" | "market" | "tip"; pct: number; c: number; r: number; day: number }

export const MINER_NAMES = [
  "Old Jan", "Marie", "Piet", "Sanne", "Dirk", "Fien", "Kees", "Bram", "Lotte", "Gerrit",
  "Anouk", "Henk", "Truus", "Wim", "Joke", "Sjaak", "Ilse", "Toon", "Greet", "Bas",
];

/** Clothes and looks: overalls, shirt, skin, helmet colours, chosen from a resident's `look` number. */
export const OVERALLS = ["#3b5b8f", "#6b4a2e", "#3f6b4a", "#8a3b34", "#4a4f5c", "#2f6f73"];
export const SHIRTS = ["#d9d2c2", "#c9a227", "#9cc3e6", "#e8b4a0", "#b7c99a"];
export const SKINS = ["#f1c9a5", "#d9a47a", "#a86f4c", "#6e4630"];
export const HELMETS = ["#ffd21f", "#ff8a1e", "#f4f4f4", "#e0483a"];

export const lookOf = (look: number) => ({
  overalls: OVERALLS[look % OVERALLS.length],
  shirt: SHIRTS[Math.floor(look / 6) % SHIRTS.length],
  skin: SKINS[Math.floor(look / 30) % SKINS.length],
  helmet: HELMETS[Math.floor(look / 120) % HELMETS.length],
  beard: Math.floor(look / 480) % 3 === 0,
});

/** What the shops are called in the morning message. */
export const SHOP_NAMES = { fuel: "the Fuel Station", garage: "Garage repairs", market: "Market items" } as const;
