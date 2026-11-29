// The sky above the mine: a gradient that follows the time of day, the sun or the moon with a glow,
// fluffy clouds at two depths, and four layers of mountains and hills with parallax.
import { rng } from "./util";

type RGB = [number, number, number];
const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB;
const css = (c: RGB, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
/** Day colour blended towards night (n = 0 day, 1 night) and towards a warm dusk glow (d). */
const tint = (day: string, night: string, n: number, dusk = "#ff9a5c", d = 0) =>
  mixRGB(mixRGB(hex(day), hex(dusk), d), hex(night), n);

/** Smooth 1-D value noise with a few octaves, for natural mountain ridges. */
function ridge(x: number, seed: number, octaves = 4): number {
  const h = (i: number) => {
    let t = Math.imul(i ^ seed, 0x27d4eb2d);
    t ^= t >>> 15;
    t = Math.imul(t, 0x85ebca6b);
    return ((t ^ (t >>> 13)) >>> 0) / 4294967296;
  };
  let sum = 0, amp = 1, norm = 0, f = 1;
  for (let k = 0; k < octaves; k++) {
    const xi = Math.floor(x * f), xf = x * f - xi, u = xf * xf * (3 - 2 * xf);
    sum += (h(xi + k * 1000) * (1 - u) + h(xi + 1 + k * 1000) * u) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

interface Layer {
  speed: number; // parallax: how much of the camera movement this layer follows
  base: number; // height above the horizon, in tiles
  amp: number; // ridge height, in tiles
  scale: number; // tiles per noise unit (bigger = wider mountains)
  seed: number;
  day: [string, string]; // top and bottom colour by day
  night: [string, string];
  snow?: number; // snow line (0-1 of the ridge height)
  trees?: boolean;
}

const LAYERS: Layer[] = [
  { speed: 0.06, base: 2.6, amp: 4.2, scale: 5, seed: 11, day: ["#7f9fcb", "#b3c8e6"], night: ["#1d2747", "#253158"], snow: 0.62 },
  { speed: 0.15, base: 1.7, amp: 2.8, scale: 3.6, seed: 23, day: ["#5d7f96", "#86a7ae"], night: ["#18223a", "#1d2a44"], snow: 0.8 },
  { speed: 0.3, base: 1.0, amp: 1.0, scale: 3.2, seed: 37, day: ["#5f9e5c", "#7fb873"], night: ["#13203a", "#182640"], trees: true },
  { speed: 0.5, base: 0.35, amp: 0.45, scale: 2.4, seed: 51, day: ["#4c9350", "#69ad5f"], night: ["#101a30", "#142036"] },
];

/** Pre-rendered clouds (a few shapes), redrawn when the tile size changes. */
let clouds: { size: number; imgs: HTMLCanvasElement[] } | null = null;

function makeClouds(ts: number): HTMLCanvasElement[] {
  return Array.from({ length: 6 }, (_, k) => {
    const R = rng(900 + k);
    const w = Math.round(ts * (3 + R() * 2.5)), h = Math.round(ts * 1.6);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d")!;
    // a flat-bottomed heap of puffs: bigger ones in the middle
    const puffs: [number, number, number][] = [];
    const n = 7 + Math.floor(R() * 4);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, mid = 1 - Math.abs(t - 0.5) * 2;
      const r = h * (0.18 + mid * 0.22 + R() * 0.08);
      puffs.push([w * (0.12 + t * 0.76), h * 0.78 - r * (0.55 + R() * 0.25), r]);
    }
    const draw = (dy: number, fill: string | CanvasGradient) => {
      g.fillStyle = fill;
      g.beginPath();
      for (const [x, y, r] of puffs) {
        g.moveTo(x + r, y + dy);
        g.arc(x, y + dy, r, 0, Math.PI * 2);
      }
      g.fill();
      g.fillRect(w * 0.12, h * 0.6 + dy, w * 0.76, h * 0.18); // flat base
    };
    draw(h * 0.06, "rgba(120,140,175,.55)"); // shadow underneath
    const body = g.createLinearGradient(0, 0, 0, h);
    body.addColorStop(0, "#ffffff");
    body.addColorStop(0.55, "#f3f6fb");
    body.addColorStop(1, "#c9d4e6");
    draw(0, body);
    // light catching the tops of the puffs
    g.globalCompositeOperation = "source-atop";
    g.fillStyle = "rgba(255,255,255,.7)";
    for (const [x, y, r] of puffs) {
      g.beginPath();
      g.arc(x - r * 0.25, y - r * 0.3, r * 0.6, 0, Math.PI * 2);
      g.fill();
    }
    return c;
  });
}

export interface SkyState { time: number; dayPhase: number; nightness: number; dayLight: number; low?: boolean }

/** Draws the sky into the area above `horizon` (screen pixels); `camX` drives the parallax. */
export function drawSky(g: CanvasRenderingContext2D, w: number, h: number, ts: number, horizon: number, camX: number, s: SkyState) {
  if (horizon <= 0) return;
  const n = s.nightness;
  // sun height: 0 at the horizon, 1 at noon; dusk glow when it is low
  const p = s.dayPhase, light = s.dayLight;
  const sunT = p < light ? p / light : -1;
  const sunUp = sunT >= 0 ? Math.sin(sunT * Math.PI) : 0;
  const dusk = sunT >= 0 ? Math.max(0, 1 - sunUp * 3.2) * (1 - n) : 0;

  const top = horizon - 8 * ts;
  const sky = g.createLinearGradient(0, top, 0, horizon);
  sky.addColorStop(0, css(tint("#3f8fe0", "#050819", n, "#5a6fb8", dusk * 0.5)));
  sky.addColorStop(0.55, css(tint("#7db8ef", "#0c1430", n, "#f2a27a", dusk * 0.7)));
  sky.addColorStop(1, css(tint("#d4ebff", "#1b2650", n, "#ffc58a", dusk)));
  g.fillStyle = sky;
  g.fillRect(0, 0, w, Math.min(h, horizon + 1));

  // stars at night
  if (n > 0.05) {
    const R = rng(99);
    for (let i = 0; i < (s.low ? 60 : 140); i++) {
      const x = ((R() * w * 1.4 - camX * 0.02) % (w + 20) + w + 20) % (w + 20) - 10, y = R() * (horizon - ts * 2);
      const size = R() < 0.1 ? 2 : 1, tw = s.low ? 0.8 : 0.55 + 0.45 * Math.sin(s.time * (1 + R() * 2) + R() * 6);
      g.fillStyle = `rgba(255,255,255,${n * tw})`;
      g.fillRect(x, y, size, size);
    }
  }

  // the sun by day, the moon by night, moving along an arc
  const arc = (t: number): [number, number] => [w * (0.08 + 0.84 * t) - camX * 0.02, horizon - ts * (1.2 + Math.sin(t * Math.PI) * 5.2)];
  if (sunT >= 0) {
    const [sx, sy] = arc(sunT);
    const glow = g.createRadialGradient(sx, sy, 0, sx, sy, ts * 3.2);
    glow.addColorStop(0, `rgba(255,236,170,${0.55 * (1 - n)})`);
    glow.addColorStop(0.35, `rgba(255,214,140,${0.2 * (1 - n)})`);
    glow.addColorStop(1, "rgba(255,214,140,0)");
    g.fillStyle = glow;
    g.fillRect(sx - ts * 3.2, sy - ts * 3.2, ts * 6.4, ts * 6.4);
    const disk = g.createRadialGradient(sx - ts * 0.15, sy - ts * 0.15, 0, sx, sy, ts * 0.72);
    disk.addColorStop(0, "#fffdf2");
    disk.addColorStop(0.7, dusk > 0.3 ? "#ffd28a" : "#fff1b8");
    disk.addColorStop(1, dusk > 0.3 ? "#ffab5e" : "#ffe08a");
    g.fillStyle = disk;
    g.beginPath();
    g.arc(sx, sy, ts * 0.72, 0, Math.PI * 2);
    g.fill();
  } else {
    const [mx, my] = arc((p - light) / (1 - light));
    const glow = g.createRadialGradient(mx, my, 0, mx, my, ts * 2.2);
    glow.addColorStop(0, "rgba(200,215,255,.28)");
    glow.addColorStop(1, "rgba(200,215,255,0)");
    g.fillStyle = glow;
    g.fillRect(mx - ts * 2.2, my - ts * 2.2, ts * 4.4, ts * 4.4);
    const disk = g.createRadialGradient(mx - ts * 0.15, my - ts * 0.15, 0, mx, my, ts * 0.6);
    disk.addColorStop(0, "#fbfcff");
    disk.addColorStop(1, "#c9d2e6");
    g.fillStyle = disk;
    g.beginPath();
    g.arc(mx, my, ts * 0.6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(140,150,180,.35)"; // craters
    for (const [dx, dy, r] of [[-0.2, -0.1, 0.13], [0.18, 0.12, 0.09], [0.05, -0.28, 0.07], [-0.12, 0.25, 0.06]]) {
      g.beginPath();
      g.arc(mx + dx * ts, my + dy * ts, r * ts, 0, Math.PI * 2);
      g.fill();
    }
  }

  // far clouds behind the mountains
  if (!clouds || clouds.size !== ts) clouds = { size: ts, imgs: makeClouds(ts) };
  const drawClouds = (count: number, speed: number, drift: number, scale: number, y0: number, alpha: number) => {
    g.globalAlpha = alpha * (1 - n * 0.7);
    for (let i = 0; i < count; i++) {
      const img = clouds!.imgs[(i * 3 + Math.round(scale * 10)) % clouds!.imgs.length];
      const cw = img.width * scale, span = w + cw * 2 + ts * 8;
      const x = ((i * span) / count + s.time * drift - camX * speed) % span;
      g.drawImage(img, (x + span) % span - cw, horizon - ts * (y0 + (i % 3) * 0.9), cw, img.height * scale);
    }
    g.globalAlpha = 1;
  };
  if (!s.low) drawClouds(4, 0.04, 3, 0.6, 6.4, 0.75);

  // mountains and hills, far to near: each layer a little sharper and with its own light
  // low graphics: only the far mountains and the hills with trees
  for (const L of s.low ? [LAYERS[0], LAYERS[2]] : LAYERS) {
    const step = s.low ? 10 : 4, pts: number[] = [];
    for (let x = -step; x <= w + step; x += step) {
      const wx = (x + camX * L.speed) / (ts * L.scale);
      // mountains get sharp peaks (ridged noise); hills stay round
      const v = ridge(wx, L.seed);
      const shape = L.snow !== undefined ? Math.pow(1 - Math.abs(v * 2 - 1), 1.6) * 0.75 + v * 0.25 : v;
      pts.push(horizon - ts * (L.base + shape * L.amp));
    }
    const peak = horizon - ts * (L.base + L.amp);
    const path = () => {
      g.beginPath();
      g.moveTo(-step, horizon + 1);
      pts.forEach((y, i) => g.lineTo(i * step - step, y));
      g.lineTo(w + step, horizon + 1);
      g.closePath();
    };
    const fill = g.createLinearGradient(0, peak, 0, horizon);
    fill.addColorStop(0, css(tint(L.day[0], L.night[0], n, "#c98a7a", dusk * 0.6)));
    fill.addColorStop(1, css(tint(L.day[1], L.night[1], n, "#b98872", dusk * 0.4)));
    g.fillStyle = fill;
    path();
    g.fill();
    if (L.snow !== undefined && !s.low) {
      // snow caps above the snow line, a bit shaded on one side
      g.save();
      path();
      g.clip();
      const line = horizon - ts * (L.base + L.amp * L.snow);
      const snow = g.createLinearGradient(0, peak, 0, line + ts * 0.4);
      snow.addColorStop(0, `rgba(250,252,255,${1 - n * 0.6})`);
      snow.addColorStop(0.75, `rgba(240,246,255,${0.85 - n * 0.55})`);
      snow.addColorStop(1, "rgba(240,246,255,0)");
      g.fillStyle = snow;
      g.fillRect(0, peak - ts, w, line - peak + ts * 1.4);
      g.restore();
    }
    if (L.trees) {
      // a row of pines along the ridge
      // every tree has a fixed spot in the landscape (slot k), so it only scrolls along with its hill
      g.fillStyle = css(tint("#3b7a45", "#0d1628", n));
      const gap = ts * (s.low ? 0.6 : 0.32), off = camX * L.speed;
      const hash = (k: number, salt: number) => ((Math.imul(k ^ salt, 0x2c1b3c6d) >>> 0) % 1000) / 1000;
      for (let k = Math.floor(off / gap) - 1; k * gap - off < w + gap; k++) {
        // trees grow in groups: whether a slot has one depends on a slow wave, plus a little chance
        if (ridge(k * 0.11, 77, 2) + hash(k, 5) * 0.25 < 0.62) continue;
        const x = k * gap - off + (hash(k, 9) - 0.5) * gap * 0.6;
        const v = ridge((x + off) / (ts * L.scale), L.seed);
        const y = horizon - ts * (L.base + v * L.amp) + ts * 0.08;
        const th = ts * (0.35 + hash(k, 13) * 0.3);
        g.beginPath();
        g.moveTo(x, y - th);
        g.lineTo(x + th * 0.3, y);
        g.lineTo(x - th * 0.3, y);
        g.fill();
      }
    }
    // haze: the further away, the more the air softens it
    if (L.speed < 0.3 && !s.low) {
      const haze = g.createLinearGradient(0, horizon - ts * L.base, 0, horizon);
      haze.addColorStop(0, css(tint("#dceaf8", "#141c38", n), 0));
      haze.addColorStop(1, css(tint("#dceaf8", "#141c38", n, "#ffc9a0", dusk), 0.3));
      g.fillStyle = haze;
      path();
      g.fill();
    }
    if (L.seed === 23) drawClouds(3, 0.22, 6, 0.95, 4.6, 0.95); // near clouds in front of the far mountains
  }
}
