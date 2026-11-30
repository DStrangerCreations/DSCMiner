// The drill tank, in a 1940s style, drawn with canvas shapes: tracks, a riveted hull with a drill on
// the front, and a turret. On the surface it is seen from the side, underground from above.
// Every upgrade changes its own part (shape and colour per material tier):
//   drill → drill + turret    armor → hull, skirts and plates    tank → fuel drums    cargo → hopper on the back
//   cooling → the radiator on the hull side and the engine grille on the back deck
//   engine → exhaust stacks behind the turret (side) and the exhaust pipes on the back deck (top)
// A paint job from the paint shop overrides the colour of a part, but not its shape.
import { TIER_COLORS, tierOf } from "./config";
import type { Paintjob, PaintPart } from "./paint";
import { shade } from "./util";

export interface TankLook {
  drill: number; // upgrade levels (0-18)
  armor: number;
  tank: number;
  cargo: number;
  cooling?: number;
  engine?: number;
  angle: number; // 0 = facing right, π/2 = down, π = left, -π/2 = up
  /** Seen from above (underground) instead of from the side. Left out: decided by the angle. */
  top?: boolean;
  paint?: Paintjob;
  spin: number; // drill rotation phase
  track: number; // distance driven, moves the track treads
  fill: number; // cargo fill 0-1
  fillColors: string[];
  fuel: number; // 0-1, shown on the drum gauge
  /** A sticker on the hull (paint shop), or none. */
  sticker?: string | null;
}

const OUTLINE = "rgba(0,0,0,.45)";
const STOCK: Record<PaintPart, string> = {
  hull: "#5f6b46", turret: "#6a7356", drill: "#8d929c", tracks: "#1b1d23", drums: "#7a8268", hopper: "#7a5634",
};
let paint: Paintjob = {};
/** The real tier of each upgrade. Shapes stop growing at Cobalt (tier 6); Obsidian and Prismarine only change the colour. */
let real = { drill: 0, armor: 0, tank: 0, cargo: 0, cooling: 0, engine: 0 };
const SHAPE_MAX = 6;
const UPGRADE_OF: Record<PaintPart, keyof typeof real> = { hull: "armor", turret: "drill", drill: "drill", tracks: "armor", drums: "tank", hopper: "cargo" };
/** The colour of an upgrade tier, from the real (not the shape) tier of that upgrade. */
const tierColor = (u: keyof typeof real) => TIER_COLORS[real[u]];

/** Colour of a part: its paint, or else the colour of its upgrade tier. */
const colorOf = (part: PaintPart, tier: number) => paint[part] ?? (tier === 0 ? STOCK[part] : tierColor(UPGRADE_OF[part]));

/** Draws the tank centred on (cx, cy); `u` is one tile in pixels. The body fits in one tile. */
export function drawTank(g: CanvasRenderingContext2D, cx: number, cy: number, u: number, L: TankLook) {
  paint = L.paint ?? {};
  real = { drill: tierOf(L.drill), armor: tierOf(L.armor), tank: tierOf(L.tank), cargo: tierOf(L.cargo), cooling: tierOf(L.cooling ?? 0), engine: tierOf(L.engine ?? 0) };
  const shape = (t: number) => Math.min(SHAPE_MAX, t);
  const T = { drill: shape(real.drill), armor: shape(real.armor), tank: shape(real.tank), cargo: shape(real.cargo) };
  // the body is drawn a bit smaller than a tile, the drill a bit bigger, so the drill stands out
  const S = 0.86;
  const fromAbove = L.top ?? Math.abs(Math.sin(L.angle)) > 0.7;
  g.save();
  // seen from the side, lower the smaller body so the tracks rest on the floor of the tile
  g.translate(cx, cy + (fromAbove ? 0 : (0.5 - 0.42 * S) * u));
  g.rotate(L.angle);
  // seen from the side facing left: mirror vertically after rotating, so the turret stays on top
  if (!fromAbove && Math.cos(L.angle) < -0.01) g.scale(1, -1);
  g.scale(u, u);
  g.lineJoin = "round";
  g.lineCap = "round";

  g.save();
  g.scale(S, S);
  if (fromAbove) {
    topView(g, T, L);
    if (L.sticker) sticker(g, L.sticker, -0.17, 0.0, 0.075);
  }
  else {
    exhaust(g, Math.min(SHAPE_MAX, real.engine));
    drums(g, T.tank, L.fuel);
    tracks(g, L.track, T.armor);
    hull(g, T.armor);
    if (L.sticker) sticker(g, L.sticker, -0.01, 0.075, 0.068);
    radiator(g, Math.min(SHAPE_MAX, real.cooling));
    hopper(g, T.cargo, L.fill, L.fillColors);
    turret(g, T.drill);
  }
  g.restore();
  drill(g, T.drill, L.spin, (fromAbove ? 0.37 : 0.36) * S, fromAbove ? 0 : 0.055 * S, 1.3);
  g.restore();
}

