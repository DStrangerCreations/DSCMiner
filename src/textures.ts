// Pixel-art textures (16×16), painted once with a seeded random and cached.
// Rock gets soft shading, cobbles and crystals; ores are outlined nuggets in the rock;
// gems are cut stones (brilliant, step cut, cushion, crystal cluster).
import { ITEMS, type ItemId } from "./items";
import { BASALT, BEDROCK, CLAY, CONCRETE, DIRT, GRANITE, MAGMA, ORE0, ORES, STONE } from "./world";
import { rng } from "./util";

const N = 16;
type RGB = [number, number, number];
const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
/** Lighter (f > 0) or darker (f < 0) version of a colour. */
const tone = (c: RGB, f: number): RGB =>
  (f >= 0 ? c.map((v) => v + (255 - v) * Math.min(1, f)) : c.map((v) => v * Math.max(0, 1 + f))) as RGB;

/** A 16×16 pixel buffer; empty pixels stay transparent. */
class Pix {
  px: (RGB | null)[] = new Array(N * N).fill(null);
  set(x: number, y: number, c: RGB) {
    if (x >= 0 && x < N && y >= 0 && y < N) this.px[y * N + x] = c;
  }
  get(x: number, y: number) {
    return x >= 0 && x < N && y >= 0 && y < N ? this.px[y * N + x] : null;
  }
  clone() {
    const p = new Pix();
    p.px = [...this.px];
    return p;
  }
  canvas(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = c.height = N;
    const g = c.getContext("2d")!;
    const img = g.createImageData(N, N);
    this.px.forEach((col, i) => {
      if (!col) return;
      img.data.set([col[0], col[1], col[2], 255], i * 4);
    });
    g.putImageData(img, 0, 0);
    return c;
  }
}

/**
 * Fills a shape: `inside` says which pixels belong to it, `shade` colours them, and every
 * pixel on the edge gets the outline colour, so each shape reads clearly against the rock.
 */
function shape(p: Pix, inside: (x: number, y: number) => boolean, shade: (x: number, y: number) => RGB, outline: RGB | null) {
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      if (!inside(x, y)) continue;
      const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
      p.set(x, y, edge && outline ? outline : shade(x, y));
    }
  }
}

/** Smooth value noise (-1..1), so rock has soft light and dark patches instead of static. */
function smooth(R: () => number, cells = 4): number[] {
  const G = cells + 1;
  const grid = Array.from({ length: G * G }, () => R() * 2 - 1);
  const out: number[] = [];
  const ease = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const gx = (x / N) * cells, gy = (y / N) * cells;
      const x0 = Math.floor(gx), y0 = Math.floor(gy), fx = ease(gx - x0), fy = ease(gy - y0);
      const a = grid[y0 * G + x0], b = grid[y0 * G + x0 + 1], c = grid[(y0 + 1) * G + x0], d = grid[(y0 + 1) * G + x0 + 1];
      out.push(a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy);
    }
  }
  return out;
}

const MAT_BASE: Record<number, string> = {
  [DIRT]: "#6b4a2f", [CLAY]: "#8c4f36", [STONE]: "#6a6e77", [GRANITE]: "#7b625e", [BASALT]: "#30333c",
  [BEDROCK]: "#17181d", [CONCRETE]: "#8b8e95", [MAGMA]: "#3b1a14",
};

/** Rounded stones with a lit top edge and a shadowed bottom edge (wraps around the tile edges). */
function cobbles(p: Pix, R: () => number, base: RGB, count: number, lift: number) {
  for (let k = 0; k < count; k++) {
    const cx = R() * N, cy = R() * N, rx = 1.8 + R() * 1.8, ry = 1.4 + R() * 1.2;
    const fill = tone(base, lift * (0.6 + R() * 0.6));
    const inE = (x: number, y: number) => {
      let dx = x - cx, dy = y - cy;
      if (dx > N / 2) dx -= N;
      if (dx < -N / 2) dx += N;
      if (dy > N / 2) dy -= N;
      if (dy < -N / 2) dy += N;
      return (dx / rx) ** 2 + (dy / ry) ** 2 <= 1;
    };
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        if (!inE(x, y)) continue;
        const top = !inE(x, (y + N - 1) % N), bottom = !inE(x, (y + 1) % N);
        p.set(x, y, top ? tone(fill, 0.18) : bottom ? tone(base, -0.32) : fill);
      }
    }
  }
}

