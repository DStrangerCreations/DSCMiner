// Pixel-art textures (16×16), painted once with a seeded random and cached.
import { ITEMS, type ItemId } from "./items";
import { BASALT, BEDROCK, CONCRETE, DIRT, GRANITE, ORE0, ORES, STONE, oreTile } from "./world";
import { rng, shade } from "./util";

const N = 16;
const cache = new Map<string, HTMLCanvasElement>();

function make(w = N, h = N): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function cached(key: string, paint: () => HTMLCanvasElement): HTMLCanvasElement {
  let c = cache.get(key);
  if (!c) cache.set(key, (c = paint()));
  return c;
}

// first colour is the base, the rest are speckles (the last one doubles as pebble colour)
const PALETTES: Record<number, string[]> = {
  [DIRT]: ["#6b4a2f", "#7b5636", "#5b3e27", "#86613f", "#4f3522", "#93704d"],
  [STONE]: ["#666a73", "#747883", "#5a5d66", "#80848e", "#4f525a", "#8d919b"],
  [GRANITE]: ["#75605d", "#8a716d", "#5f4d4b", "#a08580", "#4a3b3a", "#b3a09a"],
  [BASALT]: ["#30333c", "#3a3e48", "#272a31", "#454a55", "#1f2127", "#545a66"],
  [BEDROCK]: ["#16171c", "#202128", "#0e0f12", "#2a2b33"],
  [CONCRETE]: ["#8b8e95", "#979aa1", "#80838a", "#a2a5ab"],
};

function paintMaterial(g: CanvasRenderingContext2D, mat: number, seed: number) {
  const R = rng(seed);
  const pal = PALETTES[mat];
  g.fillStyle = pal[0];
  g.fillRect(0, 0, N, N);
  for (let i = 0; i < 60; i++) {
    g.fillStyle = pal[1 + Math.floor(R() * (pal.length - 1))];
    g.fillRect(Math.floor(R() * N), Math.floor(R() * N), 1, 1);
  }
  for (let i = 0; i < 3; i++) {
    const x = Math.floor(R() * (N - 2)), y = Math.floor(R() * (N - 1));
    g.fillStyle = pal[pal.length - 1];
    g.fillRect(x, y, 2, 1);
    g.fillStyle = "rgba(0,0,0,.25)";
    g.fillRect(x, y + 1, 2, 1);
  }
  if (mat === CONCRETE) {
    g.fillStyle = "rgba(0,0,0,.2)";
    g.fillRect(0, N - 1, N, 1);
    g.fillRect(N - 1, 0, 1, N);
  }
  if (mat === BEDROCK) {
    g.fillStyle = "rgba(255,255,255,.05)";
    for (let k = 0; k < N; k += 5) for (let i = 0; i < N; i++) g.fillRect((i + k) % N, i, 1, 1);
  }
}

export function materialTex(mat: number, v: number): HTMLCanvasElement {
  return cached(`m${mat}.${v}`, () => {
    const [c, g] = make();
    paintMaterial(g, mat, mat * 977 + v * 131);
    return c;
  });
}

/** Back wall of a dug-out tunnel: the rock of that depth, much darker. */
export function wallTex(mat: number, v: number): HTMLCanvasElement {
  return cached(`w${mat}.${v}`, () => {
    const [c, g] = make();
    paintMaterial(g, mat, mat * 977 + v * 131 + 7);
    g.fillStyle = "rgba(8,6,12,.66)";
    g.fillRect(0, 0, N, N);
    return c;
  });
}

