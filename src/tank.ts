// The drill tank, drawn with canvas shapes: tracks, a hull with a drill on the front, and a turret.
// Driving sideways shows it from the side; going up or down shows it from above.
// Every upgrade changes its own part:
//   drill → drill + turret    armor → hull, skirts and plates    tank → fuel drums    cargo → hopper on the back
import { TIER_COLORS } from "./config";
import { shade } from "./util";

export interface TankLook {
  drill: number;
  armor: number;
  tank: number;
  cargo: number;
  angle: number; // 0 = facing right, π/2 = down, π = left, -π/2 = up
  spin: number; // drill rotation phase
  track: number; // distance driven, moves the track treads
  fill: number; // cargo fill 0-1
  fillColors: string[];
  fuel: number; // 0-1, shown on the drum gauge
}

const OUTLINE = "rgba(0,0,0,.45)";
const STOCK = { hull: "#5f6b46", turret: "#6f7480", drum: "#7a8268" };

/** Draws the tank centred on (cx, cy); `u` is one tile in pixels. The body fits in one tile. */
export function drawTank(g: CanvasRenderingContext2D, cx: number, cy: number, u: number, L: TankLook) {
  // the body is drawn a bit smaller than a tile, the drill a bit bigger, so the drill stands out
  const S = 0.86;
  const fromAbove = Math.abs(Math.sin(L.angle)) > 0.7;
  g.save();
  // seen from the side, lower the smaller body so the tracks rest on the floor of the tile
  g.translate(cx, cy + (fromAbove ? 0 : (0.5 - 0.42 * S) * u));
  g.rotate(L.angle);
  // facing left: mirror vertically after rotating, so the turret stays on top
  if (!fromAbove && Math.cos(L.angle) < -0.01) g.scale(1, -1);
  g.scale(u, u);
  g.lineJoin = "round";
  g.lineCap = "round";

  g.save();
  g.scale(S, S);
  if (fromAbove) topView(g, L);
  else {
    drums(g, L.tank, L.fuel);
    tracks(g, L.track, L.armor);
    hull(g, L.armor);
    hopper(g, L.cargo, L.fill, L.fillColors);
    turret(g, L.drill);
  }
  g.restore();
  if (fromAbove) drill(g, L.drill, L.spin, 0.37 * S, 0, 1.3);
  else drill(g, L.drill, L.spin, 0.36 * S, 0.055 * S, 1.3);
  g.restore();
}