function speck(p: Pix, R: () => number, col: string, n: number, w = 1) {
  const c = hex(col);
  for (let i = 0; i < n; i++) {
    const x = Math.floor(R() * N), y = Math.floor(R() * N);
    for (let k = 0; k < w; k++) p.set((x + k) % N, y, c);
  }
}

function paintMaterial(mat: number, seed: number): Pix {
  const R = rng(seed);
  const p = new Pix();
  const base = hex(MAT_BASE[mat]);
  const n = smooth(R);
  const amp = mat === CONCRETE ? 0.04 : 0.11;
  for (let i = 0; i < N * N; i++) p.px[i] = tone(base, n[i] * amp + (R() - 0.5) * 0.06);
  if (mat === DIRT) {
    // dark clumps, a few pebbles with a highlight, and lighter grains
    cobbles(p, R, tone(base, -0.12), 4, 0);
    for (let i = 0; i < 3; i++) {
      const x = Math.floor(R() * (N - 2)), y = Math.floor(R() * (N - 2));
      p.set(x, y, hex("#a08b76"));
      p.set(x + 1, y, hex("#8a7664"));
      p.set(x, y + 1, hex("#7a6757"));
      p.set(x + 1, y + 1, hex("#3e2a1a"));
    }
    speck(p, R, "#86613f", 10);
  } else if (mat === CLAY) {
    // smooth clay in wavy bands, with a few pale lumps
    for (let k = 0; k < 3; k++) {
      const y0 = 2 + k * 5 + Math.floor(R() * 2);
      for (let x = 0; x < N; x++) {
        const y = (y0 + Math.round(Math.sin((x + k * 3) / 2.6) * 0.8) + N) % N;
        p.set(x, y, tone(base, k % 2 ? 0.12 : -0.14));
      }
    }
    speck(p, R, "#b9774f", 6, 2);
    speck(p, R, "#5f3220", 6);
  } else if (mat === STONE) {
    cobbles(p, R, base, 6, 0.08);
    speck(p, R, "#555861", 6);
  } else if (mat === GRANITE) {
    cobbles(p, R, base, 3, 0.05);
    speck(p, R, "#b58c85", 9, 2); // pink feldspar
    speck(p, R, "#e2d8d3", 7); // quartz
    speck(p, R, "#2a2222", 8); // biotite
  } else if (mat === BASALT) {
    // vertical cooling joints
    for (let k = 0; k < 2; k++) {
      let x = Math.floor(R() * N);
      for (let y = 0; y < N; y++) {
        if (R() < 0.15) x = (x + (R() < 0.5 ? 1 : N - 1)) % N;
        p.set(x, y, tone(base, -0.35));
        p.set((x + 1) % N, y, tone(base, 0.12));
      }
    }
    speck(p, R, "#464b57", 10);
  } else if (mat === MAGMA) {
    // dark cooled crust with glowing cracks running through it
    cobbles(p, R, base, 4, 0.06);
    for (let k = 0; k < 2; k++) {
      let x = Math.floor(R() * N), y = Math.floor(R() * N);
      for (let s = 0; s < 12; s++) {
        p.set(x, y, s % 4 === 0 ? hex("#ffb347") : hex("#e0521c"));
        const d = Math.floor(R() * 3);
        x = (x + (d === 0 ? 1 : d === 1 ? N - 1 : 0)) % N;
        y = (y + (d === 2 ? 1 : 0)) % N;
      }
    }
    speck(p, R, "#ff7a2a", 4);
  } else if (mat === BEDROCK) {
    for (let k = 0; k < N; k += 5) for (let i = 0; i < N; i++) p.set((i + k) % N, i, tone(base, 0.12));
  } else if (mat === CONCRETE) {
    for (let i = 0; i < N; i++) {
      p.set(i, N - 1, tone(base, -0.2));
      p.set(N - 1, i, tone(base, -0.2));
      p.set(i, 0, tone(base, 0.12));
    }
  }
  return p;
}

const pixCache = new Map<string, Pix>();
function materialPix(mat: number, v: number): Pix {
  const key = `${mat}.${v}`;
  let p = pixCache.get(key);
  if (!p) pixCache.set(key, (p = paintMaterial(mat, mat * 977 + v * 131)));
  return p;
}

