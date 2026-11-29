// Draws the world, the shops, the tank, particles and the underground darkness.
import { drawTank } from "./tank";
import { DIRS, type Dir, type Game } from "./game";
import { crackTex, grassTex, materialTex, oreTex, wallTex } from "./textures";
import { AIR, BUILDINGS, DIRT, H, ORE0, SURF, W, materialAt, type Building } from "./world";
import { clamp } from "./util";
import { settings } from "./settings";

const variant = (c: number, r: number) => ((Math.imul(c, 73856093) ^ Math.imul(r, 19349663)) >>> 0) & 3;
const ANGLE: Record<Dir, number> = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };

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
    this.resize();
  }

  private resize() {
    this.dpr = Math.min(devicePixelRatio || 1, 2);
    this.w = innerWidth;
    this.h = innerHeight;
    for (const c of [this.canvas, this.dark]) {
      c.width = Math.round(this.w * this.dpr);
      c.height = Math.round(this.h * this.dpr);
    }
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
    // camera follows the cart smoothly, clamped to the world
    const tx = clamp(game.cx * ts - w / 2, 0, Math.max(0, W * ts - w));
    const ty = clamp(game.cy * ts - h / 2, -2 * ts, H * ts - h);
    const k = this.camReady ? 1 - Math.exp(-dt * 9) : 1;
    this.camX += (tx - this.camX) * k;
    this.camY += (ty - this.camY) * k;
    this.camReady = true;
    const camX = Math.round(W * ts < w ? -(w - W * ts) / 2 : this.camX);
    const camY = Math.round(this.camY);

    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    this.sky(camX, camY, game.time);
    this.tiles(game, camX, camY);
    for (const b of BUILDINGS) this.building(b, b.c0 * ts - camX, SURF * ts - camY);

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
    // turn smoothly towards the new direction; turning around left/right is an instant flip
    const target = ANGLE[game.dir];
    let diff = Math.atan2(Math.sin(target - this.angle), Math.cos(target - this.angle));
    if (Math.abs(Math.abs(diff) - Math.PI) < 0.01 && Math.abs(Math.sin(this.angle)) < 0.01) {
      this.angle = target;
      diff = 0;
    }
    this.angle += diff * (1 - Math.exp(-dt * 16));
    if (!game.stranded || game.hull > 0) {
      drawTank(g, cx, cy, ts, {
        ...game.levels, angle: this.angle, spin: game.spin, track: game.track,
        fill: game.carried / game.cargoCap, fillColors: game.cargoColors(),
        fuel: game.fuel / game.tank,
      });
    }

    this.darkness(game, camY, cx, cy);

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

  private sky(camX: number, camY: number, t: number) {
    const { g, w, h, ts } = this;
    const horizon = SURF * ts - camY;
    if (horizon <= 0) return; // fully underground: the tiles cover everything
    const gr = g.createLinearGradient(0, horizon - 6 * ts, 0, horizon);
    gr.addColorStop(0, "#5aa8f0");
    gr.addColorStop(1, "#cfe8ff");
    g.fillStyle = gr;
    g.fillRect(0, 0, w, Math.min(h, horizon + 1));
    // sun and drifting clouds
    g.fillStyle = "#fff4c2";
    g.beginPath();
    g.arc(w * 0.82 - camX * 0.05, horizon - 4.6 * ts, ts * 0.7, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(255,255,255,.85)";
    for (let i = 0; i < 5; i++) {
      const x = ((i * 420 + t * 8 - camX * 0.15) % (w + 400)) - 200;
      const y = horizon - (3.4 + (i % 3) * 0.9) * ts;
      for (const [dx, dy, r] of [[0, 0, 0.55], [0.5, -0.2, 0.7], [1.1, 0, 0.5]]) {
        g.beginPath();
        g.arc(x + dx * ts, y + dy * ts, r * ts, 0, Math.PI * 2);
        g.fill();
      }
    }
    // two layers of hills, moving slower than the ground (parallax)
    const hills = (speed: number, amp: number, base: number, col: string) => {
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(0, horizon);
      for (let x = 0; x <= w; x += 8) {
        const wx = x + camX * speed;
        g.lineTo(x, horizon - base * ts - Math.sin(wx / 230) * amp * ts - Math.sin(wx / 97) * amp * 0.4 * ts);
      }
      g.lineTo(w, horizon);
      g.fill();
    };
    hills(0.2, 0.9, 1.6, "#8cc7a0");
    hills(0.45, 0.6, 0.8, "#5fa86e");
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
        const p = game.cracks.get(r * W + c);
        if (p) g.drawImage(crackTex(Math.min(4, 1 + Math.floor(p * 4))), sx, sy, ts, ts);
      }
    }
  }

  private building(b: Building, x: number, ground: number) {
    const { g, ts } = this;
    const bw = (b.c1 - b.c0 + 1) * ts;
    if (x > this.w || x + bw < 0 || ground < 0) return;
    const sign = (text: string, cx: number, y: number, bg: string, fg = "#fff") => {
      g.font = `800 ${Math.round(ts * 0.34)}px system-ui, sans-serif`;
      const tw = g.measureText(text).width + ts * 0.5;
      g.fillStyle = bg;
      g.beginPath();
      g.roundRect(cx - tw / 2, y - ts * 0.3, tw, ts * 0.6, ts * 0.1);
      g.fill();
      g.fillStyle = fg;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, cx, y + 1);
      g.textBaseline = "alphabetic";
    };
    if (b.key === "fuel") {
      // canopy on two posts with a pump underneath
      g.fillStyle = "#cfd3da";
      g.fillRect(x + ts * 0.4, ground - ts * 2.5, ts * 0.18, ts * 2.5);
      g.fillRect(x + bw - ts * 0.58, ground - ts * 2.5, ts * 0.18, ts * 2.5);
      g.fillStyle = "#e0483a";
      g.fillRect(x, ground - ts * 2.9, bw, ts * 0.45);
      g.fillStyle = "#fff";
      g.fillRect(x, ground - ts * 2.5, bw, ts * 0.08);
      const px = x + bw / 2 - ts * 0.45;
      g.fillStyle = "#e0483a";
      g.beginPath();
      g.roundRect(px, ground - ts * 1.5, ts * 0.9, ts * 1.5, ts * 0.1);
      g.fill();
      g.fillStyle = "#1c2230";
      g.fillRect(px + ts * 0.15, ground - ts * 1.3, ts * 0.6, ts * 0.38);
      g.fillStyle = "#7dff9a";
      g.fillRect(px + ts * 0.22, ground - ts * 1.2, ts * 0.3, ts * 0.08);
      g.strokeStyle = "#1c2230";
      g.lineWidth = ts * 0.07;
      g.beginPath();
      g.moveTo(px + ts * 0.9, ground - ts * 0.9);
      g.quadraticCurveTo(px + ts * 1.4, ground - ts * 0.6, px + ts * 1.15, ground - ts * 0.25);
      g.stroke();
      sign("FUEL", x + bw / 2, ground - ts * 3.3, "#1c2230", "#FFD21F");
    } else if (b.key === "market") {
      // wooden shed with a striped awning and crates of ore
      g.fillStyle = "#8a5a35";
      g.fillRect(x + ts * 0.2, ground - ts * 2.3, bw - ts * 0.4, ts * 2.3);
      g.fillStyle = "#6b4426";
      for (let i = 1; i < 6; i++) g.fillRect(x + ts * 0.2, ground - ts * 2.3 + i * ts * 0.38, bw - ts * 0.4, ts * 0.04);
      g.fillStyle = "#5b3a22";
      g.beginPath();
      g.moveTo(x, ground - ts * 2.3);
      g.lineTo(x + bw / 2, ground - ts * 3.2);
      g.lineTo(x + bw, ground - ts * 2.3);
      g.fill();
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? "#fff" : "#e0483a";
        g.fillRect(x + ts * 0.1 + (i * (bw - ts * 0.2)) / 8, ground - ts * 1.75, (bw - ts * 0.2) / 8 + 1, ts * 0.35);
      }
      g.fillStyle = "#2a1a10";
      g.fillRect(x + bw / 2 - ts * 0.6, ground - ts * 1.3, ts * 1.2, ts * 1.3);
      const crates: [number, string][] = [[0.5, "#ffcf3a"], [1.35, "#d9773a"], [bw / ts - 1.3, "#2fd47e"]];
      for (const [cx, col] of crates) {
        g.fillStyle = "#a0703f";
        g.fillRect(x + cx * ts, ground - ts * 0.7, ts * 0.75, ts * 0.7);
        g.fillStyle = col;
        g.fillRect(x + cx * ts + ts * 0.12, ground - ts * 0.82, ts * 0.5, ts * 0.18);
      }
      sign("ORE MARKET", x + bw / 2, ground - ts * 2.6, "#FFD21F", "#2a1a10");
    } else {
      // garage with an open roll-up door
      g.fillStyle = "#3a4560";
      g.fillRect(x, ground - ts * 3.2, bw, ts * 3.2);
      g.fillStyle = "#2c3550";
      g.fillRect(x - ts * 0.15, ground - ts * 3.45, bw + ts * 0.3, ts * 0.3);
      const dx = x + ts * 1.4, dw = bw - ts * 2.8;
      g.fillStyle = "#151925";
      g.fillRect(dx, ground - ts * 2.2, dw, ts * 2.2);
      g.fillStyle = "#8a94a8";
      for (let i = 0; i < 3; i++) g.fillRect(dx, ground - ts * 2.2 + i * ts * 0.14, dw, ts * 0.08);
      g.fillStyle = "#FFD21F";
      for (let i = 0; i < 6; i++) {
        g.beginPath();
        g.moveTo(dx + (i * dw) / 6, ground - ts * 0.12);
        g.lineTo(dx + ((i + 0.5) * dw) / 6, ground - ts * 0.12);
        g.lineTo(dx + ((i + 0.3) * dw) / 6, ground);
        g.lineTo(dx + ((i - 0.2) * dw) / 6, ground);
        g.fill();
      }
      sign("GARAGE", x + bw / 2, ground - ts * 2.7, "#0090F8");
      sign("[DSC] MINER", x + bw / 2, ground - ts * 3.85, "#10121c", "#FFD21F");
    }
  }

  private darkness(game: Game, camY: number, cx: number, cy: number) {
    const { dg, ts, w, h } = this;
    const top = (SURF + 1) * ts - camY;
    if (top >= h) return;
    dg.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    dg.globalCompositeOperation = "source-over";
    dg.clearRect(0, 0, w, h);
    // the deeper the row, the darker; about 40 rows down it is nearly pitch black
    const gr = dg.createLinearGradient(0, top, 0, (SURF + 40) * ts - camY);
    gr.addColorStop(0, "rgba(3,4,10,0)");
    gr.addColorStop(1, "rgba(3,4,10,0.95)");
    dg.fillStyle = gr;
    dg.fillRect(0, Math.max(0, top), w, h);
    dg.globalCompositeOperation = "destination-out";
    const light = (x: number, y: number, r: number, a: number) => {
      const lg = dg.createRadialGradient(x, y, 0, x, y, r);
      lg.addColorStop(0, `rgba(0,0,0,${a})`);
      lg.addColorStop(0.55, `rgba(0,0,0,${a * 0.75})`);
      lg.addColorStop(1, "rgba(0,0,0,0)");
      dg.fillStyle = lg;
      dg.fillRect(x - r, y - r, r * 2, r * 2);
    };
    light(cx, cy, ts * 2.6, 1);
    const [ax, ay] = DIRS[game.dir];
    light(cx + ax * 1.6 * ts, cy + ay * 1.6 * ts, ts * 4.8, 0.95);
    this.g.drawImage(this.dark, 0, 0, w, h);
  }
}