/** A little decal: a star, a lightning bolt, a heart, flames, a skull or the DSC logo, centred on (x, y) with radius r. */
function sticker(g: CanvasRenderingContext2D, id: string, x: number, y: number, r: number) {
  g.save();
  g.translate(x, y);
  g.lineWidth = r * 0.22;
  g.strokeStyle = "rgba(0,0,0,.55)";
  const path = (pts: [number, number][]) => {
    g.beginPath();
    pts.forEach(([px, py], i) => (i ? g.lineTo(px * r, py * r) : g.moveTo(px * r, py * r)));
    g.closePath();
  };
  if (id === "star") {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
      g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g.closePath();
    g.fillStyle = "#ffd21f";
  } else if (id === "bolt") {
    path([[0.25, -1], [-0.55, 0.15], [-0.05, 0.15], [-0.3, 1], [0.6, -0.25], [0.08, -0.25]]);
    g.fillStyle = "#ffe14d";
  } else if (id === "heart") {
    g.beginPath();
    g.moveTo(0, r * 0.85);
    g.bezierCurveTo(-r * 1.3, -r * 0.1, -r * 0.55, -r * 1.05, 0, -r * 0.4);
    g.bezierCurveTo(r * 0.55, -r * 1.05, r * 1.3, -r * 0.1, 0, r * 0.85);
    g.fillStyle = "#ff3d5a";
  } else if (id === "flame") {
    g.beginPath();
    g.moveTo(0, -r);
    g.quadraticCurveTo(r * 0.9, -r * 0.1, r * 0.55, r * 0.7);
    g.quadraticCurveTo(0, r * 1.1, -r * 0.55, r * 0.7);
    g.quadraticCurveTo(-r * 0.9, -r * 0.1, 0, -r);
    g.fillStyle = "#ff7a1a";
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(0, -r * 0.3);
    g.quadraticCurveTo(r * 0.45, r * 0.3, 0, r * 0.75);
    g.quadraticCurveTo(-r * 0.45, r * 0.3, 0, -r * 0.3);
    g.fillStyle = "#ffe14d";
  } else if (id === "skull") {
    g.beginPath();
    g.arc(0, -r * 0.15, r * 0.75, 0, Math.PI * 2);
    g.rect(-r * 0.4, r * 0.35, r * 0.8, r * 0.5);
    g.fillStyle = "#f2efe6";
    g.fill();
    g.stroke();
    g.fillStyle = "#1b1d23";
    g.beginPath();
    g.arc(-r * 0.3, -r * 0.2, r * 0.2, 0, Math.PI * 2);
    g.arc(r * 0.3, -r * 0.2, r * 0.2, 0, Math.PI * 2);
    g.fill();
    g.restore();
    return;
  } else {
    // the DSC logo: a blue tile with a yellow cursor
    g.beginPath();
    g.roundRect(-r, -r * 0.75, r * 2, r * 1.5, r * 0.25);
    g.fillStyle = "#0090f8";
    g.fill();
    g.stroke();
    g.fillStyle = "#fff";
    g.fillRect(-r * 0.7, -r * 0.4, r * 0.18, r * 0.8);
    g.fillRect(-r * 0.7, -r * 0.4, r * 0.4, r * 0.15);
    g.fillRect(-r * 0.7, r * 0.25, r * 0.4, r * 0.15);
    g.fillStyle = "#ffd21f";
    g.fillRect(r * 0.05, r * 0.25, r * 0.6, r * 0.15);
    g.restore();
    return;
  }
  g.fill();
  g.stroke();
  g.restore();
}

