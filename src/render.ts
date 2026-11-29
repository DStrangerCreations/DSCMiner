// Draws the world, the shops, the tank, particles, day and night, and the underground darkness.
import { DAY, LED } from "./config";
import { drawSky } from "./sky";
import { drawTank } from "./tank";
import { DIRS, type Dir, type Game } from "./game";
import { crackTex, grassTex, materialTex, oreTex, wallTex } from "./textures";
import { AIR, BUILDINGS, DIRT, H, ORE0, SURF, W, materialAt, type Building } from "./world";
import { clamp } from "./util";
import { settings } from "./settings";

const variant = (c: number, r: number) => ((Math.imul(c, 73856093) ^ Math.imul(r, 19349663)) >>> 0) & 3;
const ANGLE: Record<Dir, number> = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };
const VINTAGE = "Georgia, 'Times New Roman', serif";

/** Darkness by depth (rows below the surface): a little at 100 m, nearly black below 2000 m. */
const DARK_STOPS: [number, number][] = [[0, 0], [3, 0.12], [10, 0.35], [50, 0.68], [100, 0.82], [200, 0.9], [300, 0.95]];


export class Renderer {
  private g: CanvasRenderingContext2D;
  private dark = document.createElement("canvas");
  private dg: CanvasRenderingContext2D;
  ts = 48;
  private baseTs = 48;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private camX = 0;
  private camY = 0;
  private camReady = false;
  private angle = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.g = canvas.getContext("2d")!;
    this.dg = this.dark.getContext("2d")!;
    addEventListener("resize", () => this.resize());
    addEventListener("dscminer:graphics", () => this.resize());
    this.resize();
  }

  private resize() {
    // low graphics: one canvas pixel per screen pixel, also on sharp (high-DPI) screens
    this.dpr = settings.low ? 1 : Math.min(devicePixelRatio || 1, 2);
    this.w = innerWidth;
    this.h = innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    // the darkness is all soft gradients: half the resolution looks the same and is 4× less work
    this.dark.width = Math.max(1, Math.round((this.w * this.dpr) / 2));
    this.dark.height = Math.max(1, Math.round((this.h * this.dpr) / 2));
    this.canvas.style.width = this.w + "px";
    this.canvas.style.height = this.h + "px";
    // base tile size for this screen height; the zoom setting scales it
    this.baseTs = this.h < 650 ? 32 : this.h > 1250 ? 64 : 48;
  }

  draw(game: Game, dt: number) {
    // tile size from the zoom setting, rounded to whole pixels so the pixel art stays sharp
    const ts = Math.max(16, Math.round(this.baseTs * settings.zoom));
    if (ts !== this.ts) {
      // keep the camera on the same spot when zooming
      this.camX *= ts / this.ts;
      this.camY *= ts / this.ts;
      this.ts = ts;
    }
    const { g, w, h } = this;
    // camera follows the tank smoothly, clamped to the world
    const tx = clamp(game.cx * ts - w / 2, 0, Math.max(0, W * ts - w));
    const ty = clamp(game.cy * ts - h / 2, -3 * ts, H * ts - h);
    const k = this.camReady ? 1 - Math.exp(-dt * 9) : 1;
    this.camX += (tx - this.camX) * k;
    this.camY += (ty - this.camY) * k;
    this.camReady = true;
    const camX = Math.round(W * ts < w ? -(w - W * ts) / 2 : this.camX);
    const camY = Math.round(this.camY);

    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    this.sky(game, camX, camY);
    this.tiles(game, camX, camY);
    for (const b of BUILDINGS) this.building(b, b.c0 * ts - camX, SURF * ts - camY, game.nightness);
    for (const c of game.crates) this.crate(c.c * ts - camX, c.r * ts - camY);

    for (const p of game.particles) {
      g.globalAlpha = clamp(p.life / p.max, 0, 1);
      g.fillStyle = p.color;
      const s = Math.max(2, p.size * ts);
      g.fillRect(p.x * ts - camX - s / 2, p.y * ts - camY - s / 2, s, s);
    }
    g.globalAlpha = 1;

    const shake = game.shake * 1.5;
    const cx = game.cx * ts - camX + (Math.random() - 0.5) * shake;
    const cy = game.cy * ts - camY + (Math.random() - 0.5) * shake;
    // turn smoothly towards the new direction; turning around is an instant flip
    const target = ANGLE[game.dir];
    let diff = Math.atan2(Math.sin(target - this.angle), Math.cos(target - this.angle));
    if (Math.abs(Math.abs(diff) - Math.PI) < 0.01) {
      this.angle = target;
      diff = 0;
    }
    this.angle += diff * (1 - Math.exp(-dt * 16));
    if (!game.stranded || game.hull > 0) {
      drawTank(g, cx, cy, ts, {
        ...game.levels, angle: this.angle, spin: game.spin, track: game.track,
        // underground you look down on the tank; on the surface you see it from the side
        top: game.underground, paint: game.paint,
        fill: game.carried / game.cargoCap, fillColors: game.cargoColors(),
        fuel: game.fuel / game.tank,
      });
    }

    this.darkness(game, camX, camY, cx, cy);

    g.font = `800 ${Math.round(ts * 0.32)}px system-ui, sans-serif`;
    g.textAlign = "center";
    g.lineWidth = 4;
    for (const f of game.floaters) {
      g.globalAlpha = clamp(f.life, 0, 1);
      const x = f.x * ts - camX, y = f.y * ts - camY;
      g.strokeStyle = "rgba(0,0,0,.7)";
      g.strokeText(f.text, x, y);
      g.fillStyle = f.color;
      g.fillText(f.text, x, y);
    }
    g.globalAlpha = 1;
  }

  private sky(game: Game, camX: number, camY: number) {
    drawSky(this.g, this.w, this.h, this.ts, SURF * this.ts - camY, camX, {
      time: game.time, dayPhase: game.dayPhase, nightness: game.nightness, dayLight: DAY.light / DAY.length, low: settings.low,
    });
  }

  private tiles(game: Game, camX: number, camY: number) {
    const { g, ts, w, h } = this;
    const c0 = Math.max(0, Math.floor(camX / ts)), c1 = Math.min(W - 1, Math.floor((camX + w) / ts));
    const r0 = Math.max(0, Math.floor(camY / ts)), r1 = Math.min(H - 1, Math.floor((camY + h) / ts));
    const e = Math.max(2, Math.round(ts * 0.07));
    const world = game.world;
    for (let r = r0; r <= r1; r++) {
      const mat = materialAt(r);
      for (let c = c0; c <= c1; c++) {
        const t = world.get(c, r);
        const sx = c * ts - camX, sy = r * ts - camY, v = variant(c, r);
        if (t === AIR) {
          if (r >= SURF) g.drawImage(wallTex(mat, v), sx, sy, ts, ts);
          continue;
        }
        g.drawImage(t >= ORE0 ? oreTex(t, mat, v) : materialTex(t, v), sx, sy, ts, ts);
        // soft edges where a block meets an open tunnel
        g.fillStyle = "rgba(0,0,0,.32)";
        if (world.get(c, r + 1) === AIR) g.fillRect(sx, sy + ts - e, ts, e);
        if (world.get(c - 1, r) === AIR && r >= SURF) g.fillRect(sx, sy, e, ts);
        if (world.get(c + 1, r) === AIR && r >= SURF) g.fillRect(sx + ts - e, sy, e, ts);
        if (world.get(c, r - 1) === AIR) {
          if (r === SURF && t === DIRT) g.drawImage(grassTex(v), sx, sy - (ts * 2) / 16, ts, (ts * 5) / 16);
          else if (r > SURF) {
            g.fillStyle = "rgba(255,255,255,.08)";
            g.fillRect(sx, sy, ts, e);
          }
        }
        const crack = game.cracks.get(r * W + c);
        if (crack) g.drawImage(crackTex(Math.min(4, 1 + Math.floor(crack.p * 4))), sx, sy, ts, ts);
      }
    }
  }

  /** A wooden crate with your lost cargo in it. */
  private crate(x: number, y: number) {
    const { g, ts } = this;
    if (x < -ts || y < -ts || x > this.w || y > this.h) return;
    const p = ts * 0.15, s = ts - p * 2;
    g.fillStyle = "#8a5a2e";
    g.fillRect(x + p, y + p, s, s);
    g.fillStyle = "#6b4321";
    for (let i = 1; i < 3; i++) g.fillRect(x + p, y + p + (s * i) / 3 - 1, s, 2);
    g.fillStyle = "#b07a42";
    g.fillRect(x + p, y + p, s, ts * 0.06);
    g.strokeStyle = "#4a2d14";
    g.lineWidth = Math.max(2, ts * 0.05);
    g.strokeRect(x + p, y + p, s, s);
    g.beginPath();
    g.moveTo(x + p, y + p);
    g.lineTo(x + p + s, y + p + s);
    g.stroke();
    g.fillStyle = "#ffd21f";
    g.font = `900 ${Math.round(ts * 0.36)}px system-ui`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("!", x + ts / 2, y + ts / 2 + 1);
    g.textBaseline = "alphabetic";
  }

  // ---------------------------------------------------------------- the shops, in a 1940s style

  private building(b: Building, x: number, ground: number, night: number) {
    const bw0 = (b.c1 - b.c0 + 1) * this.ts;
    if (x > this.w || x + bw0 < 0 || ground < 0) return;
    // the shops are drawn at 85% of their plot, standing on the ground in the middle of it
    const k = 0.85;
    this.g.save();
    this.g.translate(x + (bw0 * (1 - k)) / 2, ground);
    this.g.scale(k, k);
    this.drawBuilding(b, 0, 0, night, bw0);
    this.g.restore();
  }

  private drawBuilding(b: Building, x: number, ground: number, night: number, bw: number) {
    const { g, ts } = this;
    const glow = (wx: number, wy: number, ww: number, wh: number) => {
      // windows are dark by day and light up warmly at night
      g.fillStyle = night > 0.2 ? `rgba(255,${200 + 30 * night},${120 + 40 * night},${0.5 + night * 0.5})` : "#2b3442";
      g.fillRect(wx, wy, ww, wh);
      g.fillStyle = "rgba(255,255,255,.18)";
      g.fillRect(wx, wy, ww, wh * 0.18);
    };
    const enamel = (text: string, cx: number, y: number, bg: string, fg: string, scale = 1) => {
      // an old enamel sign: rounded plate, a thin inner border and serif lettering
      g.font = `700 ${Math.round(ts * 0.36 * scale)}px ${VINTAGE}`;
      const tw = g.measureText(text).width + ts * 0.6 * scale, th = ts * 0.62 * scale;
      g.fillStyle = "rgba(0,0,0,.35)";
      g.beginPath();
      g.roundRect(cx - tw / 2 + 2, y - th / 2 + 3, tw, th, th / 2);
      g.fill();
      g.fillStyle = bg;
      g.beginPath();
      g.roundRect(cx - tw / 2, y - th / 2, tw, th, th / 2);
      g.fill();
      g.strokeStyle = fg;
      g.lineWidth = Math.max(1.5, ts * 0.03);
      g.beginPath();
      g.roundRect(cx - tw / 2 + 4, y - th / 2 + 4, tw - 8, th - 8, th / 2 - 4);
      g.stroke();
      g.fillStyle = fg;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, cx, y + 1);
      g.textBaseline = "alphabetic";
    };
    /** Two iron posts from the bottom of a sign down to the roof below it. */
    const posts = (cx: number, from: number, to: number, spread: number) => {
      g.fillStyle = "#2a2c33";
      for (const sx of [-spread, spread]) g.fillRect(cx + sx - ts * 0.04, from, ts * 0.08, to - from);
    };
    const bricks = (bx: number, by: number, bw2: number, bh: number, base: string, line: string) => {
      g.fillStyle = base;
      g.fillRect(bx, by, bw2, bh);
      g.fillStyle = line;
      const rh = ts * 0.22;
      for (let row = 0; row * rh < bh; row++) {
        g.fillRect(bx, by + row * rh, bw2, 1.5);
        for (let col = (row % 2) * 0.5; col * ts * 0.5 < bw2; col++) g.fillRect(bx + col * ts * 0.5, by + row * rh, 1.5, rh);
      }
    };

    if (b.key === "fuel") {
      // a little kiosk with a rounded corner and two pumps with glass globes
      const kx = x + ts * 0.2, kw = ts * 1.7;
      g.fillStyle = "#e9e2cf";
      g.beginPath();
      g.roundRect(kx, ground - ts * 2.3, kw, ts * 2.3, [ts * 0.6, ts * 0.1, 0, 0]);
      g.fill();
      g.fillStyle = "#3d6b4f";
      g.fillRect(kx, ground - ts * 2.35, kw, ts * 0.18);
      g.fillRect(kx, ground - ts * 0.25, kw, ts * 0.25);
      glow(kx + ts * 0.3, ground - ts * 1.7, ts * 1.1, ts * 0.7);
      for (const [i, globe] of [[0, "#e0483a"], [1, "#f2c037"]] as const) {
        // each pump is drawn at 62% of its full size, standing on the ground
        const base = x + ts * (2.3 + i * 1.0), k = 0.62;
        g.save();
        g.translate(base, ground);
        g.scale(k, k);
        g.translate(-base, -ground);
        const px = base;
        g.fillStyle = "#c63d2f";
        g.beginPath();
        g.roundRect(px, ground - ts * 1.6, ts * 0.7, ts * 1.6, [ts * 0.2, ts * 0.2, 0, 0]);
        g.fill();
        g.fillStyle = "#f4efe2";
        g.fillRect(px + ts * 0.12, ground - ts * 1.3, ts * 0.46, ts * 0.42);
        g.fillStyle = "#222";
        g.fillRect(px + ts * 0.18, ground - ts * 1.18, ts * 0.34, ts * 0.05);
        g.fillRect(px + ts * 0.18, ground - ts * 1.06, ts * 0.22, ts * 0.05);
        g.fillStyle = globe;
        g.beginPath();
        g.arc(px + ts * 0.35, ground - ts * 1.85, ts * 0.27, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "rgba(255,255,255,.5)";
        g.beginPath();
        g.arc(px + ts * 0.27, ground - ts * 1.93, ts * 0.08, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "#2a2a2a";
        g.lineWidth = ts * 0.06;
        g.beginPath();
        g.moveTo(px + ts * 0.7, ground - ts * 1.0);
        g.quadraticCurveTo(px + ts * 1.0, ground - ts * 0.4, px + ts * 0.85, ground - ts * 0.15);
        g.stroke();
        g.restore();
      }
      posts(x + ts * 0.2 + kw / 2, ground - ts * 2.9, ground - ts * 2.35, ts * 0.45);
      enamel("FUEL", x + ts * 0.2 + kw / 2, ground - ts * 2.95, "#c63d2f", "#f4efe2");
    } else if (b.key === "market") {
      // a general store with a tall false front, a striped awning and display windows
      g.fillStyle = "#9a6a3e";
      g.fillRect(x + ts * 0.2, ground - ts * 2.6, bw - ts * 0.4, ts * 2.6);
      g.fillStyle = "#7d5330";
      for (let i = 1; i < 8; i++) g.fillRect(x + ts * 0.2, ground - ts * 2.6 + i * ts * 0.33, bw - ts * 0.4, ts * 0.04);
      // stepped false front above the roofline
      g.fillStyle = "#8a5d35";
      g.beginPath();
      g.moveTo(x + ts * 0.2, ground - ts * 2.6);
      g.lineTo(x + ts * 0.2, ground - ts * 3.1);
      g.lineTo(x + bw * 0.3, ground - ts * 3.1);
      g.lineTo(x + bw * 0.3, ground - ts * 3.45);
      g.lineTo(x + bw * 0.7, ground - ts * 3.45);
      g.lineTo(x + bw * 0.7, ground - ts * 3.1);
      g.lineTo(x + bw - ts * 0.2, ground - ts * 3.1);
      g.lineTo(x + bw - ts * 0.2, ground - ts * 2.6);
      g.fill();
      g.fillStyle = "#5e3e22";
      g.fillRect(x + ts * 0.15, ground - ts * 3.15, bw - ts * 0.3, ts * 0.08);
      for (let i = 0; i < 9; i++) {
        g.fillStyle = i % 2 ? "#f4efe2" : "#2f6b4f";
        g.beginPath();
        const ax = x + ts * 0.1 + (i * (bw - ts * 0.2)) / 9, aw = (bw - ts * 0.2) / 9 + 1;
        g.moveTo(ax, ground - ts * 1.95);
        g.lineTo(ax + aw, ground - ts * 1.95);
        g.lineTo(ax + aw, ground - ts * 1.6);
        g.quadraticCurveTo(ax + aw / 2, ground - ts * 1.48, ax, ground - ts * 1.6);
        g.fill();
      }
      glow(x + ts * 0.6, ground - ts * 1.35, ts * 1.3, ts * 0.85);
      glow(x + bw - ts * 1.9, ground - ts * 1.35, ts * 1.3, ts * 0.85);
      g.fillStyle = "#3b2414";
      g.fillRect(x + bw / 2 - ts * 0.5, ground - ts * 1.4, ts * 1.0, ts * 1.4);
      g.fillStyle = "#c9a227";
      g.fillRect(x + bw / 2 + ts * 0.3, ground - ts * 0.75, ts * 0.08, ts * 0.08);
      const crates: [number, string][] = [[0.4, "#ffcf3a"], [bw / ts - 1.2, "#2fd47e"]];
      for (const [cx, col] of crates) {
        g.fillStyle = "#a0703f";
        g.fillRect(x + cx * ts, ground - ts * 0.55, ts * 0.65, ts * 0.55);
        g.fillStyle = col;
        g.fillRect(x + cx * ts + ts * 0.1, ground - ts * 0.66, ts * 0.45, ts * 0.14);
      }
      enamel("MARKET", x + bw / 2, ground - ts * 2.55, "#f4efe2", "#2f4a3a");
    } else if (b.key === "paint") {
      // a small brick shop with a giant brush over the door and a window full of paint cans
      bricks(x + ts * 0.25, ground - ts * 2.4, bw - ts * 0.5, ts * 2.4, "#9b4a3a", "#7c3a2c");
      g.fillStyle = "#5a2a20";
      g.fillRect(x + ts * 0.1, ground - ts * 2.55, bw - ts * 0.2, ts * 0.22);
      glow(x + ts * 0.55, ground - ts * 1.45, ts * 1.55, ts * 0.9);
      ["#e0483a", "#0090f8", "#ffd21f", "#2fcf7a"].forEach((c, i) => {
        g.fillStyle = c;
        g.fillRect(x + ts * (0.65 + i * 0.36), ground - ts * 0.95, ts * 0.28, ts * 0.32);
        g.fillStyle = "#cfcfcf";
        g.fillRect(x + ts * (0.65 + i * 0.36), ground - ts * 0.99, ts * 0.28, ts * 0.06);
      });
      g.fillStyle = "#2b1a12";
      g.fillRect(x + bw - ts * 1.6, ground - ts * 1.4, ts * 0.95, ts * 1.4);
      // the brush
      g.save();
      g.translate(x + bw - ts * 1.1, ground - ts * 1.95);
      g.rotate(-0.5);
      g.fillStyle = "#8a5a2e";
      g.fillRect(-ts * 0.07, -ts * 0.65, ts * 0.14, ts * 0.6);
      g.fillStyle = "#b8bcc4";
      g.fillRect(-ts * 0.14, -ts * 0.08, ts * 0.28, ts * 0.14);
      g.fillStyle = "#e0483a";
      g.beginPath();
      g.roundRect(-ts * 0.16, ts * 0.05, ts * 0.32, ts * 0.32, [0, 0, ts * 0.1, ts * 0.1]);
      g.fill();
      g.restore();
      posts(x + bw / 2, ground - ts * 2.95, ground - ts * 2.55, ts * 0.9);
      enamel("PAINT SHOP", x + bw / 2, ground - ts * 3.05, "#2a2f3a", "#ffd21f", 0.85);
    } else {
      // a 1940s service garage: brick walls, a cream band with green trim, a stepped art-deco crown
      // holding the sign, two roll-up bay doors with a row of windows, and lamps over the doors
      const top = ground - ts * 2.9;
      bricks(x, top, bw, ts * 2.9, "#9a4a32", "#7a3826");
      g.fillStyle = "#efe6cf";
      g.fillRect(x, top, bw, ts * 0.55);
      g.fillStyle = "#2f6b4f";
      g.fillRect(x, top + ts * 0.55, bw, ts * 0.09);
      g.fillRect(x - ts * 0.1, top - ts * 0.08, bw + ts * 0.2, ts * 0.1);
      // stepped crown in the middle
      for (const [w2, h2] of [[ts * 4.2, ts * 0.45], [ts * 2.6, ts * 0.85]] as const) {
        g.fillStyle = "#efe6cf";
        g.fillRect(x + bw / 2 - w2 / 2, top - h2, w2, h2);
        g.fillStyle = "#2f6b4f";
        g.fillRect(x + bw / 2 - w2 / 2 - ts * 0.06, top - h2 - ts * 0.06, w2 + ts * 0.12, ts * 0.08);
      }
      for (const dx of [-1.2, -0.4, 0.4, 1.2]) {
        g.fillStyle = "#2f6b4f";
        g.fillRect(x + bw / 2 + dx * ts - ts * 0.03, top - ts * 0.35, ts * 0.06, ts * 0.3);
      }
      // two roll-up doors
      const doorW = (bw - ts * 1.5) / 3 * 1.35, gap = (bw - doorW * 2) / 3, doorTop = ground - ts * 2.05;
      for (const dx of [x + gap, x + gap * 2 + doorW]) {
        g.fillStyle = "#efe6cf";
        g.fillRect(dx - ts * 0.1, doorTop - ts * 0.1, doorW + ts * 0.2, ts * 2.15);
        g.fillStyle = "#4b6658";
        g.fillRect(dx, doorTop, doorW, ts * 2.05);
        for (let i = 0; i < 8; i++) {
          g.fillStyle = i % 2 ? "#56735f" : "#435d50";
          g.fillRect(dx, doorTop + i * ts * 0.256, doorW, ts * 0.256);
          g.fillStyle = "rgba(0,0,0,.25)";
          g.fillRect(dx, doorTop + (i + 1) * ts * 0.256 - 1.5, doorW, 1.5);
        }
        // a row of four windows near the top
        for (let k = 0; k < 4; k++) glow(dx + doorW * (0.06 + k * 0.235), doorTop + ts * 0.3, doorW * 0.2, ts * 0.3);
        g.fillStyle = "#2b3a32";
        g.fillRect(dx + doorW / 2 - ts * 0.12, ground - ts * 0.25, ts * 0.24, ts * 0.06); // handle
        // gooseneck lamp over the door
        const lx = dx + doorW / 2;
        g.strokeStyle = "#1f2a24";
        g.lineWidth = ts * 0.05;
        g.beginPath();
        g.moveTo(lx, top + ts * 0.62);
        g.quadraticCurveTo(lx, top + ts * 0.85, lx + ts * 0.18, top + ts * 0.85);
        g.stroke();
        g.fillStyle = "#1f2a24";
        g.beginPath();
        g.moveTo(lx + ts * 0.02, top + ts * 0.98);
        g.lineTo(lx + ts * 0.34, top + ts * 0.98);
        g.lineTo(lx + ts * 0.18, top + ts * 0.82);
        g.fill();
        g.fillStyle = night > 0.2 ? "#ffe9a8" : "#c9c2a8";
        g.fillRect(lx + ts * 0.1, top + ts * 0.97, ts * 0.16, ts * 0.05);
      }
      // a stack of tyres on the left and oil cans on the right
      for (let i = 0; i < 3; i++) {
        g.fillStyle = "#1b1d23";
        g.beginPath();
        g.ellipse(x + gap / 2, ground - ts * (0.12 + i * 0.22), gap * 0.42, ts * 0.12, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#3a3e48";
        g.beginPath();
        g.ellipse(x + gap / 2, ground - ts * (0.16 + i * 0.22), gap * 0.18, ts * 0.05, 0, 0, Math.PI * 2);
        g.fill();
      }
      ["#c63d2f", "#f2c037"].forEach((c, i) => {
        g.fillStyle = c;
        g.fillRect(x + bw - gap * 0.85 + i * gap * 0.38, ground - ts * 0.42, gap * 0.32, ts * 0.42);
        g.fillStyle = "rgba(0,0,0,.3)";
        g.fillRect(x + bw - gap * 0.85 + i * gap * 0.38, ground - ts * 0.3, gap * 0.32, ts * 0.05);
      });
      enamel("GARAGE", x + bw / 2, top - ts * 0.42, "#2f6b4f", "#f4efe2", 1.05);
    }
  }

  // ---------------------------------------------------------------- darkness: depth, night, and the lights that cut through it

  private darkness(game: Game, camX: number, camY: number, cx: number, cy: number) {
    const { dg, ts, w, h } = this;
    const night = game.nightness * 0.62;
    const dim = game.led ? LED.dark : 1;
    if (night <= 0 && SURF * ts - camY >= h) return;
    dg.setTransform(this.dpr / 2, 0, 0, this.dpr / 2, 0, 0);
    dg.globalCompositeOperation = "source-over";
    dg.clearRect(0, 0, w, h);
    // a vertical gradient: night above ground, depth below it (the darker of the two wins)
    const y0 = (SURF - 8) * ts - camY, y1 = (SURF + 300) * ts - camY;
    const gr = dg.createLinearGradient(0, y0, 0, y1);
    const at = (row: number) => ((SURF + row) * ts - camY - y0) / (y1 - y0);
    gr.addColorStop(0, `rgba(3,4,12,${night})`);
    for (const [row, a] of DARK_STOPS) gr.addColorStop(clamp(at(row), 0, 1), `rgba(3,4,12,${Math.max(night, a * dim)})`);
    dg.fillStyle = gr;
    dg.fillRect(0, 0, w, h);
    dg.globalCompositeOperation = "destination-out";
    const light = (x: number, y: number, r: number, a: number) => {
      const lg = dg.createRadialGradient(x, y, 0, x, y, r);
      lg.addColorStop(0, `rgba(0,0,0,${a})`);
      lg.addColorStop(0.55, `rgba(0,0,0,${a * 0.75})`);
      lg.addColorStop(1, "rgba(0,0,0,0)");
      dg.fillStyle = lg;
      dg.fillRect(x - r, y - r, r * 2, r * 2);
    };
    const reach = game.led ? LED.light : 1;
    light(cx, cy, ts * 2.6 * reach, 1);
    const [ax, ay] = DIRS[game.dir];
    light(cx + ax * 1.6 * ts * reach, cy + ay * 1.6 * ts * reach, ts * 4.8 * reach, 0.95);
    if (game.nightness > 0) {
      // the shops light up the platform at night
      for (const b of BUILDINGS) light(((b.c0 + b.c1 + 1) / 2) * ts - camX, SURF * ts - camY - ts, ts * 3.2, 0.7 * game.nightness);
    }
    // scale the half-size layer up smoothly (the rest of the game is drawn as crisp pixels)
    this.g.imageSmoothingEnabled = true;
    this.g.drawImage(this.dark, 0, 0, w, h);
    this.g.imageSmoothingEnabled = false;
  }
}