const cache = new Map<string, HTMLCanvasElement>();
function cached(key: string, paint: () => HTMLCanvasElement): HTMLCanvasElement {
  let c = cache.get(key);
  if (!c) cache.set(key, (c = paint()));
  return c;
}

export function materialTex(mat: number, v: number): HTMLCanvasElement {
  return cached(`m${mat}.${v}`, () => materialPix(mat, v).canvas());
}

/** Back wall of a dug-out tunnel: the rock of that depth, much darker. */
export function wallTex(mat: number, v: number): HTMLCanvasElement {
  return cached(`w${mat}.${v}`, () => {
    const p = materialPix(mat, v).clone();
    p.px = p.px.map((c) => (c ? tone(c, -0.66) : c));
    return p.canvas();
  });
}

// ---------------------------------------------------------------- ores

const NUGGETS: [number, number][][] = [
  [[0, 0], [1, 0], [0, 1], [1, 1]],
  [[0, 0], [1, 0], [2, 0], [1, 1], [2, 1]],
  [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]],
  [[0, 0], [1, 0], [1, 1]],
  [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]],
];

/** One ore nugget: lit top-left pixel, ore colour, dark outline on the lower right. */
function nugget(p: Pix, x: number, y: number, form: [number, number][], col: RGB, light: RGB) {
  const has = (px: number, py: number) => form.some(([a, b]) => a === px - x && b === py - y);
  const dark = tone(col, -0.55);
  for (const [a, b] of form) {
    const px = x + a, py = y + b;
    p.set(px, py, !has(px, py - 1) && !has(px - 1, py) ? light : col);
    if (!has(px + 1, py)) p.set(px + 1, py, dark);
    if (!has(px, py + 1)) p.set(px, py + 1, dark);
  }
}

function oreColors(id: ItemId): [RGB, RGB] {
  const col = hex(ITEMS[id].color);
  return [col, id === "coal" ? hex("#6b6b78") : tone(col, 0.5)];
}

function oreNuggets(p: Pix, id: ItemId, R: () => number, count: number, area = [1, 12]) {
  const [col, light] = oreColors(id);
  for (let k = 0; k < count; k++) {
    const x = area[0] + Math.floor(R() * (area[1] - area[0])), y = area[0] + Math.floor(R() * (area[1] - area[0]));
    nugget(p, x, y, NUGGETS[Math.floor(R() * NUGGETS.length)], col, light);
  }
}

// ---------------------------------------------------------------- gems

/** Brilliant cut (diamond, ruby): a flat crown on top and a pointed pavilion below. */
function brilliant(p: Pix, cx: number, cy: number, s: number, base: RGB, white = false) {
  const a = Math.ceil(s / 2);
  const hw = (y: number) => (y <= cy ? s - (cy - y) : s - (y - cy));
  const inside = (x: number, y: number) => y >= cy - a && y <= cy + s && Math.abs(x - cx) <= hw(y);
  shape(p, inside, (x, y) => {
    if (y === cy - a + 1) return tone(base, white ? 0.75 : 0.5); // table
    if (y === cy) return tone(base, -0.15); // girdle
    if (y < cy) return x < cx ? tone(base, 0.35) : x > cx + 1 ? tone(base, -0.2) : base;
    return x < cx ? tone(base, 0.2) : x > cx ? tone(base, -0.35) : base;
  }, tone(base, -0.6));
  p.set(cx - hw(cy - a) + 1, cy - a + 1, [255, 255, 255]);
  if (s >= 5) p.set(cx - 2, cy + 2, [255, 255, 255]);
}

/** Step cut (emerald): an octagon with rings of facets around a flat table. */
function stepCut(p: Pix, cx: number, cy: number, hw: number, hh: number, base: RGB) {
  const ring = (x: number, y: number) => Math.min(hw - Math.abs(x - cx), hh - Math.abs(y - cy));
  const inside = (x: number, y: number) => {
    const dx = hw - Math.abs(x - cx), dy = hh - Math.abs(y - cy);
    return dx >= 0 && dy >= 0 && dx + dy >= 1;
  };
  shape(p, inside, (x, y) => {
    const k = ring(x, y);
    if (k <= 1) return y < cy || x < cx ? tone(base, 0.3) : tone(base, -0.3);
    if (k === 2) return tone(base, -0.12);
    return tone(base, 0.15 + (cy - y) * 0.04);
  }, tone(base, -0.6));
  p.set(cx - hw + 2, cy - hh + 2, [255, 255, 255]);
}