const rivet = (g: CanvasRenderingContext2D, x: number, y: number, r: number, col: string) => {
  g.fillStyle = col;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
};

function drums(g: CanvasRenderingContext2D, tier: number, fuel: number) {
  const col = colorOf("drums", tier);
  const h = 0.2 + tier * 0.025, w = 0.1 + tier * 0.008, x = -0.5 - tier * 0.004, yb = 0.12;
  const drum = (dx: number, dy: number, c: string, hh: number) => {
    const gr = g.createLinearGradient(x + dx, 0, x + dx + w, 0);
    gr.addColorStop(0, shade(c, 0.3));
    gr.addColorStop(1, shade(c, -0.35));
    g.fillStyle = gr;
    g.beginPath();
    g.roundRect(x + dx, yb - hh + dy, w, hh, 0.035);
    g.fill();
    g.strokeStyle = OUTLINE;
    g.lineWidth = 0.016;
    g.stroke();
    // rolled rims, like a real oil drum
    g.fillStyle = shade(c, -0.4);
    g.fillRect(x + dx, yb - hh + dy + hh * 0.33, w, 0.012);
    g.fillRect(x + dx, yb - hh + dy + hh * 0.66, w, 0.012);
  };
  if (tier >= 4) drum(0.05, -0.02, shade(col, -0.25), h * 0.8); // reserve drum
  drum(0, 0, col, h);
  if (tier >= 2) {
    // leather straps holding it to the hull
    g.fillStyle = "#3a2a1c";
    g.fillRect(x - 0.005, yb - h * 0.2, w + 0.01, 0.022);
    g.fillRect(x - 0.005, yb - h * 0.8, w + 0.01, 0.022);
  }
  g.fillStyle = "#2a2c33";
  g.fillRect(x + w * 0.25, yb - h - 0.025, w * 0.5, 0.03);
  // fuel gauge window
  const gx = x + w * 0.6, gy = yb - h + 0.04, gh = h - 0.08;
  g.fillStyle = "#15171c";
  g.fillRect(gx, gy, 0.022, gh);
  g.fillStyle = fuel < 0.2 ? "#ff4d4d" : "#ffb02e";
  g.fillRect(gx, gy + gh * (1 - fuel), 0.022, gh * fuel);
}

/** The drill, mounted at (x0, y0) and pointing forward (+x). */
function drill(g: CanvasRenderingContext2D, tier: number, spin: number, x0: number, y0: number, k = 1) {
  const col = colorOf("drill", tier);
  const len = (0.24 + tier * 0.03) * k, rr = (0.085 + tier * 0.009) * k;
  g.save();
  g.translate(x0, y0);
  // bolted mounting flange
  g.fillStyle = shade(col, -0.45);
  g.fillRect(-0.02, -rr - 0.02, 0.07, 2 * rr + 0.04);
  rivet(g, 0.015, -rr - 0.002, 0.009, shade(col, 0.3));
  rivet(g, 0.015, rr + 0.002, 0.009, shade(col, 0.3));
  if (tier >= 6) {
    g.fillStyle = shade(col, 0.5);
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(0.02, s * (rr + 0.03));
      g.lineTo(0.11, s * (rr + 0.01));
      g.lineTo(0.02, s * (rr - 0.01));
      g.fill();
    }
  }
  const gr = g.createLinearGradient(0, -rr, 0, rr);
  gr.addColorStop(0, shade(col, 0.45));
  gr.addColorStop(0.5, col);
  gr.addColorStop(1, shade(col, -0.4));
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(0.05, -rr);
  g.lineTo(0.05 + len, 0);
  g.lineTo(0.05, rr);
  g.closePath();
  g.fill();
  g.strokeStyle = OUTLINE;
  g.lineWidth = 0.014;
  g.stroke();
  // spiral grooves that slide along while the drill spins
  g.strokeStyle = shade(col, -0.55);
  g.lineWidth = 0.016;
  const n = 4 + Math.floor(tier / 2);
  for (let i = 0; i < n; i++) {
    const f = (i + (spin % 1)) / n;
    const x = 0.05 + f * len * 0.92, h = rr * (1 - f);
    g.beginPath();
    g.moveTo(x - 0.025, -h);
    g.lineTo(x + 0.025, h * 0.9);
    g.stroke();
  }
  if (tier >= 5) {
    g.fillStyle = "#e8fbff";
    g.beginPath();
    g.moveTo(0.05 + len * 0.8, -rr * 0.2);
    g.lineTo(0.05 + len + 0.015, 0);
    g.lineTo(0.05 + len * 0.8, rr * 0.2);
    g.fill();
  }
  g.restore();
}