function drums(g: CanvasRenderingContext2D, lvl: number, fuel: number) {
  const col = lvl === 0 ? STOCK.drum : TIER_COLORS[lvl];
  const h = 0.2 + lvl * 0.025, w = 0.1 + lvl * 0.008, x = -0.5 - lvl * 0.004, yb = 0.12;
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
  };
  if (lvl >= 4) drum(0.05, -0.02, shade(col, -0.25), h * 0.8); // reserve drum
  drum(0, 0, col, h);
  if (lvl >= 2) {
    g.fillStyle = shade(col, -0.5);
    g.fillRect(x, yb - h * 0.3, w, 0.02);
    g.fillRect(x, yb - h * 0.72, w, 0.02);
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
function drill(g: CanvasRenderingContext2D, lvl: number, spin: number, x0: number, y0: number, k = 1) {
  const col = lvl === 0 ? "#8d929c" : TIER_COLORS[lvl];
  const len = (0.24 + lvl * 0.03) * k, rr = (0.085 + lvl * 0.009) * k;
  g.save();
  g.translate(x0, y0);
  g.fillStyle = shade(col, -0.45);
  g.fillRect(-0.02, -rr - 0.02, 0.07, 2 * rr + 0.04);
  if (lvl >= 6) {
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
  const n = 4 + Math.floor(lvl / 2);
  for (let k = 0; k < n; k++) {
    const f = (k + (spin % 1)) / n;
    const x = 0.05 + f * len * 0.92, h = rr * (1 - f);
    g.beginPath();
    g.moveTo(x - 0.025, -h);
    g.lineTo(x + 0.025, h * 0.9);
    g.stroke();
  }
  if (lvl >= 5) {
    g.fillStyle = "#e8fbff";
    g.beginPath();
    g.moveTo(0.05 + len * 0.8, -rr * 0.2);
    g.lineTo(0.05 + len + 0.015, 0);
    g.lineTo(0.05 + len * 0.8, rr * 0.2);
    g.fill();
  }
  g.restore();
}

function tracks(g: CanvasRenderingContext2D, dist: number, lvl: number) {
  const x0 = -0.44, x1 = 0.42, y0 = 0.15, y1 = 0.42, r = (y1 - y0) / 2;
  g.fillStyle = "#1b1d23";
  g.beginPath();
  g.roundRect(x0, y0, x1 - x0, y1 - y0, r);
  g.fill();
  // tread lugs move along the top and bottom while driving
  g.fillStyle = "#33363f";
  const step = 0.08, off = ((dist * 0.5) % step + step) % step;
  for (let x = x0 + r * 0.6 + off; x < x1 - r * 0.6; x += step) {
    g.fillRect(x, y0, 0.035, 0.028);
    g.fillRect(x1 + x0 - x - 0.035, y1 - 0.028, 0.035, 0.028);
  }
  const hub = lvl === 0 ? "#8a8f99" : shade(TIER_COLORS[lvl], 0.2);
  for (const x of [-0.31, -0.13, 0.05, 0.23]) {
    g.fillStyle = "#3a3e48";
    g.beginPath();
    g.arc(x, 0.285, 0.075, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = hub;
    g.beginPath();
    g.arc(x, 0.285, 0.028, 0, Math.PI * 2);
    g.fill();
  }
  // drive sprocket at the front, turning with the distance driven
  g.save();
  g.translate(0.34, 0.285);
  g.rotate(dist * 3);
  g.fillStyle = "#2a2d35";
  g.beginPath();
  g.arc(0, 0, 0.065, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = hub;
  for (let k = 0; k < 4; k++) {
    g.rotate(Math.PI / 2);
    g.fillRect(-0.01, -0.06, 0.02, 0.03);
  }
  g.restore();
}

function hull(g: CanvasRenderingContext2D, lvl: number) {
  const col = lvl === 0 ? STOCK.hull : TIER_COLORS[lvl];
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
  if (lvl === 0) {
    g.fillStyle = "rgba(150,70,25,.5)";
    g.fillRect(-0.3, 0.04, 0.05, 0.04);
    g.fillRect(0.12, 0.07, 0.06, 0.03);
    return;
  }
  // rivets along the hull
  g.fillStyle = shade(col, 0.55);
  const n = 3 + lvl;
  for (let i = 0; i < n; i++) {
    g.beginPath();
    g.arc(-0.37 + (i * 0.66) / (n - 1), 0.02, 0.012, 0, Math.PI * 2);
    g.fill();
  }
  if (lvl >= 2) {
    // side skirt over the top of the tracks
    g.fillStyle = shade(col, -0.25);
    g.beginPath();
    g.roundRect(-0.43, 0.13, 0.83, 0.1, 0.02);
    g.fill();
    g.strokeStyle = OUTLINE;
    g.lineWidth = 0.014;
    g.stroke();
  }
  if (lvl >= 3) {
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
  if (lvl >= 4) {
    // reactive armor blocks on the skirt
    g.fillStyle = shade(col, 0.15);
    for (let i = 0; i < 6; i++) {
      g.fillRect(-0.4 + i * 0.13, 0.145, 0.1, 0.065);
    }
  }
  if (lvl >= 5) {
    // spaced armor bars along the hull
    g.strokeStyle = shade(col, 0.35);
    g.lineWidth = 0.02;
    g.beginPath();
    g.moveTo(-0.4, 0.085);
    g.lineTo(0.36, 0.085);
    g.stroke();
  }
  if (lvl >= 6) {
    g.strokeStyle = "#8fd0ff";
    g.lineWidth = 0.014;
    g.beginPath();
    g.moveTo(-0.42, 0.228);
    g.lineTo(0.39, 0.228);
    g.stroke();
  }
}

function hopper(g: CanvasRenderingContext2D, lvl: number, fill: number, colors: string[]) {
  const h = 0.09 + lvl * 0.02, x0 = -0.41, x1 = -0.1 + lvl * 0.008, yb = -0.05, top = yb - h;
  const col = lvl === 0 ? "#7a5634" : shade(TIER_COLORS[lvl], -0.2);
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
  g.fillStyle = lvl === 0 ? "#5e4026" : shade(TIER_COLORS[lvl], -0.45);
  const ribs = 1 + Math.floor(lvl / 2);
  for (let i = 1; i <= ribs; i++) g.fillRect(x0 + (i * (x1 - x0)) / (ribs + 1) - 0.008, top, 0.016, h);
  g.fillStyle = lvl === 0 ? "#4a3320" : shade(TIER_COLORS[lvl], 0.25);
  g.fillRect(x0 - 0.01, top - 0.02, x1 - x0 + 0.02, 0.03);
}

function turret(g: CanvasRenderingContext2D, lvl: number) {
  const col = lvl === 0 ? STOCK.turret : TIER_COLORS[lvl];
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
  // hatch, and a periscope on the better turrets
  g.fillStyle = shade(col, -0.35);
  g.beginPath();
  g.ellipse(0.02, -0.29, 0.06, 0.018, 0, 0, Math.PI * 2);
  g.fill();
  if (lvl >= 2) {
    g.fillStyle = shade(col, 0.45);
    g.fillRect(0.12, -0.27, 0.06, 0.02);
  }
  if (lvl >= 4) {
    g.fillStyle = "#2a2d35";
    g.fillRect(0.07, -0.34, 0.025, 0.06);
    g.fillStyle = "#8fd0ff";
    g.fillRect(0.07, -0.35, 0.04, 0.018);
  }
  // headlamp on the turret front
  g.fillStyle = "rgba(255,230,150,.25)";
  g.beginPath();
  g.arc(0.21, -0.25, 0.05, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#ffe9a8";
  g.fillRect(0.19, -0.27, 0.035, 0.035);
}

/** Seen from above (front = +x): tracks on both sides, deck, drums, hopper, turret and the drill. */
function topView(g: CanvasRenderingContext2D, L: TankLook) {
  const ac = L.armor === 0 ? STOCK.hull : TIER_COLORS[L.armor];
  const step = 0.07, off = ((L.track * 0.5) % step + step) % step;
  for (const s of [-1, 1]) {
    const y = s > 0 ? 0.27 : -0.43;
    g.fillStyle = "#1b1d23";
    g.beginPath();
    g.roundRect(-0.45, y, 0.88, 0.16, 0.04);
    g.fill();
    g.fillStyle = "#33363f";
    for (let x = -0.44 + off; x < 0.41; x += step) g.fillRect(x, y + 0.015, 0.03, 0.13);
    if (L.armor >= 2) {
      // side skirts over the outer half of the tracks
      g.fillStyle = shade(ac, -0.25);
      g.fillRect(-0.44, s > 0 ? 0.36 : -0.43, 0.86, 0.07);
      if (L.armor >= 4) {
        g.fillStyle = shade(ac, 0.15);
        for (let i = 0; i < 6; i++) g.fillRect(-0.42 + i * 0.14, s > 0 ? 0.37 : -0.42, 0.11, 0.05);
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
  if (L.armor >= 3) {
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
  if (L.armor >= 1) {
    g.fillStyle = shade(ac, 0.55);
    for (let i = 0; i < 3 + L.armor; i++) {
      const x = -0.4 + (i * 0.66) / (2 + L.armor);
      for (const y of [-0.25, 0.25]) {
        g.beginPath();
        g.arc(x, y, 0.011, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  if (L.armor >= 6) {
    g.strokeStyle = "#8fd0ff";
    g.lineWidth = 0.012;
    g.strokeRect(-0.42, -0.27, 0.7, 0.54);
  }
  // engine grille at the back
  g.fillStyle = shade(ac, -0.45);
  for (let k = 0; k < 4; k++) g.fillRect(-0.41 + k * 0.035, -0.11, 0.02, 0.22);

  // fuel drums lying along both sides at the back
  const dc = L.tank === 0 ? STOCK.drum : TIER_COLORS[L.tank];
  const len = 0.15 + L.tank * 0.02;
  for (const s of [-1, 1]) {
    const yc = s * 0.205;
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
      if (L.tank >= 2) {
        g.fillStyle = shade(dc, -0.5);
        g.fillRect(x + l * 0.33, yc - 0.04, 0.014, 0.08);
        g.fillRect(x + l * 0.66, yc - 0.04, 0.014, 0.08);
      }
    };
    drumAt(-0.42, len);
    if (L.tank >= 4) drumAt(-0.42 + len + 0.015, len * 0.6);
  }

  // cargo hopper behind the turret, with ore inside
  const hw = 0.13 + L.cargo * 0.012, hx = -0.1 - hw, hh = 0.11 + L.cargo * 0.008;
  g.fillStyle = L.cargo === 0 ? "#4a3320" : shade(TIER_COLORS[L.cargo], 0.25);
  g.fillRect(hx - 0.015, -hh - 0.015, hw + 0.03, 2 * hh + 0.03);
  g.fillStyle = L.cargo === 0 ? "#7a5634" : shade(TIER_COLORS[L.cargo], -0.2);
  g.fillRect(hx, -hh, hw, 2 * hh);
  g.fillStyle = "#2a2018";
  g.fillRect(hx + 0.02, -hh + 0.02, hw - 0.04, 2 * hh - 0.04);
  const n = Math.round(L.fill * 12);
  for (let i = 0; i < n; i++) {
    g.fillStyle = L.fillColors[i % Math.max(1, L.fillColors.length)] ?? "#6b4a2f";
    g.fillRect(hx + 0.03 + ((i * 0.37) % 1) * (hw - 0.09), -hh + 0.03 + ((i * 0.61) % 1) * (2 * hh - 0.09), 0.04, 0.04);
  }

  // turret: a rounded hexagon with two hatches
  const tc = L.drill === 0 ? STOCK.turret : TIER_COLORS[L.drill];
  const tg = g.createRadialGradient(0.04, -0.05, 0.02, 0.07, 0, 0.2);
  tg.addColorStop(0, shade(tc, 0.35));
  tg.addColorStop(1, shade(tc, -0.25));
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
  g.fillStyle = shade(tc, -0.3);
  for (const [x, y, r] of [[0.0, -0.055, 0.045], [0.05, 0.06, 0.038]]) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  if (L.drill >= 4) {
    g.fillStyle = "#8fd0ff";
    g.fillRect(0.16, -0.03, 0.03, 0.06);
  }
  // headlamps on the front corners
  g.fillStyle = "#ffe9a8";
  g.fillRect(0.36, -0.2, 0.035, 0.04);
  g.fillRect(0.36, 0.16, 0.035, 0.04);
}
