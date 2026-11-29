// The mine cart, drawn with canvas shapes. Every upgrade changes the shape and colour
// of its own part: drill (front), armor (plates, bumper, fenders, cage), fuel tank (back)
// and cargo hold (the tub itself).
import { TIER_COLORS } from "./config";
import { shade } from "./util";

export interface CartLook {
  drill: number;
  armor: number;
  tank: number;
  cargo: number;
  facing: 1 | -1;
  drillDown: boolean;
  spin: number; // drill rotation phase
  wheel: number; // wheel rotation in radians
  thrust: boolean;
  fill: number; // cargo fill 0-1
  fillColors: string[];
  fuel: number; // 0-1, shown on the tank gauge
  t: number; // time, for flicker
}

const WOOD = "#7a5634";
const OUTLINE = "rgba(0,0,0,.45)";

/** Draws the cart centred on (cx, cy); `u` is the size of one tile in pixels. Box: ±0.42 × ±0.35 tiles. */
export function drawCart(g: CanvasRenderingContext2D, cx: number, cy: number, u: number, L: CartLook) {
  g.save();
  g.translate(cx, cy);
  g.scale(L.facing * u, u);
  g.lineJoin = "round";
  g.lineCap = "round";

  booster(g, L.thrust, L.t);
  tank(g, L.tank, L.fuel);
  g.save();
  if (L.drillDown) {
    g.translate(0.02, 0.17);
    g.rotate(Math.PI / 2);
  } else g.translate(0.34, 0.0);
  drill(g, L.drill, L.spin);
  g.restore();
  const top = tub(g, L.cargo);
  pile(g, L.cargo, top, L.fill, L.fillColors);
  armor(g, L.armor, top);
  wheels(g, L.wheel, L.armor);
  fenders(g, L.armor);
  cage(g, L.armor, top);
  headlamp(g, top);
  g.restore();
}

const tubTop = (lvl: number) => -0.1 - lvl * 0.03;
const tubHalf = (lvl: number) => 0.36 + lvl * 0.008;

function booster(g: CanvasRenderingContext2D, on: boolean, t: number) {
  g.fillStyle = "#2a2d35";
  g.fillRect(-0.24, 0.13, 0.1, 0.07);
  if (!on) return;
  const f = 0.14 + Math.sin(t * 45) * 0.03 + Math.random() * 0.04;
  g.fillStyle = "#ff8a1e";
  g.beginPath();
  g.moveTo(-0.24, 0.2);
  g.lineTo(-0.14, 0.2);
  g.lineTo(-0.19, 0.2 + f);
  g.fill();
  g.fillStyle = "#ffe07a";
  g.beginPath();
  g.moveTo(-0.215, 0.2);
  g.lineTo(-0.165, 0.2);
  g.lineTo(-0.19, 0.2 + f * 0.6);
  g.fill();
}

function tank(g: CanvasRenderingContext2D, lvl: number, fuel: number) {
  const col = lvl === 0 ? "#6d7a5e" : TIER_COLORS[lvl];
  const tw = 0.13 + lvl * 0.012, th = 0.24 + lvl * 0.035, yb = 0.12;
  const x = -0.44 - lvl * 0.006;
  if (lvl >= 4) {
    // a second, smaller reserve tank behind the main one
    g.fillStyle = shade(col, -0.35);
    g.beginPath();
    g.roundRect(x - 0.06, yb - th * 0.8, tw * 0.8, th * 0.8, 0.03);
    g.fill();
  }
  const gr = g.createLinearGradient(x, 0, x + tw, 0);
  gr.addColorStop(0, shade(col, 0.35));
  gr.addColorStop(0.5, col);
  gr.addColorStop(1, shade(col, -0.4));
  g.fillStyle = gr;
  g.beginPath();
  g.roundRect(x, yb - th, tw, th, lvl >= 3 ? 0.05 : 0.025);
  g.fill();
  g.strokeStyle = OUTLINE;
  g.lineWidth = 0.018;
  g.stroke();
  if (lvl >= 2) {
    g.fillStyle = shade(col, -0.5);
    g.fillRect(x, yb - th * 0.32, tw, 0.022);
    g.fillRect(x, yb - th * 0.72, tw, 0.022);
  }
  g.fillStyle = "#2a2c33";
  g.fillRect(x + tw * 0.28, yb - th - 0.03, tw * 0.44, 0.035);
  // fuel gauge window
  const gx = x + tw * 0.58, gy = yb - th + 0.05, gh = th - 0.1;
  g.fillStyle = "#15171c";
  g.fillRect(gx, gy, 0.026, gh);
  g.fillStyle = fuel < 0.2 ? "#ff4d4d" : "#ffb02e";
  g.fillRect(gx, gy + gh * (1 - fuel), 0.026, gh * fuel);
}