/** Cushion cut (sapphire): a rounded oval, lit from the top left, with a star of facets. */
function cushion(p: Pix, cx: number, cy: number, rx: number, ry: number, base: RGB) {
  const inside = (x: number, y: number) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  shape(p, inside, (x, y) => {
    const nx = (x - cx) / rx, ny = (y - cy) / ry;
    const facet = Math.abs(Math.abs(x - cx) - Math.abs(y - cy)) < 0.6 ? 0.12 : 0;
    return tone(base, -(nx + ny) * 0.32 + facet);
  }, tone(base, -0.6));
  p.set(Math.round(cx - rx / 2), Math.round(cy - ry / 2), [255, 255, 255]);
  p.set(Math.round(cx - rx / 2) + 1, Math.round(cy - ry / 2), tone(base, 0.6));
}

/** A cluster of pointed crystals (amethyst), each with a lit and a shaded side. */
function crystals(p: Pix, list: [number, number, number][], base: RGB) {
  for (const [cx, top, bottom] of list) {
    const inside = (x: number, y: number) =>
      y >= top && y <= bottom && (y === top ? x === cx : Math.abs(x - cx) <= 1);
    shape(p, inside, (x) => (x < cx ? tone(base, 0.4) : x > cx ? tone(base, -0.3) : base), tone(base, -0.6));
    p.set(cx, top + 1, tone(base, 0.65));
  }
}

function drawGem(p: Pix, id: ItemId, cx: number, cy: number, big: boolean) {
  const base = hex(ITEMS[id].color);
  if (id === "diamond") brilliant(p, cx, cy, big ? 6 : 3, base, true);
  else if (id === "ruby") brilliant(p, cx, cy, big ? 6 : 3, base);
  else if (id === "emerald") stepCut(p, cx, cy, big ? 6 : 3, big ? 4 : 2, base);
  else if (id === "sapphire") cushion(p, cx, cy, big ? 6 : 3, big ? 5 : 2.6, base);
  else if (id === "sunstone") {
    // a glowing cushion with a bright core
    cushion(p, cx, cy, big ? 6 : 3.4, big ? 6 : 3.4, base);
    p.set(cx, cy, [255, 246, 200]);
    p.set(cx + 1, cy, tone(base, 0.6));
  }
  else {
    const list: [number, number, number][] = big
      ? [[5, 5, 13], [8, 2, 13], [11, 6, 13]]
      : [[cx - 2, cy - 1, cy + 3], [cx + 1, cy - 3, cy + 3]];
    crystals(p, list, base);
  }
}

/**
 * A meteorite: a dark, charred lump with glowing violet cracks and a few bright specks.
 * (cx, cy) is the middle, r the size; `R` makes every lump a little different.
 */
function meteor(p: Pix, cx: number, cy: number, r: number, R: () => number) {
  const body = hex("#2a2340"), glow = hex("#b49bff"), wob = Array.from({ length: 10 }, () => 0.8 + R() * 0.3);
  const inside = (x: number, y: number) => {
    const dx = (x - cx) / r, dy = (y - cy) / (r * 0.85), a = Math.atan2(dy, dx);
    const k = wob[Math.floor(((a + Math.PI) / (Math.PI * 2)) * 10) % 10];
    return dx * dx + dy * dy <= k * k;
  };
  shape(p, inside, (x, y) => tone(body, ((cx - x) + (cy - y)) * 0.03 + (R() - 0.5) * 0.08), hex("#120e1e"));
  // glowing cracks: short random walks from the middle
  for (let k = 0; k < 3; k++) {
    let x = Math.round(cx), y = Math.round(cy);
    for (let s = 0; s < r + 1; s++) {
      if (inside(x, y) && inside(x + 1, y) && inside(x, y + 1)) p.set(x, y, s % 3 === 0 ? tone(glow, 0.4) : glow);
      const d = Math.floor(R() * 4);
      x += d === 0 ? 1 : d === 1 ? -1 : 0;
      y += d === 2 ? 1 : d === 3 ? -1 : 0;
    }
  }
  p.set(Math.round(cx - r / 2), Math.round(cy - r / 2), [255, 255, 255]);
}

