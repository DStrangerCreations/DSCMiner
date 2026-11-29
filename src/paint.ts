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

export interface PaintDef { id: string; name: string; color: string; price: number }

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
];

export const paintById = (id: string) => PAINTS.find((p) => p.id === id);

/** The colour each part is painted in; a part without paint shows the colour of its upgrade tier. */
export type Paintjob = Partial<Record<PaintPart, string>>;