function drill(g: CanvasRenderingContext2D, lvl: number, spin: number) {
  const col = lvl === 0 ? "#8d929c" : TIER_COLORS[lvl];
  const len = 0.24 + lvl * 0.035, rr = 0.1 + lvl * 0.01;
  // collar where the drill meets the cart
  g.fillStyle = shade(col, -0.45);
  g.fillRect(-0.04, -rr - 0.02, 0.07, 2 * rr + 0.04);
  if (lvl >= 3) {
    g.fillStyle = shade(col, -0.15);
    g.fillRect(0.0, -rr - 0.035, 0.028, 2 * rr + 0.07);
  }
  if (lvl >= 6) {
    // side cutters
    g.fillStyle = shade(col, 0.5);
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(0.0, s * (rr + 0.03));
      g.lineTo(0.09, s * (rr + 0.01));
      g.lineTo(0.0, s * (rr - 0.01));
      g.fill();
    }
  }
  const gr = g.createLinearGradient(0, -rr, 0, rr);
  gr.addColorStop(0, shade(col, 0.45));
  gr.addColorStop(0.5, col);
  gr.addColorStop(1, shade(col, -0.4));
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(0.03, -rr);
  g.lineTo(0.03 + len, 0);
  g.lineTo(0.03, rr);
  g.closePath();
  g.fill();
  g.strokeStyle = OUTLINE;
  g.lineWidth = 0.016;
  g.stroke();
  // spiral grooves that move along the drill while it spins
  g.strokeStyle = shade(col, -0.55);
  g.lineWidth = 0.018;
  const n = 4 + Math.floor(lvl / 2);
  for (let k = 0; k < n; k++) {
    const f = (k + (spin % 1)) / n;
    const x = 0.03 + f * len * 0.92, h = rr * (1 - f);
    g.beginPath();
    g.moveTo(x - 0.03, -h);
    g.lineTo(x + 0.03, h * 0.9);
    g.stroke();
  }
  if (lvl >= 5) {
    // hardened tip
    g.fillStyle = "#e8fbff";
    g.beginPath();
    g.moveTo(0.03 + len * 0.82, -rr * 0.18);
    g.lineTo(0.03 + len + 0.015, 0);
    g.lineTo(0.03 + len * 0.82, rr * 0.18);
    g.fill();
  }
}

function tub(g: CanvasRenderingContext2D, lvl: number): number {
  const top = tubTop(lvl), hw = tubHalf(lvl), hb = 0.3;
  const col = lvl === 0 ? WOOD : shade(TIER_COLORS[lvl], -0.25);
  g.fillStyle = "#23262e";
  g.fillRect(-0.36, 0.11, 0.72, 0.07); // chassis
  g.beginPath();
  g.moveTo(-hb, 0.13);
  g.lineTo(hb, 0.13);
  g.lineTo(hw, top);
  g.lineTo(-hw, top);
  g.closePath();
  g.fillStyle = col;
  g.fill();
  g.strokeStyle = OUTLINE;
  g.lineWidth = 0.02;
  g.stroke();
  g.save();
  g.clip();
  if (lvl === 0) {
    g.fillStyle = "#5e4026";
    for (const f of [0.33, 0.66]) g.fillRect(-hw, top + (0.13 - top) * f, hw * 2, 0.018);
  } else {
    const ribs = 2 + Math.floor(lvl / 2);
    g.fillStyle = shade(TIER_COLORS[lvl], -0.45);
    for (let i = 0; i < ribs; i++) g.fillRect(-hw + ((i + 1) * 2 * hw) / (ribs + 1) - 0.012, top, 0.024, 0.3);
    g.fillStyle = "rgba(255,255,255,.12)";
    g.fillRect(-hw, top, hw * 2, 0.04);
  }
  g.restore();
  // rim
  g.fillStyle = lvl === 0 ? "#4a3320" : shade(TIER_COLORS[lvl], 0.25);
  g.fillRect(-hw - 0.02, top - 0.035, 2 * hw + 0.04, 0.05);
  return top;
}

function pile(g: CanvasRenderingContext2D, lvl: number, top: number, fill: number, colors: string[]) {
  if (fill <= 0) return;
  const hw = tubHalf(lvl) - 0.05, base = top - 0.03, peak = 0.03 + fill * 0.13;
  g.fillStyle = "#4b3a2c";
  g.beginPath();
  g.moveTo(-hw, base);
  g.quadraticCurveTo(0, base - peak * 2, hw, base);
  g.closePath();
  g.fill();
  colors.slice(0, 9).forEach((c, i) => {
    const f = (i + 0.5) / 9;
    const x = -hw + f * hw * 2;
    const y = base - peak * 2 * f * (1 - f) * 2 + 0.01;
    g.fillStyle = c;
    g.fillRect(x - 0.03, y - 0.04, 0.06, 0.05);
  });
}