function tracks(g: CanvasRenderingContext2D, dist: number, tier: number) {
  const x0 = -0.44, x1 = 0.42, y0 = 0.15, y1 = 0.42, r = (y1 - y0) / 2;
  const tc = colorOf("tracks", 0);
  g.fillStyle = tc;
  g.beginPath();
  g.roundRect(x0, y0, x1 - x0, y1 - y0, r);
  g.fill();
  // track links move along the top and bottom while driving
  g.fillStyle = shade(tc, 0.15);
  const step = 0.06, off = ((dist * 0.5) % step + step) % step;
  for (let x = x0 + r * 0.5 + off; x < x1 - r * 0.5; x += step) {
    g.fillRect(x, y0, 0.04, 0.026);
    g.fillRect(x1 + x0 - x - 0.04, y1 - 0.026, 0.04, 0.026);
  }
  // road wheels with a rim and a hub cap, plus a small idler at the back
  const hub = tier === 0 ? "#8a8f99" : shade(tierColor("armor"), 0.2);
  for (const x of [-0.29, -0.1, 0.09, 0.27]) {
    g.fillStyle = "#2a2d35";
    g.beginPath();
    g.arc(x, 0.285, 0.078, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#454a55";
    g.beginPath();
    g.arc(x, 0.285, 0.058, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = hub;
    g.beginPath();
    g.arc(x, 0.285, 0.024, 0, Math.PI * 2);
    g.fill();
    for (let k = 0; k < 4; k++) {
      const a = dist * 3 + (k * Math.PI) / 2;
      rivet(g, x + Math.cos(a) * 0.04, 0.285 + Math.sin(a) * 0.04, 0.007, "#20232a");
    }
  }
  g.fillStyle = "#2a2d35";
  g.beginPath();
  g.arc(-0.4, 0.24, 0.04, 0, Math.PI * 2);
  g.fill();
}

function hull(g: CanvasRenderingContext2D, tier: number) {
  const col = colorOf("hull", tier);
  const body = shade(col, -0.12);
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(-0.44, 0.17);
  g.lineTo(0.43, 0.17);
  g.lineTo(0.33, -0.05);
  g.lineTo(-0.42, -0.05);
  g.closePath();
  g.fill();
  g.strokeStyle = OUTLINE;
  g.lineWidth = 0.018;
  g.stroke();
  g.fillStyle = shade(col, 0.3);
  g.fillRect(-0.42, -0.05, 0.75, 0.022);
  // welded plate seams and a row of rivets
  g.fillStyle = shade(col, -0.35);
  g.fillRect(-0.15, -0.03, 0.012, 0.2);
  g.fillRect(0.12, -0.03, 0.012, 0.2);
  const n = 6 + tier;
  for (let i = 0; i < n; i++) rivet(g, -0.39 + (i * 0.7) / (n - 1), 0.0, 0.011, shade(col, 0.5));
  // a tool box and a tow hook on the back
  g.fillStyle = shade(col, -0.3);
  g.fillRect(-0.4, 0.03, 0.12, 0.07);
  g.fillStyle = shade(col, 0.2);
  g.fillRect(-0.4, 0.03, 0.12, 0.012);
  g.fillStyle = "#2a2d35";
  g.fillRect(-0.47, 0.1, 0.04, 0.03);
  if (tier === 0) {
    g.fillStyle = "rgba(150,70,25,.5)";
    g.fillRect(-0.24, 0.06, 0.05, 0.04);
    g.fillRect(0.18, 0.08, 0.06, 0.03);
    return;
  }
  if (tier >= 2) {
    // bolted side skirt over the top of the tracks
    g.fillStyle = shade(col, -0.25);
    g.beginPath();
    g.roundRect(-0.43, 0.13, 0.83, 0.1, 0.02);
    g.fill();
    g.strokeStyle = OUTLINE;
    g.lineWidth = 0.014;
    g.stroke();
    for (let i = 0; i < 7; i++) rivet(g, -0.4 + i * 0.13, 0.215, 0.008, shade(col, 0.35));
  }
  if (tier >= 3) {
    // thick plate on the sloped front
    g.fillStyle = shade(col, 0.15);
    g.beginPath();
    g.moveTo(0.43, 0.17);
    g.lineTo(0.33, -0.05);
    g.lineTo(0.27, -0.05);
    g.lineTo(0.36, 0.17);
    g.closePath();
    g.fill();
  }
  if (tier >= 4) {
    // spare track links bolted on as extra armour
    for (let i = 0; i < 6; i++) {
      g.fillStyle = "#2a2d35";
      g.fillRect(-0.4 + i * 0.13, 0.145, 0.1, 0.06);
      g.fillStyle = "#454a55";
      g.fillRect(-0.39 + i * 0.13, 0.155, 0.08, 0.015);
    }
  }
  if (tier >= 5) {
    // spaced armour bars along the hull
    g.strokeStyle = shade(col, 0.35);
    g.lineWidth = 0.02;
    g.beginPath();
    g.moveTo(-0.26, 0.085);
    g.lineTo(0.36, 0.085);
    g.stroke();
  }
  if (tier >= 6) {
    g.strokeStyle = "#8fd0ff";
    g.lineWidth = 0.014;
    g.beginPath();
    g.moveTo(-0.42, 0.228);
    g.lineTo(0.39, 0.228);
    g.stroke();
  }
}

/** Exhaust stacks sticking up at the back: one more (and taller) as the engine gets better, with a hot tip. */
function exhaust(g: CanvasRenderingContext2D, tier: number) {
  const col = tier === 0 ? "#4a4d56" : tierColor("engine");
  const n = 1 + Math.floor(tier / 3);
  for (let i = 0; i < n; i++) {
    const x = -0.36 + i * 0.065, h = 0.12 + tier * 0.012 - i * 0.02, top = -0.05 - h;
    g.fillStyle = shade(col, -0.25);
    g.fillRect(x, top, 0.045, h + 0.02);
    g.fillStyle = shade(col, 0.2);
    g.fillRect(x, top, 0.015, h + 0.02);
    // the scorched tip
    g.fillStyle = tier >= 5 ? "#ff8a1e" : "#1b1d23";
    g.fillRect(x - 0.006, top - 0.012, 0.057, 0.018);
  }
}

/** The radiator on the side of the hull: more fins and a frame as the cooling gets better. */
function radiator(g: CanvasRenderingContext2D, tier: number) {
  const col = tier === 0 ? "#3a3d46" : tierColor("cooling");
  const x = -0.265, y = 0.025, w = 0.1 + tier * 0.006, h = 0.085;
  g.fillStyle = "#1b1d23";
  g.fillRect(x, y, w, h);
  const fins = 3 + tier;
  for (let i = 0; i < fins; i++) {
    g.fillStyle = shade(col, i % 2 ? -0.2 : 0.15);
    g.fillRect(x + 0.008 + (i * (w - 0.016)) / fins, y + 0.008, (w - 0.016) / fins * 0.6, h - 0.016);
  }
  if (tier >= 3) {
    g.strokeStyle = shade(col, 0.35);
    g.lineWidth = 0.01;
    g.strokeRect(x, y, w, h);
  }
}

function hopper(g: CanvasRenderingContext2D, tier: number, fill: number, colors: string[]) {
  const h = 0.09 + tier * 0.02, x0 = -0.41, x1 = -0.1 + tier * 0.008, yb = -0.05, top = yb - h;
  const col = paint.hopper ?? (tier === 0 ? STOCK.hopper : shade(tierColor("cargo"), -0.2));
  if (fill > 0) {
    // ore pile peeking over the rim
    const peak = 0.02 + fill * 0.09;
    g.fillStyle = "#4b3a2c";
    g.beginPath();
    g.moveTo(x0 + 0.02, top);
    g.quadraticCurveTo((x0 + x1) / 2, top - peak * 2, x1 - 0.02, top);
    g.fill();
    colors.slice(0, 6).forEach((c, i) => {
      const f = (i + 0.5) / 6;
      g.fillStyle = c;
      g.fillRect(x0 + 0.02 + f * (x1 - x0 - 0.04) - 0.025, top - peak * 2 * f * (1 - f) * 2 - 0.02, 0.05, 0.04);
    });
  }
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(x0 + 0.02, yb);
  g.lineTo(x1 - 0.02, yb);
  g.lineTo(x1, top);
  g.lineTo(x0, top);
  g.closePath();
  g.fill();
  g.strokeStyle = OUTLINE;
  g.lineWidth = 0.014;
  g.stroke();
  g.fillStyle = shade(col, -0.35);
  const ribs = 1 + Math.floor(tier / 2);
  for (let i = 1; i <= ribs; i++) g.fillRect(x0 + (i * (x1 - x0)) / (ribs + 1) - 0.008, top, 0.016, h);
  g.fillStyle = shade(col, 0.25);
  g.fillRect(x0 - 0.01, top - 0.02, x1 - x0 + 0.02, 0.03);
  rivet(g, x0 + 0.02, top + 0.02, 0.008, shade(col, 0.4));
  rivet(g, x1 - 0.02, top + 0.02, 0.008, shade(col, 0.4));
}

function turret(g: CanvasRenderingContext2D, tier: number) {
  const col = colorOf("turret", tier);
  const gr = g.createLinearGradient(0, -0.3, 0, -0.04);
  gr.addColorStop(0, shade(col, 0.3));
  gr.addColorStop(1, shade(col, -0.3));
  g.fillStyle = gr;
  g.beginPath();
  g.roundRect(-0.08, -0.29, 0.31, 0.25, [0.13, 0.07, 0.02, 0.02]);
  g.fill();
  g.strokeStyle = OUTLINE;
  g.lineWidth = 0.016;
  g.stroke();
  // cast seam, rivets, and the commander's hatch with a handle
  g.fillStyle = shade(col, -0.25);
  g.fillRect(-0.06, -0.12, 0.27, 0.012);
  for (let i = 0; i < 4; i++) rivet(g, -0.04 + i * 0.07, -0.08, 0.009, shade(col, 0.4));
  g.fillStyle = shade(col, -0.35);
  g.beginPath();
  g.ellipse(0.02, -0.29, 0.065, 0.02, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = shade(col, 0.4);
  g.lineWidth = 0.01;
  g.beginPath();
  g.arc(0.02, -0.31, 0.02, Math.PI, 0);
  g.stroke();
  if (tier >= 2) {
    // vision slit
    g.fillStyle = "#15171c";
    g.fillRect(0.12, -0.24, 0.07, 0.018);
  }
  if (tier >= 4) {
    // periscope
    g.fillStyle = "#2a2d35";
    g.fillRect(0.07, -0.34, 0.025, 0.06);
    g.fillStyle = "#8fd0ff";
    g.fillRect(0.07, -0.35, 0.04, 0.018);
  }
  // round headlamp with a guard
  g.fillStyle = "rgba(255,230,150,.25)";
  g.beginPath();
  g.arc(0.215, -0.2, 0.055, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#2a2d35";
  g.beginPath();
  g.arc(0.215, -0.2, 0.028, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#ffe9a8";
  g.beginPath();
  g.arc(0.218, -0.2, 0.019, 0, Math.PI * 2);
  g.fill();
}

/** Seen from above (front = +x): tracks on both sides, deck, drums, hopper and turret (the drill is drawn after). */
function topView(g: CanvasRenderingContext2D, T: { drill: number; armor: number; tank: number; cargo: number }, L: TankLook) {
  const ac = colorOf("hull", T.armor);
  const tc = colorOf("tracks", 0);
  const step = 0.06, off = ((L.track * 0.5) % step + step) % step;
  for (const s of [-1, 1]) {
    const y = s > 0 ? 0.27 : -0.43;
    g.fillStyle = tc;
    g.beginPath();
    g.roundRect(-0.45, y, 0.88, 0.16, 0.04);
    g.fill();
    // individual track links with a grouser bar on each
    for (let x = -0.445 + off; x < 0.42; x += step) {
      g.fillStyle = shade(tc, 0.18);
      g.fillRect(x, y + 0.012, 0.045, 0.136);
      g.fillStyle = shade(tc, -0.3);
      g.fillRect(x + 0.018, y + 0.012, 0.01, 0.136);
    }
    if (T.armor >= 1) {
      // mudguards over the front and back of each track
      g.fillStyle = shade(ac, -0.2);
      g.fillRect(0.3, y - 0.005, 0.13, 0.17);
      g.fillRect(-0.45, y - 0.005, 0.1, 0.17);
    }
    if (T.armor >= 2) {
      // bolted skirt plates over the outer half of the tracks
      const sy = s > 0 ? 0.355 : -0.435;
      for (let i = 0; i < 4; i++) {
        g.fillStyle = shade(ac, -0.25 + (i % 2) * 0.06);
        g.fillRect(-0.44 + i * 0.215, sy, 0.205, 0.08);
        g.fillStyle = shade(ac, 0.3);
        g.fillRect(-0.44 + i * 0.215, s > 0 ? sy : sy + 0.07, 0.205, 0.01);
        rivet(g, -0.42 + i * 0.215, sy + 0.04, 0.009, shade(ac, 0.45));
        rivet(g, -0.25 + i * 0.215, sy + 0.04, 0.009, shade(ac, 0.45));
      }
      if (T.armor >= 4) {
        // spare track links on the skirts
        g.fillStyle = "#2a2d35";
        for (let i = 0; i < 3; i++) g.fillRect(-0.3 + i * 0.2, sy + 0.015, 0.1, 0.05);
      }
    }
  }
  // deck with a bevelled front
  g.fillStyle = shade(ac, -0.12);
  g.beginPath();
  g.moveTo(-0.43, -0.28);
  g.lineTo(0.3, -0.28);
  g.lineTo(0.4, -0.17);
  g.lineTo(0.4, 0.17);
  g.lineTo(0.3, 0.28);
  g.lineTo(-0.43, 0.28);
  g.closePath();
  g.fill();
  g.strokeStyle = OUTLINE;
  g.lineWidth = 0.016;
  g.stroke();
  // plate seams and rivets along both edges
  g.fillStyle = shade(ac, -0.32);
  g.fillRect(0.26, -0.27, 0.01, 0.54);
  g.fillRect(-0.27, -0.27, 0.01, 0.54);
  const nr = 7 + T.armor;
  for (let i = 0; i < nr; i++) {
    const x = -0.41 + (i * 0.68) / (nr - 1);
    rivet(g, x, -0.255, 0.01, shade(ac, 0.5));
    rivet(g, x, 0.255, 0.01, shade(ac, 0.5));
  }
  if (T.armor >= 3) {
    g.fillStyle = shade(ac, 0.15);
    g.beginPath();
    g.moveTo(0.3, -0.28);
    g.lineTo(0.4, -0.17);
    g.lineTo(0.4, 0.17);
    g.lineTo(0.3, 0.28);
    g.lineTo(0.27, 0.22);
    g.lineTo(0.27, -0.22);
    g.closePath();
    g.fill();
  }
  if (T.armor >= 6) {
    g.strokeStyle = "#8fd0ff";
    g.lineWidth = 0.012;
    g.strokeRect(-0.42, -0.27, 0.7, 0.54);
  }
  // engine deck at the back: a louvred grille between two exhaust pipes, in the colour of the cooling
  const cool = Math.min(SHAPE_MAX, real.cooling), cc = cool === 0 ? shade(ac, -0.15) : tierColor("cooling");
  g.fillStyle = shade(ac, -0.5);
  g.fillRect(-0.42, -0.12, 0.13, 0.24);
  g.fillStyle = cc;
  const louvres = 5 + Math.floor(cool / 2);
  for (let k = 0; k < louvres; k++) g.fillRect(-0.415, -0.11 + (k * 0.22) / louvres, 0.12, 0.016);
  // exhaust pipes: bigger and in the engine's colour as it gets better
  const eng = Math.min(SHAPE_MAX, real.engine), ec = eng === 0 ? "#2a2d35" : tierColor("engine");
  rivet(g, -0.44, -0.15, 0.022 + eng * 0.003, ec);
  rivet(g, -0.44, 0.15, 0.022 + eng * 0.003, ec);
  rivet(g, -0.44, -0.15, 0.01 + eng * 0.0015, "#14151a");
  rivet(g, -0.44, 0.15, 0.01 + eng * 0.0015, "#14151a");

  // fuel drums lying along both sides at the back, strapped down
  const dc = colorOf("drums", T.tank);
  const len = 0.15 + T.tank * 0.02;
  for (const s of [-1, 1]) {
    const yc = s * 0.2;
    const drumAt = (x: number, l: number) => {
      const gr = g.createLinearGradient(0, yc - 0.04, 0, yc + 0.04);
      gr.addColorStop(0, shade(dc, 0.35));
      gr.addColorStop(1, shade(dc, -0.35));
      g.fillStyle = gr;
      g.beginPath();
      g.roundRect(x, yc - 0.04, l, 0.08, 0.035);
      g.fill();
      g.strokeStyle = OUTLINE;
      g.lineWidth = 0.012;
      g.stroke();
      g.fillStyle = "#3a2a1c";
      g.fillRect(x + l * 0.3, yc - 0.045, 0.016, 0.09);
      g.fillRect(x + l * 0.7, yc - 0.045, 0.016, 0.09);
      rivet(g, x + l - 0.02, yc, 0.012, shade(dc, -0.5)); // filler cap
    };
    drumAt(-0.28, len);
    if (T.tank >= 4) drumAt(-0.28 + len + 0.015, len * 0.55);
  }

  // cargo hopper behind the turret, with ore inside
  const hw = 0.11 + T.cargo * 0.01, hx = -0.1 - hw, hh = 0.1 + T.cargo * 0.008;
  const hc = paint.hopper ?? (T.cargo === 0 ? STOCK.hopper : shade(tierColor("cargo"), -0.2));
  g.fillStyle = shade(hc, 0.25);
  g.fillRect(hx - 0.015, -hh - 0.015, hw + 0.03, 2 * hh + 0.03);
  g.fillStyle = hc;
  g.fillRect(hx, -hh, hw, 2 * hh);
  g.fillStyle = "#2a2018";
  g.fillRect(hx + 0.02, -hh + 0.02, hw - 0.04, 2 * hh - 0.04);
  const n = Math.round(L.fill * 12);
  for (let i = 0; i < n; i++) {
    g.fillStyle = L.fillColors[i % Math.max(1, L.fillColors.length)] ?? "#6b4a2f";
    g.fillRect(hx + 0.03 + ((i * 0.37) % 1) * (hw - 0.09), -hh + 0.03 + ((i * 0.61) % 1) * (2 * hh - 0.09), 0.04, 0.04);
  }

  // turret: a cast, rounded shape with the commander's and loader's hatches
  const tcol = colorOf("turret", T.drill);
  const tg = g.createRadialGradient(0.04, -0.05, 0.02, 0.07, 0, 0.2);
  tg.addColorStop(0, shade(tcol, 0.35));
  tg.addColorStop(1, shade(tcol, -0.25));
  g.fillStyle = tg;
  g.beginPath();
  g.moveTo(-0.08, -0.13);
  g.lineTo(0.15, -0.15);
  g.lineTo(0.24, -0.07);
  g.lineTo(0.24, 0.07);
  g.lineTo(0.15, 0.15);
  g.lineTo(-0.08, 0.13);
  g.lineTo(-0.11, 0);
  g.closePath();
  g.fill();
  g.strokeStyle = OUTLINE;
  g.lineWidth = 0.016;
  g.stroke();
  for (const [x, y, r] of [[0.0, -0.055, 0.048], [0.06, 0.06, 0.04]]) {
    g.fillStyle = shade(tcol, -0.3);
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = shade(tcol, 0.4);
    g.lineWidth = 0.008;
    g.beginPath();
    g.arc(x, y, r * 0.65, 0, Math.PI * 2);
    g.stroke();
    rivet(g, x + r * 0.5, y, 0.008, shade(tcol, 0.5)); // handle
  }
  if (T.drill >= 4) {
    g.fillStyle = "#8fd0ff";
    g.fillRect(0.17, -0.03, 0.03, 0.06);
  }
  // headlamps with guards on the front corners
  for (const y of [-0.2, 0.2]) {
    rivet(g, 0.37, y, 0.03, "#2a2d35");
    rivet(g, 0.375, y, 0.02, "#ffe9a8");
  }
}