export function oreTex(tile: number, mat: number, v: number): HTMLCanvasElement {
  return cached(`o${tile}.${mat}.${v}`, () => {
    const [c, g] = make();
    g.drawImage(materialTex(mat, v), 0, 0);
    const def = ITEMS[ORES[tile - ORE0]];
    const R = rng(tile * 7919 + mat * 31 + v * 3);
    const light = def.kind === "ore" && def.color === "#26262c" ? "#5c5c66" : shade(def.color, 0.45);
    const dark = shade(def.color, -0.5);
    const px = (x: number, y: number, col: string) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); };
    if (def.kind === "gem") {
      // one or two faceted crystals with a sparkle
      const count = R() < 0.5 ? 2 : 1;
      for (let k = 0; k < count; k++) {
        const r = count === 2 ? 2 : 3;
        const cx = r + 1 + Math.floor(R() * (N - 2 * r - 2)), cy = r + 1 + Math.floor(R() * (N - 2 * r - 2));
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const d = Math.abs(dx) + Math.abs(dy);
            if (d <= r) px(cx + dx, cy + dy, d === r ? dark : dx < 0 || dy < 0 ? light : def.color);
          }
        }
        px(cx - 1, cy - 1, "#ffffff");
      }
    } else {
      // a few nuggets with a highlight and a shadow
      const count = 4 + Math.floor(R() * 3);
      for (let k = 0; k < count; k++) {
        const w = 2 + Math.floor(R() * 2), h = 2;
        const x = 1 + Math.floor(R() * (N - w - 1)), y = 1 + Math.floor(R() * (N - h - 2));
        g.fillStyle = def.color;
        g.fillRect(x, y, w, h);
        px(x, y, light);
        g.fillStyle = dark;
        g.fillRect(x, y + h, w, 1);
      }
    }
    return c;
  });
}

// crack paths from the middle outwards; later stages draw more of each path
const CRACKS: [number, number][][] = (() => {
  const R = rng(4242);
  const paths: [number, number][][] = [];
  for (let b = 0; b < 6; b++) {
    let x = 7.5, y = 7.5;
    const ang = (b / 6) * Math.PI * 2 + R() * 0.5;
    const p: [number, number][] = [];
    for (let s = 0; s < 9; s++) {
      x += Math.cos(ang) + (R() - 0.5) * 0.9;
      y += Math.sin(ang) + (R() - 0.5) * 0.9;
      p.push([Math.round(x), Math.round(y)]);
    }
    paths.push(p);
  }
  return paths;
})();

/** Crack overlay, stage 1 (a hairline) to 4 (about to break). */
export function crackTex(stage: number): HTMLCanvasElement {
  return cached(`c${stage}`, () => {
    const [c, g] = make();
    CRACKS.forEach((p, i) => {
      if (stage < 2 && i > 2) return;
      const n = Math.ceil((p.length * stage) / 4);
      for (const [x, y] of p.slice(0, n)) {
        g.fillStyle = "rgba(10,8,8,.85)";
        g.fillRect(x, y, 1, 1);
        g.fillStyle = "rgba(255,255,255,.14)";
        g.fillRect(x + 1, y + 1, 1, 1);
      }
    });
    return c;
  });
}

/** A strip of grass drawn on top of the surface dirt (16×5). */
export function grassTex(v: number): HTMLCanvasElement {
  return cached(`g${v}`, () => {
    const [c, g] = make(N, 5);
    const R = rng(300 + v);
    g.fillStyle = "#4caf50";
    g.fillRect(0, 2, N, 2);
    g.fillStyle = "#357a38";
    g.fillRect(0, 4, N, 1);
    for (let x = 0; x < N; x++) {
      const h = Math.floor(R() * 3);
      g.fillStyle = R() < 0.5 ? "#6cc35a" : "#5bb24f";
      g.fillRect(x, 2 - h, 1, h);
    }
    return c;
  });
}

const ROCK_TILE: Partial<Record<ItemId, number>> = { dirt: DIRT, stone: STONE, granite: GRANITE, basalt: BASALT };
const icons = new Map<ItemId, string>();

/** Data URL of a 16×16 icon for the inventory and the market. */
export function itemIcon(id: ItemId): string {
  let url = icons.get(id);
  if (!url) {
    const rock = ROCK_TILE[id];
    url = (rock !== undefined ? materialTex(rock, 0) : oreTex(oreTile(id), STONE, 1)).toDataURL();
    icons.set(id, url);
  }
  return url;
}