function armor(g: CanvasRenderingContext2D, lvl: number, top: number) {
  if (lvl === 0) {
    // stock cart: a few rust spots
    g.fillStyle = "rgba(150,70,25,.55)";
    g.fillRect(-0.22, -0.02, 0.05, 0.04);
    g.fillRect(0.12, 0.05, 0.06, 0.03);
    return;
  }
  const col = TIER_COLORS[lvl];
  // the plate covers the lower half, so the cargo hold's own colour stays visible above it
  const y0 = (top + 0.13) / 2 + 0.01;
  if (lvl >= 3) {
    // corner guards up the sides of the tub
    const hw = 0.36;
    g.fillStyle = shade(col, -0.2);
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(s * 0.3, 0.13);
      g.lineTo(s * (hw + 0.035), top - 0.04);
      g.lineTo(s * (hw - 0.05), top - 0.04);
      g.lineTo(s * 0.24, 0.13);
      g.closePath();
      g.fill();
    }
  }
  g.fillStyle = shade(col, -0.08);
  g.beginPath();
  g.roundRect(-0.33, y0, 0.66, 0.14 - y0, 0.02);
  g.fill();
  g.strokeStyle = OUTLINE;
  g.lineWidth = 0.016;
  g.stroke();
  g.fillStyle = shade(col, 0.4);
  g.fillRect(-0.33, y0, 0.66, 0.018);
  const n = 2 + lvl;
  g.fillStyle = shade(col, 0.55);
  for (let i = 0; i < n; i++) {
    g.beginPath();
    g.arc(-0.29 + (i * 0.58) / (n - 1), y0 + 0.045, 0.013, 0, Math.PI * 2);
    g.fill();
  }
  if (lvl >= 2) {
    // front bumper
    g.fillStyle = shade(col, -0.3);
    g.beginPath();
    g.moveTo(0.32, 0.07);
    g.lineTo(0.44, 0.09);
    g.lineTo(0.44, 0.18);
    g.lineTo(0.32, 0.19);
    g.closePath();
    g.fill();
    if (lvl >= 4) {
      g.fillStyle = shade(col, 0.5);
      for (const y of [0.09, 0.14]) {
        g.beginPath();
        g.moveTo(0.44, y);
        g.lineTo(0.52, y + 0.02);
        g.lineTo(0.44, y + 0.04);
        g.fill();
      }
    }
  }
  if (lvl >= 6) {
    g.strokeStyle = "#8fd0ff";
    g.lineWidth = 0.014;
    g.beginPath();
    g.moveTo(-0.33, y0 + 0.008);
    g.lineTo(0.33, y0 + 0.008);
    g.stroke();
  }
}

function wheels(g: CanvasRenderingContext2D, rot: number, lvl: number) {
  for (const x of [-0.24, 0.24]) {
    g.fillStyle = "#16181d";
    g.beginPath();
    g.arc(x, 0.25, 0.105, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = lvl === 0 ? "#6f7480" : shade(TIER_COLORS[lvl], -0.1);
    g.beginPath();
    g.arc(x, 0.25, 0.065, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#2a2d35";
    g.lineWidth = 0.018;
    for (let k = 0; k < 3; k++) {
      const a = rot + (k * Math.PI * 2) / 3;
      g.beginPath();
      g.moveTo(x, 0.25);
      g.lineTo(x + Math.cos(a) * 0.06, 0.25 + Math.sin(a) * 0.06);
      g.stroke();
    }
    g.fillStyle = "#c9ccd3";
    g.beginPath();
    g.arc(x, 0.25, 0.018, 0, Math.PI * 2);
    g.fill();
  }
}

function fenders(g: CanvasRenderingContext2D, lvl: number) {
  if (lvl < 3) return;
  g.strokeStyle = shade(TIER_COLORS[lvl], -0.15);
  g.lineWidth = 0.035;
  for (const x of [-0.24, 0.24]) {
    g.beginPath();
    g.arc(x, 0.25, 0.14, Math.PI * 1.08, Math.PI * 1.92);
    g.stroke();
  }
}

function cage(g: CanvasRenderingContext2D, lvl: number, top: number) {
  if (lvl < 5) return;
  g.strokeStyle = shade(TIER_COLORS[lvl], 0.15);
  g.lineWidth = 0.026;
  g.beginPath();
  g.moveTo(-0.3, top - 0.03);
  g.lineTo(-0.24, top - 0.17);
  g.lineTo(0.2, top - 0.17);
  g.lineTo(0.28, top - 0.03);
  g.stroke();
  g.beginPath();
  g.moveTo(-0.02, top - 0.17);
  g.lineTo(-0.02, top - 0.03);
  g.stroke();
}

function headlamp(g: CanvasRenderingContext2D, top: number) {
  g.fillStyle = "rgba(255,230,150,.25)";
  g.beginPath();
  g.arc(0.33, top + 0.045, 0.07, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#ffe9a8";
  g.fillRect(0.3, top + 0.02, 0.06, 0.05);
}