export function oreTex(tile: number, mat: number, v: number): HTMLCanvasElement {
  return cached(`o${tile}.${mat}.${v}`, () => {
    const p = materialPix(mat, v).clone();
    const id = ORES[tile - ORE0];
    const R = rng(tile * 7919 + mat * 31 + v * 3);
    if (id === "meteorite") meteor(p, 7.5 + (R() - 0.5) * 2, 7.5 + (R() - 0.5) * 2, 5.2, R);
    else if (ITEMS[id].kind === "gem") {
      // one cut gem sitting in the rock, with a couple of glints around it
      const cx = 5 + Math.floor(R() * 6), cy = 5 + Math.floor(R() * 6);
      drawGem(p, id, cx, cy, false);
      for (let i = 0; i < 2; i++) p.set(Math.floor(R() * N), Math.floor(R() * N), tone(hex(ITEMS[id].color), 0.7));
    } else oreNuggets(p, id, R, 4 + Math.floor(R() * 2));
    return p.canvas();
  });
}

// ---------------------------------------------------------------- cracks & grass

// crack paths from the middle outwards; later stages draw more of each path
const CRACKS: [number, number][][] = (() => {
  const R = rng(4242);
  const paths: [number, number][][] = [];
  for (let b = 0; b < 6; b++) {
    let x = 7.5, y = 7.5;
    const ang = (b / 6) * Math.PI * 2 + R() * 0.5;
    const path: [number, number][] = [];
    for (let s = 0; s < 9; s++) {
      x += Math.cos(ang) + (R() - 0.5) * 0.9;
      y += Math.sin(ang) + (R() - 0.5) * 0.9;
      path.push([Math.round(x), Math.round(y)]);
    }
    paths.push(path);
  }
  return paths;
})();

