// The paint shop: every part of the tank can get its own colour. Colours are unlocked with money.

export type PaintPart = "hull" | "turret" | "drill" | "tracks" | "drums" | "hopper";

export const PAINT_PARTS: { key: PaintPart; name: string }[] = [
  { key: "hull", name: "Hull & armor" },
  { key: "turret", name: "Turret" },
  { key: "drill", name: "Drill" },
  { key: "tracks", name: "Tracks" },
  { key: "drums", name: "Fuel drums" },
  { key: "hopper", name: "Cargo hopper" },
];

/** `boss`: can't be bought; beating the Magma Worm unlocks it. */
export interface PaintDef { id: string; name: string; color: string; price: number; boss?: boolean }

export const PAINTS: PaintDef[] = [
  { id: "olive", name: "Army Olive", color: "#5f6b46", price: 0 },
  { id: "desert", name: "Desert Sand", color: "#c2a46b", price: 400 },
  { id: "navy", name: "Navy Grey", color: "#4a5568", price: 400 },
  { id: "rust", name: "Rust Red", color: "#8a4b2a", price: 600 },
  { id: "forest", name: "Forest Green", color: "#2f5d3a", price: 600 },
  { id: "snow", name: "Winter White", color: "#d9dde3", price: 900 },
  { id: "crimson", name: "Crimson", color: "#b3283a", price: 1500 },
  { id: "midnight", name: "Midnight", color: "#262a40", price: 1500 },
  { id: "dscblue", name: "DSC Blue", color: "#0090f8", price: 2500 },
  { id: "dscyellow", name: "DSC Yellow", color: "#ffd21f", price: 2500 },
  { id: "chrome", name: "Chrome", color: "#c9ced6", price: 4000 },
  { id: "gold", name: "Gold Leaf", color: "#e0b23a", price: 8000 },
  { id: "magma", name: "Magma", color: "#ff5a1f", price: 0, boss: true },
];
/** Colours everyone starts with. */
export const FREE_PAINTS = PAINTS.filter((p) => p.price === 0 && !p.boss).map((p) => p.id);

/** Stickers for the side of the hull (one per tank), bought once at the paint shop. */
export const STICKERS: { id: string; name: string; price: number }[] = [
  { id: "star", name: "Star", price: 500 },
  { id: "bolt", name: "Lightning", price: 800 },
  { id: "heart", name: "Heart", price: 800 },
  { id: "flame", name: "Flames", price: 1200 },
  { id: "skull", name: "Skull", price: 1500 },
  { id: "dsc", name: "DSC", price: 2500 },
];
export const stickerById = (id: string) => STICKERS.find((s) => s.id === id);

/** Horns (H, or Y on a controller): the classic one is free, the others are bought once. */
export const HORNS: { id: string; name: string; price: number }[] = [
  { id: "classic", name: "Classic", price: 0 },
  { id: "truck", name: "Big Truck", price: 800 },
  { id: "clown", name: "Clown", price: 800 },
  { id: "tune", name: "Little Tune", price: 1500 },
];
export const hornById = (id: string) => HORNS.find((h) => h.id === id);

/** Hats for the mole (paint shop, once you have a mole). */
export const MOLE_HATS: { id: string; name: string; price: number; reward?: boolean }[] = [
  { id: "hardhat", name: "Hard Hat", price: 400 },
  { id: "cap", name: "Miner Cap", price: 600 },
  { id: "tophat", name: "Top Hat", price: 1200 },
  { id: "party", name: "Party Hat", price: 1200 },
  // not for sale: Clean Sweep unlocks it
  { id: "crown", name: "Crown", price: 0, reward: true },
];
export const moleHatById = (id: string) => MOLE_HATS.find((h) => h.id === id);

export const paintById = (id: string) => PAINTS.find((p) => p.id === id);

/** The colour each part is painted in; a part without paint shows the colour of its upgrade tier. */
export type Paintjob = Partial<Record<PaintPart, string>>;