/** Crack overlay, stage 1 (a hairline) to 4 (about to break). */
export function crackTex(stage: number): HTMLCanvasElement {
  return cached(`c${stage}`, () => {
    const c = document.createElement("canvas");
    c.width = c.height = N;
    const g = c.getContext("2d")!;
    CRACKS.forEach((path, i) => {
      if (stage < 2 && i > 2) return;
      const n = Math.ceil((path.length * stage) / 4);
      for (const [x, y] of path.slice(0, n)) {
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
    const c = document.createElement("canvas");
    c.width = N;
    c.height = 5;
    const g = c.getContext("2d")!;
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

// ---------------------------------------------------------------- item icons

const ROCK_MAT: Partial<Record<ItemId, number>> = { dirt: DIRT, clay: CLAY, stone: STONE, granite: GRANITE, basalt: BASALT, magma: MAGMA };

/** A loose chunk of rock (transparent around it), lit from the top left. */
function lump(p: Pix, mat: number, seed: number) {
  const R = rng(seed);
  const src = materialPix(mat, 0);
  const wob = Array.from({ length: 12 }, () => 0.85 + R() * 0.25);
  const inside = (x: number, y: number) => {
    const dx = (x - 7.5) / 6.6, dy = (y - 8.5) / 5.4;
    const a = Math.atan2(dy, dx);
    const r = wob[Math.floor(((a + Math.PI) / (Math.PI * 2)) * 12) % 12];
    return dx * dx + dy * dy <= r * r;
  };
  shape(p, inside, (x, y) => tone(src.get(x, y) ?? hex(MAT_BASE[mat]), ((7.5 - x) + (8.5 - y)) * 0.025),
    tone(hex(MAT_BASE[mat]), -0.6));
}

/** Tools from the market: a jerrycan, a repair kit, a teleport orb, dynamite, a lift beacon and a support beam. */
function toolIcon(p: Pix, id: ItemId) {
  if (id === "dynamite") {
    // three red sticks tied together, with a fuse
    const red = hex("#d63a2a");
    shape(p, (x, y) => x >= 3 && x <= 12 && y >= 5 && y <= 14 && !((x === 6 || x === 9) && y > 5 && y < 14),
      (x, y) => tone(red, (x % 3 === 0 ? 0.2 : 0) - (y - 5) * 0.02), tone(red, -0.6));
    shape(p, (x, y) => x >= 3 && x <= 12 && y >= 9 && y <= 10, () => hex("#3a2a1a"), null); // string
    for (const [x, y] of [[8, 4], [8, 3], [9, 2], [10, 2]] as const) p.set(x, y, hex("#d8c8a0"));
    p.set(11, 1, hex("#ffd21f"));
    p.set(12, 1, hex("#ff8a1e"));
  } else if (id === "beacon") {
    // a post with an orange lamp on top
    const lamp = hex("#ffb02e");
    shape(p, (x, y) => x >= 7 && x <= 8 && y >= 6 && y <= 13, () => hex("#5a5d66"), null);
    shape(p, (x, y) => x >= 4 && x <= 11 && y >= 13 && y <= 14, () => hex("#3a3d46"), hex("#1f2128"));
    shape(p, (x, y) => (x - 7.5) ** 2 + (y - 4) ** 2 <= 10, (x, y) => tone(lamp, (7 - x + 4 - y) * 0.06), tone(lamp, -0.5));
    p.set(6, 3, [255, 255, 230]);
  } else if (id === "support") {
    // a wooden beam with a metal band
    const wood = hex("#a06a36");
    shape(p, (x, y) => x + y >= 9 && x + y <= 13 && x >= 1 && x <= 14 && y >= 1 && y <= 14,
      (x, y) => tone(wood, ((x * 7 + y * 3) % 5 === 0 ? -0.2 : 0.05)), tone(wood, -0.55));
    shape(p, (x, y) => x + y >= 9 && x + y <= 13 && Math.abs(x - y) <= 1, () => hex("#8a8f99"), null);
  } else if (id === "jerrycan") {
    const red = hex("#c0392b");
    shape(p, (x, y) => x >= 3 && x <= 12 && y >= 4 && y <= 14 && !(x === 3 && y === 4),
      (x, y) => (x < 6 ? tone(red, 0.25) : x > 10 ? tone(red, -0.25) : (x - y + 20) % 5 === 0 ? tone(red, -0.18) : red), tone(red, -0.6));
    shape(p, (x, y) => y >= 1 && y <= 3 && x >= 6 && x <= 11 && !(y === 2 && x >= 7 && x <= 10), () => hex("#7a2018"), null); // handle
    shape(p, (x, y) => x >= 2 && x <= 4 && y >= 1 && y <= 4, () => hex("#c9ccd3"), hex("#5a5d66")); // spout
  } else if (id === "repairkit") {
    const green = hex("#3f9d4a");
    shape(p, (x, y) => x >= 1 && x <= 14 && y >= 5 && y <= 14, (x, y) => tone(green, (7 - x + 9 - y) * 0.025), tone(green, -0.6));
    shape(p, (x, y) => y >= 2 && y <= 4 && x >= 5 && x <= 10 && !(y >= 3 && x >= 6 && x <= 9), () => hex("#2d2f36"), null); // handle
    shape(p, (x, y) => (x >= 7 && x <= 8 && y >= 7 && y <= 12) || (y >= 9 && y <= 10 && x >= 5 && x <= 10), () => hex("#ffffff"), null);
  } else {
    const violet = hex("#7c5cff");
    shape(p, (x, y) => (x - 7.5) ** 2 + (y - 7.5) ** 2 <= 42, (x, y) => {
      const a = Math.atan2(y - 7.5, x - 7.5), d = Math.hypot(x - 7.5, y - 7.5);
      // a swirl of light and dark bands
      return Math.sin(a * 2 + d * 0.9) > 0.3 ? tone(violet, 0.35) : tone(violet, -0.15 - d * 0.03);
    }, tone(violet, -0.55));
    for (const [x, y] of [[7, 7], [8, 7], [7, 8], [8, 8]] as const) p.set(x, y, [255, 255, 255]);
    p.set(5, 4, tone(violet, 0.7));
  }
}

/** Fossils and relics: a shell, a trilobite, a pickaxe, a bone, a lamp, a skull, a coin and an idol. */
function relicIcon(p: Pix, id: ItemId) {
  const c = hex(ITEMS[id].color), dark = tone(c, -0.55);
  const lit = (x: number, y: number) => tone(c, (8 - x + 8 - y) * 0.03);
  if (id === "ammonite") {
    shape(p, (x, y) => (x - 7.5) ** 2 + (y - 8) ** 2 <= 40, lit, dark);
    // the spiral
    for (let a = 0; a < Math.PI * 5; a += 0.15) {
      const r = 0.9 + a * 0.36;
      p.set(Math.round(7.5 + Math.cos(a) * r), Math.round(8 + Math.sin(a) * r), dark);
    }
  } else if (id === "trilobite") {
    shape(p, (x, y) => ((x - 7.5) / 5) ** 2 + ((y - 8) / 6.5) ** 2 <= 1, (x, y) => (y % 2 === 0 ? tone(c, -0.2) : lit(x, y)), dark);
    for (let y = 4; y < 14; y++) { p.set(5, y, dark); p.set(10, y, dark); }
  } else if (id === "oldpick") {
    shape(p, (x, y) => Math.abs(x + y - 16) <= 1 && x >= 4 && x <= 13, () => hex("#8a5a2e"), null); // handle
    shape(p, (x, y) => y >= 2 && y <= 4 && x >= 1 && x <= 12 && Math.abs(x - 6.5) + (y - 2) * 2 <= 7, (x) => tone(c, (6 - x) * 0.04), dark);
  } else if (id === "fossilbone") {
    shape(p, (x, y) => (Math.abs(x - y) <= 1 && x >= 3 && x <= 12) || (x - 3) ** 2 + (y - 2) ** 2 <= 3 || (x - 2) ** 2 + (y - 4) ** 2 <= 3
      || (x - 13) ** 2 + (y - 11) ** 2 <= 3 || (x - 11) ** 2 + (y - 13) ** 2 <= 3, lit, dark);
  } else if (id === "minerlamp") {
    shape(p, (x, y) => x >= 4 && x <= 11 && y >= 4 && y <= 13, (x, y) => (x >= 6 && x <= 9 && y >= 6 && y <= 11 ? hex("#fff1a8") : lit(x, y)), dark);
    shape(p, (x, y) => y >= 1 && y <= 3 && x >= 6 && x <= 9 && !(y === 2 && x >= 7 && x <= 8), () => dark, null);
  } else if (id === "fossilskull") {
    shape(p, (x, y) => ((x - 7.5) / 6.5) ** 2 + ((y - 6.5) / 5) ** 2 <= 1 || (x >= 4 && x <= 11 && y >= 9 && y <= 13), lit, dark);
    for (const [x, y] of [[5, 6], [6, 6], [9, 6], [10, 6], [5, 7], [10, 7]] as const) p.set(x, y, hex("#2a2018"));
    for (let x = 5; x <= 10; x += 1) if (x % 2) p.set(x, 12, hex("#2a2018"));
  } else if (id === "goldcoin") {
    shape(p, (x, y) => (x - 7.5) ** 2 + (y - 7.5) ** 2 <= 42, lit, dark);
    shape(p, (x, y) => (x - 7.5) ** 2 + (y - 7.5) ** 2 <= 14 && (x - 7.5) ** 2 + (y - 7.5) ** 2 >= 6, () => tone(c, -0.3), null);
  } else {
    // a little golden figure with a red gem
    shape(p, (x, y) => (x - 7.5) ** 2 + (y - 3.5) ** 2 <= 6 || (x >= 5 && x <= 10 && y >= 6 && y <= 12) || (y >= 12 && y <= 14 && x >= 3 && x <= 12), lit, dark);
    p.set(7, 8, hex("#ff2d55"));
    p.set(8, 8, hex("#ff2d55"));
  }
}

const icons = new Map<ItemId, string>();

/** Data URL of a 16×16 icon: rock and ore as a loose chunk, gems as a cut stone without rock. */
export function itemIcon(id: ItemId): string {
  let url = icons.get(id);
  if (!url) {
    const p = new Pix();
    const kind = ITEMS[id].kind;
    if (kind === "gem") drawGem(p, id, 8, id === "amethyst" ? 8 : 6, true);
    else if (kind === "tool") toolIcon(p, id);
    else if (kind === "relic") relicIcon(p, id);
    else if (kind === "bar") {
      // an ingot: a trapezium with a lit top
      const c = hex(ITEMS[id].color);
      shape(p, (x, y) => y >= 5 && y <= 12 && x >= 2 + Math.max(0, 7 - y) * 0.6 && x <= 13 - Math.max(0, 7 - y) * 0.6,
        (x, y) => (y <= 6 ? tone(c, 0.45) : x < 5 ? tone(c, 0.15) : x > 11 ? tone(c, -0.3) : c), tone(c, -0.6));
      p.set(4, 5, [255, 255, 255]);
    }
    else if (kind === "rock") lump(p, ROCK_MAT[id]!, 11);
    else if (id === "meteorite") meteor(p, 7.5, 8, 6.2, rng(4711));
    else {
      lump(p, STONE, 23);
      oreNuggets(p, id, rng(id.length * 97), 4, [4, 10]);
    }
    url = p.canvas().toDataURL();
    icons.set(id, url);
  }
  return url;
}

// ---------------------------------------------------------------- hazards and beams

/** A support beam players put down: a wooden frame with a cross brace. */
export function supportTex(): HTMLCanvasElement {
  return cached("support", () => {
    const p = new Pix();
    const wood = hex("#8a5a2e"), dark = hex("#4a2d14");
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const frame = x <= 1 || x >= 14 || y <= 1 || y >= 14;
        const brace = Math.abs(x - y) <= 1 || Math.abs(x + y - 15) <= 1;
        // planks behind the frame, darker in the gaps
        const back = y % 5 === 0 ? tone(wood, -0.55) : tone(wood, -0.25 + ((x * 13 + y * 7) % 9) * 0.015);
        p.set(x, y, frame ? (x + y) % 7 === 0 ? dark : tone(wood, 0.15) : brace ? tone(wood, 0.25) : back);
      }
    }
    for (const [x, y] of [[1, 1], [14, 1], [1, 14], [14, 14], [7, 7], [8, 8]] as const) p.set(x, y, hex("#b8bcc4"));
    return p.canvas();
  });
}

/** Molten rock; four frames that the renderer cycles through so it slowly churns. */
export function lavaTex(frame: number): HTMLCanvasElement {
  return cached(`lava${frame}`, () => {
    const p = new Pix();
    const R = rng(77);
    const blobs = Array.from({ length: 6 }, () => [R() * 16, R() * 16, 2 + R() * 3] as const);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        let heat = 0;
        for (const [bx, by, br] of blobs) {
          const ox = (bx + frame * 2.2) % 16, d = Math.hypot(((x - ox + 24) % 16) - 8, y - by);
          heat = Math.max(heat, 1 - d / (br * 1.6));
        }
        const v = 0.3 + 0.7 * heat + Math.sin((x + frame * 3) * 0.9 + y * 0.5) * 0.08;
        const c: RGB = v > 0.85 ? [255, 236, 140] : v > 0.6 ? [255, 160, 40] : v > 0.4 ? [232, 84, 20] : [150, 34, 14];
        p.set(x, y, c);
      }
    }
    return p.canvas();
  });
}

/** A fossil stone: the rock of that depth with a pale ammonite pressed into it, easy to spot. */
export function fossilTex(mat: number, v: number): HTMLCanvasElement {
  return cached(`fossil${mat}.${v}`, () => {
    const p = materialPix(mat, v).clone();
    const bone = hex("#e6d6b0"), dark = hex("#7a6a4c");
    const cx = 7.5 + (v % 2 ? 0.6 : -0.6), cy = 7.5 + (v > 1 ? 0.5 : -0.5);
    shape(p, (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= 30, (x, y) => tone(bone, ((cx - x) + (cy - y)) * 0.025), dark);
    // the spiral and the ribs of the shell
    for (let a = 0; a < Math.PI * 4.6; a += 0.12) {
      const r = 0.7 + a * 0.33;
      p.set(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), dark);
    }
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, x = Math.round(cx + Math.cos(a) * 4.4), y = Math.round(cy + Math.sin(a) * 4.4);
      p.set(x, y, tone(bone, -0.25));
    }
    p.set(Math.round(cx - 3), Math.round(cy - 3), [255, 252, 240]);
    return p.canvas();
  });
}

/** A gas pocket: the rock of that depth with faint greenish veins (easy to miss). */
export function gasTex(mat: number, v: number): HTMLCanvasElement {
  return cached(`gas${mat}.${v}`, () => {
    const p = materialPix(mat, v).clone();
    const R = rng(1300 + v);
    for (let i = 0; i < 7; i++) {
      const x = Math.floor(R() * 14) + 1, y = Math.floor(R() * 14) + 1, c = p.get(x, y);
      if (c) p.set(x, y, [Math.min(255, c[0] * 0.8 + 20), Math.min(255, c[1] * 0.8 + 60), Math.min(255, c[2] * 0.8 + 10)]);
    }
    return p.canvas();
  });
}
