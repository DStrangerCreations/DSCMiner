// Draws the world, the shops, the tank, particles, day and night, and the underground darkness.
import { DAY, LED, SCANNER, WORM } from "./config";
import { ITEMS } from "./items";
import { drawSky } from "./sky";
import { drawTank } from "./tank";
import { DIRS, type Dir, type Game } from "./game";
import { crackTex, fossilTex, gasTex, grassTex, lavaTex, materialTex, oreTex, supportTex, wallTex } from "./textures";
import { lookOf } from "./residents";
import { AIR, BUILDINGS, DIRT, FOSSIL, GAS, H, LAVA, LAVA_FLOOR, PAD0, PAD1, SUPPORT, SURF, W, isOre, itemOf, materialAt, type Building } from "./world";
import { clamp } from "./util";
import { settings } from "./settings";

const variant = (c: number, r: number) => ((Math.imul(c, 73856093) ^ Math.imul(r, 19349663)) >>> 0) & 3;
const ANGLE: Record<Dir, number> = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };
const VINTAGE = "Georgia, 'Times New Roman', serif";

/** Darkness by depth (rows below the surface): a little at 100 m, nearly black below 2000 m. */
const DARK_STOPS: [number, number][] = [[0, 0], [6, 0.12], [20, 0.35], [100, 0.68], [200, 0.82], [400, 0.9], [600, 0.95]];


/** The Shadow skin: every part of the tank near-black (drawn see-through). */
export const SHADOW_PAINT = { hull: "#16161c", turret: "#1c1c24", drill: "#24242c", tracks: "#0b0b0e", drums: "#1a1a20", hopper: "#141418" };

export class Renderer {
  private g: CanvasRenderingContext2D;
  private dark = document.createElement("canvas");
  private dg: CanvasRenderingContext2D;
  ts = 48;
  private baseTs = 48;
  /** Width of the view being drawn (half the screen when it is split), and the full screen size. */
  private w = 0;
  private h = 0;
  private fullW = 0;
  private dpr = 1;
  /** One camera per view: the second is only used while the screen is split. */
  private cams = [{ x: 0, y: 0, ready: false }, { x: 0, y: 0, ready: false }];
  /** Two players far apart: each gets half the screen. */
  split = false;
  /** Lava on screen this frame (screen pixels): it glows through the darkness. */
  private lava: [number, number][] = [];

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
    this.w = this.fullW = innerWidth;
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

  /**
   * Draws the game. `follow` lists the tanks this screen keeps in view: one, or both players of local
   * co-op. Two players share the screen while they are close; once they drive apart it splits in two.
   */
  draw(game: Game, dt: number, follow: number[] = [game.me]) {
    this.frameDt = Math.min(0.1, dt);
    // tile size from the zoom setting, rounded to whole pixels so the pixel art stays sharp
    const ts = Math.max(16, Math.round(this.baseTs * settings.zoom));
    if (ts !== this.ts) {
      // keep the cameras on the same spot when zooming
      for (const c of this.cams) {
        c.x *= ts / this.ts;
        c.y *= ts / this.ts;
      }
      this.ts = ts;
    }
    // turn every tank smoothly towards its new direction; turning around is an instant flip
    for (const t of game.players) {
      const target = ANGLE[t.dir];
      const diff = Math.atan2(Math.sin(target - t.angle), Math.cos(target - t.angle));
      t.angle = Math.abs(Math.abs(diff) - Math.PI) < 0.01 ? target : t.angle + diff * (1 - Math.exp(-dt * 16));
    }
    const pos = (i: number) => game.as(i, () => [game.cx, game.cy]);
    const W0 = this.fullW, H0 = this.h;
    let views: { x: number; w: number; tanks: number[]; cam: number }[] = [{ x: 0, w: W0, tanks: follow, cam: 0 }];
    if (follow.length > 1) {
      const [a, b] = follow.map(pos);
      // a little slack so the screen doesn't flick between split and shared at the edge
      const f = this.split ? 0.5 : 0.62;
      this.split = Math.abs(a[0] - b[0]) * ts > W0 * f || Math.abs(a[1] - b[1]) * ts > H0 * f;
      if (this.split) {
        const [left, right] = a[0] <= b[0] ? follow : [follow[1], follow[0]];
        if (!this.cams[1].ready) Object.assign(this.cams[1], this.cams[0]);
        views = [{ x: 0, w: Math.floor(W0 / 2), tanks: [left], cam: 0 }, { x: Math.floor(W0 / 2), w: W0 - Math.floor(W0 / 2), tanks: [right], cam: 1 }];
      } else this.cams[1].ready = false;
    } else this.split = false;

    const g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    for (const v of views) {
      // the camera looks at the middle of its tanks, smoothly, clamped to the world
      const ps = v.tanks.map(pos);
      const mx = ps.reduce((s, p) => s + p[0], 0) / ps.length, my = ps.reduce((s, p) => s + p[1], 0) / ps.length;
      const cam = this.cams[v.cam];
      const tx = clamp(mx * ts - v.w / 2, 0, Math.max(0, W * ts - v.w));
      const ty = clamp(my * ts - H0 / 2, -3 * ts, (H - LAVA_FLOOR + 2) * ts - H0);
      const k = cam.ready ? 1 - Math.exp(-dt * 9) : 1;
      cam.x += (tx - cam.x) * k;
      cam.y += (ty - cam.y) * k;
      cam.ready = true;
      g.save();
      g.beginPath();
      g.rect(v.x, 0, v.w, H0);
      g.clip();
      g.translate(v.x, 0);
      this.w = v.w;
      this.view(game, Math.round(W * ts < v.w ? -(v.w - W * ts) / 2 : cam.x), Math.round(cam.y), views.length > 1 || game.players.length > 1);
      g.restore();
    }
    this.w = W0;
    if (views.length > 1) {
      // the line between the two halves
      g.fillStyle = "rgba(0,0,0,.7)";
      g.fillRect(views[1].x - 2, 0, 4, H0);
      g.fillStyle = "rgba(255,210,31,.5)";
      g.fillRect(views[1].x - 0.5, 0, 1, H0);
    }
  }

  /** One view of the world from camera position (camX, camY); `tags` shows P1 / P2 over the tanks. */
  private view(game: Game, camX: number, camY: number, tags: boolean) {
    const { g, ts } = this;
    this.sky(game, camX, camY);
    this.tiles(game, camX, camY);
    for (const b of BUILDINGS) this.building(b, b.c0 * ts - camX, SURF * ts - camY, game.nightness);
    for (const c of game.crates) this.crate(c.c * ts - camX, c.r * ts - camY, !!c.money, game.time);
    this.townsfolk(game, camX, camY);
    if (game.lost && game.lost.carriedBy === null) this.lostMiner(game, camX, camY);
    game.beacons.forEach(([bc, br]) => this.beacon(bc * ts - camX, br * ts - camY, game.time));

    for (const p of game.particles) {
      g.globalAlpha = clamp(p.life / p.max, 0, 1);
      g.fillStyle = p.color;
      const s = Math.max(2, p.size * ts);
      g.fillRect(p.x * ts - camX - s / 2, p.y * ts - camY - s / 2, s, s);
    }
    g.globalAlpha = 1;

    const spots: [number, number, Dir][] = [];
    const at = (i: number) => game.as(i, () => [game.cx * ts - camX, game.cy * ts - camY]);
    game.players.forEach((t) => {
      if (t.towedBy === null || !game.players[t.towedBy]) return;
      const [ax, ay] = at(game.players.indexOf(t)), [bx, by] = at(t.towedBy);
      // a sagging steel cable
      g.strokeStyle = "#1b1d23";
      g.lineWidth = Math.max(2, ts * 0.07);
      g.beginPath();
      g.moveTo(ax, ay);
      g.quadraticCurveTo((ax + bx) / 2, (ay + by) / 2 + ts * 0.25, bx, by);
      g.stroke();
      g.strokeStyle = "#8a8f99";
      g.lineWidth = Math.max(1, ts * 0.025);
      g.stroke();
    });
    game.players.forEach((t, i) => game.as(i, () => {
      const shake = t.shake * 1.5;
      const cx = game.cx * ts - camX + (Math.random() - 0.5) * shake;
      const cy = game.cy * ts - camY + (Math.random() - 0.5) * shake;
      spots.push([cx, cy, t.dir]);
      if (t.stranded && t.hull <= 0) return;
      // the Shadow skin: a black, see-through tank and mole
      if (game.shadow) g.globalAlpha = 0.62;
      drawTank(g, cx, cy, ts, {
        ...game.levels, angle: t.angle, spin: t.spin, track: t.track,
        // underground you look down on the tank; on the surface you see it from the side
        top: game.underground, paint: game.shadow ? SHADOW_PAINT : t.paint, sticker: game.shadow ? null : t.sticker,
        fill: game.carried / game.cargoCap, fillColors: game.cargoColors(),
        fuel: game.fuel / game.tank,
      });
      if (game.mole) this.mole(game, i, cx, cy, game.underground);
      g.globalAlpha = 1;
      if (game.crown) this.tankCrown(t.angle, cx, cy, game.underground);
      if (game.lost?.carriedBy === i) {
        const [dc, dr] = DIRS[t.dir], mx = cx - dc * ts * 1.0, my = cy - dr * ts * 1.0;
        g.strokeStyle = "#2a2d35";
        g.lineWidth = Math.max(1.5, ts * 0.04);
        g.beginPath();
        g.moveTo(cx - dc * ts * 0.4, cy - dr * ts * 0.4);
        g.lineTo(mx, my - ts * 0.3);
        g.stroke();
        this.person(mx, my + ts * 0.42, ts * 0.8, game.lost.look, "hang", game.time, dc < 0 ? -1 : 1);
      }
    }));

    this.darkness(game, camX, camY, spots);
    // the mole's nose: an arrow towards what it smells
    if (game.mole) game.players.forEach((t, i) => { if (!t.remote || game.players.length === 1) this.sniffArrow(game, i, camX, camY); });
    game.players.forEach((t, i) => { if (t.scanTime > 0 && !t.remote) this.scan(game, i, camX, camY); });
    if (game.glint) this.glint(game, camX, camY);
    if (game.worm) this.worm(game, camX, camY);

    if (tags) {
      // P1 / P2 over each tank, so you can tell them apart
      g.font = `900 ${Math.round(ts * 0.26)}px system-ui, sans-serif`;
      g.textAlign = "center";
      spots.forEach(([x, y], i) => {
        const label = `P${i + 1}`, tw = g.measureText(label).width + ts * 0.2, th = ts * 0.32, ty = y - ts * 0.85;
        g.fillStyle = i ? "#ffd21f" : "#0090f8";
        g.beginPath();
        g.roundRect(x - tw / 2, ty - th / 2, tw, th, th / 3);
        g.fill();
        g.fillStyle = i ? "#1a1300" : "#fff";
        g.textBaseline = "middle";
        g.fillText(label, x, ty + 1);
        g.textBaseline = "alphabetic";
      });
    }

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
    this.lava = [];
    const frame = Math.floor(game.time * 2.5) % 4;
    for (let r = r0; r <= r1; r++) {
      const mat = materialAt(r);
      for (let c = c0; c <= c1; c++) {
        const t = world.get(c, r);
        const sx = c * ts - camX, sy = r * ts - camY, v = variant(c, r);
        if (t === AIR) {
          if (r >= SURF) g.drawImage(wallTex(mat, v), sx, sy, ts, ts);
          continue;
        }
        if (t === LAVA) {
          g.drawImage(lavaTex((frame + v) % 4), sx, sy, ts, ts);
          if (this.lava.length < 48) this.lava.push([sx + ts / 2, sy + ts / 2]);
          continue;
        }
        if (t === SUPPORT) {
          g.drawImage(wallTex(mat, v), sx, sy, ts, ts);
          g.drawImage(supportTex(), sx, sy, ts, ts);
          continue;
        }
        g.drawImage(isOre(t) ? oreTex(t, mat, v) : t === GAS ? gasTex(mat, v) : t === FOSSIL ? fossilTex(mat, v) : materialTex(t, v), sx, sy, ts, ts);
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

  /**
   * The scanner pulse of tank i: a sonar ring, and the ores, gems, gas pockets and lava within reach
   * drawn on top of the darkness with a coloured edge, fading out at the end.
   */
  private scan(game: Game, i: number, camX: number, camY: number) {
    const { g, ts } = this;
    const t = game.players[i];
    const [cx, cy] = game.as(i, () => [game.cx, game.cy]);
    const elapsed = SCANNER.duration - t.scanTime, fade = Math.min(1, t.scanTime);
    const R = SCANNER.radius, x0 = cx * ts - camX, y0 = cy * ts - camY;
    // the sonar ring sweeps out in the first moments
    const ring = Math.min(1, elapsed / 0.7);
    if (elapsed < 1.2) {
      g.strokeStyle = `rgba(63,214,196,${0.8 * (1 - elapsed / 1.2)})`;
      g.lineWidth = Math.max(2, ts * 0.08);
      g.beginPath();
      g.arc(x0, y0, ring * R * ts, 0, Math.PI * 2);
      g.stroke();
    }
    const reach = ring * R, frame = Math.floor(game.time * 2.5) % 4;
    for (let r = Math.floor(cy - R); r <= cy + R; r++) {
      for (let c = Math.floor(cx - R); c <= cx + R; c++) {
        if (Math.hypot(c + 0.5 - cx, r + 0.5 - cy) > reach) continue;
        const tile = game.world.get(c, r);
        if (!isOre(tile) && tile !== GAS && tile !== LAVA && tile !== FOSSIL) continue;
        const sx = c * ts - camX, sy = r * ts - camY;
        if (sx < -ts || sy < -ts || sx > this.w || sy > this.h) continue;
        const v = ((Math.imul(c, 73856093) ^ Math.imul(r, 19349663)) >>> 0) & 3, mat = materialAt(r);
        const color = tile === GAS ? "#8fe36b" : tile === LAVA ? "#ff6a2a" : tile === FOSSIL ? "#e6d6b0" : ITEMS[itemOf(tile)!].color;
        g.globalAlpha = 0.9 * fade;
        g.drawImage(tile === LAVA ? lavaTex(frame) : tile === GAS ? gasTex(mat, v) : tile === FOSSIL ? fossilTex(mat, v) : oreTex(tile, mat, v), sx, sy, ts, ts);
        g.globalAlpha = fade;
        g.strokeStyle = color;
        g.lineWidth = Math.max(2, ts * 0.06);
        g.strokeRect(sx + 1, sy + 1, ts - 2, ts - 2);
        if (tile === GAS) {
          // a warning mark on gas pockets
          g.fillStyle = "#8fe36b";
          g.font = `900 ${Math.round(ts * 0.42)}px system-ui`;
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillText("!", sx + ts / 2, sy + ts / 2 + 1);
          g.textBaseline = "alphabetic";
        }
      }
    }
    g.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- people and the mole

  /** Where each resident walks on the platform (tiles), where they're heading, and how long they stand still. */
  private folk: { x: number; to: number; wait: number; face: number }[] = [];
  /** What each tank's mole smells, refreshed a few times a second. */
  private sniffs: ({ c: number; r: number; kind: string } | null)[] = [];
  private sniffAt = 0;

  /**
   * A miner, standing with their feet at (x, feet) and `h` tall: boots, overalls over a shirt, a face (sometimes a
   * beard) and a hard hat with a lamp. Poses: walking, standing, waving (both arms when trapped) or hanging on a cable.
   */
  private person(x: number, feet: number, h: number, look: number, pose: "walk" | "stand" | "wave" | "sos" | "hang", t: number, face: number) {
    const g = this.g, L = lookOf(look), u = h;
    g.save();
    g.translate(x, feet);
    g.scale(face, 1);
    g.lineCap = "round";
    const swing = pose === "walk" ? Math.sin(t * 9) * 0.45 : pose === "hang" ? Math.sin(t * 4) * 0.25 : 0;
    // legs and boots
    for (const [side, a] of [[-1, swing], [1, -swing]] as const) {
      g.save();
      g.translate(side * u * 0.07, -u * 0.38);
      g.rotate(a);
      g.fillStyle = L.overalls;
      g.fillRect(-u * 0.055, 0, u * 0.11, u * 0.3);
      g.fillStyle = "#2a2420";
      g.beginPath();
      g.roundRect(-u * 0.065, u * 0.28, u * 0.15, u * 0.09, [u * 0.02, u * 0.05, u * 0.02, u * 0.02]);
      g.fill();
      g.restore();
    }
    // the body: shirt, then the overall bib with straps and a pocket
    g.fillStyle = L.shirt;
    g.beginPath();
    g.roundRect(-u * 0.15, -u * 0.72, u * 0.3, u * 0.38, u * 0.08);
    g.fill();
    g.fillStyle = L.overalls;
    g.beginPath();
    g.roundRect(-u * 0.14, -u * 0.58, u * 0.28, u * 0.24, [u * 0.03, u * 0.03, u * 0.06, u * 0.06]);
    g.fill();
    g.strokeStyle = L.overalls;
    g.lineWidth = u * 0.035;
    g.beginPath();
    g.moveTo(-u * 0.1, -u * 0.58); g.lineTo(-u * 0.08, -u * 0.71);
    g.moveTo(u * 0.1, -u * 0.58); g.lineTo(u * 0.08, -u * 0.71);
    g.stroke();
    g.fillStyle = "#ffd21f";
    g.fillRect(-u * 0.1, -u * 0.56, u * 0.03, u * 0.03);
    g.fillRect(u * 0.07, -u * 0.56, u * 0.03, u * 0.03);
    // arms
    const arm = (side: number, angle: number) => {
      g.save();
      g.translate(side * u * 0.14, -u * 0.68);
      g.rotate(angle);
      g.strokeStyle = L.shirt;
      g.lineWidth = u * 0.075;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, u * 0.25);
      g.stroke();
      g.fillStyle = L.skin;
      g.beginPath();
      g.arc(0, u * 0.27, u * 0.045, 0, Math.PI * 2);
      g.fill();
      g.restore();
    };
    if (pose === "sos") {
      const w = Math.sin(t * 10) * 0.35;
      arm(-1, Math.PI - 0.35 + w);
      arm(1, -Math.PI + 0.35 - w);
    } else if (pose === "wave") {
      arm(-1, -swing * 0.6 + 0.1);
      arm(1, -Math.PI + 0.5 + Math.sin(t * 10) * 0.4);
    } else if (pose === "hang") {
      arm(-1, Math.PI - 0.15);
      arm(1, -Math.PI + 0.15);
    } else {
      arm(-1, -swing * 0.8 + 0.12);
      arm(1, swing * 0.8 - 0.12);
    }
    // head: face, eyes, a smile (or a worried mouth when trapped), and maybe a beard
    g.fillStyle = L.skin;
    g.beginPath();
    g.arc(0, -u * 0.82, u * 0.12, 0, Math.PI * 2);
    g.fill();
    if (L.beard) {
      g.fillStyle = "#6b4a2e";
      g.beginPath();
      g.arc(0, -u * 0.8, u * 0.11, 0.15 * Math.PI, 0.85 * Math.PI);
      g.fill();
    }
    g.fillStyle = "#1b1d23";
    g.beginPath();
    g.arc(u * 0.045, -u * 0.84, u * 0.016, 0, Math.PI * 2);
    g.arc(-u * 0.025, -u * 0.84, u * 0.016, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#7a3b2a";
    g.lineWidth = u * 0.016;
    g.beginPath();
    if (pose === "sos") g.arc(u * 0.01, -u * 0.74, u * 0.03, Math.PI * 1.1, Math.PI * 1.9);
    else g.arc(u * 0.01, -u * 0.79, u * 0.035, 0.15 * Math.PI, 0.85 * Math.PI);
    g.stroke();
    // hard hat with a brim and a lamp
    g.fillStyle = L.helmet;
    g.beginPath();
    g.arc(0, -u * 0.86, u * 0.13, Math.PI, 0);
    g.fill();
    g.fillRect(-u * 0.17, -u * 0.87, u * 0.34, u * 0.035);
    g.fillStyle = "rgba(0,0,0,.2)";
    g.fillRect(-u * 0.13, -u * 0.9, u * 0.26, u * 0.02);
    g.fillStyle = "#fff3b0";
    g.beginPath();
    g.arc(u * 0.1, -u * 0.93, u * 0.035, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  /** The rescued miners, strolling around the platform in town; they wave and show their name when you come close. */
  private townsfolk(game: Game, camX: number, camY: number) {
    const { ts } = this, folk = game.residents;
    if (!folk.length) return;
    const ground = SURF * ts - camY;
    if (ground < -ts * 2 || ground > this.h + ts * 2) return;
    while (this.folk.length < folk.length) {
      const x = PAD0 + 1 + Math.random() * (PAD1 - PAD0 - 2);
      this.folk.push({ x, to: x, wait: Math.random() * 3, face: 1 });
    }
    const dt = this.frameDt;
    const tanks = game.players.map((_, i) => game.as(i, () => [game.cx, game.cy]));
    folk.forEach((r, i) => {
      const f = this.folk[i];
      const near = tanks.some(([tx, ty]) => Math.abs(tx - f.x) < 2.2 && ty < SURF + 0.5);
      if (!near) {
        if (f.wait > 0) f.wait -= dt;
        else if (Math.abs(f.to - f.x) < 0.05) { f.to = PAD0 + 1 + Math.random() * (PAD1 - PAD0 - 2); f.wait = 1 + Math.random() * 4; }
        else { const step = Math.sign(f.to - f.x) * Math.min(Math.abs(f.to - f.x), dt * 0.9); f.x += step; f.face = Math.sign(step) || f.face; }
      } else {
        // turn to the tank and wave
        const tx = tanks.find(([x2, y2]) => Math.abs(x2 - f.x) < 2.2 && y2 < SURF + 0.5)![0];
        f.face = tx > f.x ? 1 : -1;
      }
      const x = f.x * ts - camX;
      if (x < -ts || x > this.w + ts) return;
      const walking = !near && f.wait <= 0 && Math.abs(f.to - f.x) > 0.05;
      this.person(x, ground, ts * 0.85, r.look, near ? "wave" : walking ? "walk" : "stand", game.time + i * 1.7, f.face);
      if (near) {
        const g = this.g;
        g.font = `700 ${Math.round(ts * 0.2)}px system-ui, sans-serif`;
        g.textAlign = "center";
        const label = r.name, w = g.measureText(label).width + ts * 0.2;
        g.fillStyle = "rgba(15,18,32,.85)";
        g.beginPath();
        g.roundRect(x - w / 2, ground - ts * 1.22, w, ts * 0.3, ts * 0.08);
        g.fill();
        g.fillStyle = "#ffd21f";
        g.fillText(label, x, ground - ts * 1.01);
        g.textAlign = "left";
      }
    });
  }

  /** The trapped miner in their cave, waving both arms, with a flashing SOS balloon. */
  private lostMiner(game: Game, camX: number, camY: number) {
    const { g, ts } = this, m = game.lost!;
    const x = (m.c + 0.5) * ts - camX, feet = (m.r + 1) * ts - camY;
    if (x < -ts * 2 || x > this.w + ts * 2 || feet < -ts || feet > this.h + ts * 2) return;
    this.person(x, feet, ts * 0.85, m.look, "sos", game.time, 1);
    if (Math.floor(game.time * 2) % 2 === 0) {
      const by = feet - ts * 1.35;
      g.fillStyle = "#fff";
      g.beginPath();
      g.roundRect(x - ts * 0.38, by - ts * 0.2, ts * 0.76, ts * 0.34, ts * 0.1);
      g.moveTo(x - ts * 0.06, by + ts * 0.14);
      g.lineTo(x, by + ts * 0.26);
      g.lineTo(x + ts * 0.06, by + ts * 0.14);
      g.fill();
      g.fillStyle = "#e0483a";
      g.font = `900 ${Math.round(ts * 0.22)}px system-ui, sans-serif`;
      g.textAlign = "center";
      g.fillText("SOS", x, by + ts * 0.06);
      g.textAlign = "left";
    }
  }

  /**
   * The mole, riding on the tank: soft dark fur, a long pink snout with a twitching nose, little closed eyes,
   * whiskers and big pink digging paws on the edge. From the side on the surface, from above underground.
   * It bounces when it smells something close. Its hat (paint shop) sits on its head.
   */
  private mole(game: Game, i: number, cx: number, cy: number, top: boolean) {
    const { g, ts } = this, t = game.time, u = ts;
    const smell = this.sniffs[i];
    const tank = game.players[i];
    const [tx, ty] = game.as(i, () => [game.cx, game.cy]);
    const close = smell ? Math.hypot(smell.c + 0.5 - tx, smell.r + 0.5 - ty) < 4 : false;
    const bounce = close ? Math.abs(Math.sin(t * 9)) * u * 0.05 : 0;
    const twitch = Math.sin(t * 16) * u * 0.008 * (smell ? 1.6 : 0.6);
    const fur = (x: number, y: number, rx: number, ry: number) => {
      const gr = g.createRadialGradient(x - rx * 0.3, y - ry * 0.4, rx * 0.1, x, y, rx * 1.1);
      gr.addColorStop(0, game.shadow ? "#2c2a30" : "#6f6472");
      gr.addColorStop(1, game.shadow ? "#08080a" : "#2e2730");
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
    };
    const paw = (x: number, y: number, rot: number) => {
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      g.fillStyle = game.shadow ? "#3a3440" : "#f4a9bb";
      g.beginPath();
      g.ellipse(0, 0, u * 0.07, u * 0.05, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "#fff3f5";
      g.lineWidth = Math.max(1, u * 0.012);
      for (let k = -1.5; k <= 1.5; k++) {
        g.beginPath();
        g.moveTo(u * 0.05, k * u * 0.018);
        g.lineTo(u * 0.095, k * u * 0.022);
        g.stroke();
      }
      g.restore();
    };
    g.save();
    if (!top) {
      // side view, sitting on top of the tank, facing the way the tank drives
      // turned with the tank (like the tank itself: mirrored, not upside down, when it faces left)
      g.translate(cx, cy + u * 0.14);
      g.rotate(tank.angle);
      if (Math.cos(tank.angle) < -0.01) g.scale(1, -1);
      // small, riding on the very back of the tank, so the turret and drill stay in view
      g.translate(-u * 0.27, -u * 0.06 - bounce * 0.5); // paws on the rear deck
      g.scale(0.5, 0.5);
      g.fillStyle = "rgba(0,0,0,.25)";
      g.beginPath();
      g.ellipse(0, u * 0.03, u * 0.24, u * 0.04, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = game.shadow ? "#3a3440" : "#f4a9bb";
      g.beginPath();
      g.ellipse(-u * 0.22, -u * 0.07, u * 0.035, u * 0.018, -0.4, 0, Math.PI * 2);
      g.fill(); // tail
      fur(-u * 0.03, -u * 0.12, u * 0.21, u * 0.15);
      fur(u * 0.13, -u * 0.13, u * 0.12, u * 0.1);
      // the snout, tapering to a pink nose
      g.fillStyle = game.shadow ? "#35303b" : "#f2a0b5";
      g.beginPath();
      g.moveTo(u * 0.2, -u * 0.17);
      g.quadraticCurveTo(u * 0.33, -u * 0.15 + twitch, u * 0.35, -u * 0.11 + twitch);
      g.quadraticCurveTo(u * 0.3, -u * 0.07, u * 0.2, -u * 0.08);
      g.closePath();
      g.fill();
      g.fillStyle = game.shadow ? "#4a4052" : "#e8708f";
      g.beginPath();
      g.arc(u * 0.345, -u * 0.115 + twitch, u * 0.03, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#7a2a3c";
      g.beginPath();
      g.arc(u * 0.36, -u * 0.12 + twitch, u * 0.007, 0, Math.PI * 2);
      g.arc(u * 0.35, -u * 0.105 + twitch, u * 0.007, 0, Math.PI * 2);
      g.fill();
      // whiskers
      g.strokeStyle = "rgba(255,255,255,.7)";
      g.lineWidth = Math.max(1, u * 0.008);
      for (const k of [-1, 0, 1]) {
        g.beginPath();
        g.moveTo(u * 0.27, -u * 0.12 + twitch);
        g.lineTo(u * 0.4, -u * 0.12 + k * u * 0.04 + twitch);
        g.stroke();
      }
      // a happy closed eye
      g.strokeStyle = "#140f16";
      g.lineWidth = Math.max(1, u * 0.016);
      g.beginPath();
      g.arc(u * 0.16, -u * 0.17, u * 0.022, Math.PI * 1.1, Math.PI * 1.9);
      g.stroke();
      g.fillStyle = "rgba(255,140,170,.45)";
      g.beginPath();
      g.arc(u * 0.17, -u * 0.12, u * 0.025, 0, Math.PI * 2);
      g.fill(); // a rosy cheek
      if (game.pickaxe) this.molePick(u * 0.13, -u * 0.03, -0.35, u);
      paw(u * 0.12, -u * 0.02, 0.3);
      paw(u * 0.01, u * 0.0, 0.5);
      if (game.moleHat) this.moleHat(game.moleHat, u * 0.11, -u * 0.22, u, false);
    } else {
      // seen from above, on the deck, nose forward
      g.translate(cx, cy - bounce * 0.3);
      g.rotate(tank.angle);
      // small, on the back deck, so the turret and drill stay in view
      g.translate(-u * 0.3, 0);
      g.scale(0.5, 0.5);
      g.fillStyle = "rgba(0,0,0,.25)";
      g.beginPath();
      g.ellipse(u * 0.02, u * 0.03, u * 0.22, u * 0.17, 0, 0, Math.PI * 2);
      g.fill();
      if (game.pickaxe) this.molePick(u * 0.12, u * 0.15, 1.9, u);
      paw(u * 0.12, -u * 0.13, -0.5);
      paw(u * 0.12, u * 0.13, 0.5);
      fur(-u * 0.04, 0, u * 0.19, u * 0.15);
      fur(u * 0.12, 0, u * 0.1, u * 0.09);
      g.fillStyle = game.shadow ? "#35303b" : "#f2a0b5";
      g.beginPath();
      g.moveTo(u * 0.18, -u * 0.05);
      g.quadraticCurveTo(u * 0.33 + twitch, 0, u * 0.18, u * 0.05);
      g.fill();
      g.fillStyle = game.shadow ? "#4a4052" : "#e8708f";
      g.beginPath();
      g.arc(u * 0.3 + twitch, 0, u * 0.028, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(255,255,255,.7)";
      g.lineWidth = Math.max(1, u * 0.008);
      for (const s of [-1, 1]) for (const k of [0, 1]) {
        g.beginPath();
        g.moveTo(u * 0.24 + twitch, s * u * 0.02);
        g.lineTo(u * 0.32 + twitch, s * (u * 0.07 + k * u * 0.03));
        g.stroke();
      }
      g.strokeStyle = "#140f16";
      g.lineWidth = Math.max(1, u * 0.014);
      for (const s of [-1, 1]) {
        g.beginPath();
        g.arc(u * 0.13, s * u * 0.05, u * 0.018, -0.6, 0.6);
        g.stroke();
      }
      if (game.moleHat) this.moleHat(game.moleHat, u * 0.08, 0, u, true);
    }
    g.restore();
  }

  /** The mole's pickaxe: a wooden handle from its paw at (x, y), turned by `rot`, with a steel pick on top. */
  private molePick(x: number, y: number, rot: number, u: number) {
    const g = this.g;
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.lineCap = "round";
    g.strokeStyle = "#6b4423";
    g.lineWidth = u * 0.04;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -u * 0.36);
    g.stroke();
    g.strokeStyle = "#8a5a2e";
    g.lineWidth = u * 0.015;
    g.beginPath();
    g.moveTo(-u * 0.008, -u * 0.02);
    g.lineTo(-u * 0.008, -u * 0.32);
    g.stroke();
    // the pick: a curved steel head with sharp ends
    g.strokeStyle = "#9aa3ad";
    g.lineWidth = u * 0.05;
    g.beginPath();
    g.moveTo(-u * 0.16, -u * 0.3);
    g.quadraticCurveTo(0, -u * 0.43, u * 0.16, -u * 0.3);
    g.stroke();
    g.strokeStyle = "#d8dde3";
    g.lineWidth = u * 0.015;
    g.beginPath();
    g.moveTo(-u * 0.13, -u * 0.32);
    g.quadraticCurveTo(0, -u * 0.43, u * 0.13, -u * 0.32);
    g.stroke();
    g.fillStyle = "#5a5f68";
    g.beginPath();
    g.arc(0, -u * 0.37, u * 0.03, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  /** Clean Sweep's crown on top of the turret, turned with the tank. */
  private tankCrown(angle: number, cx: number, cy: number, top: boolean) {
    const { g, ts } = this;
    g.save();
    if (top) {
      g.translate(cx, cy);
      g.rotate(angle);
      this.moleHat("crown", ts * 0.06, 0, ts * 1.3, true);
    } else {
      g.translate(cx, cy + ts * 0.14);
      g.rotate(angle);
      if (Math.cos(angle) < -0.01) g.scale(1, -1);
      // on the flat middle of the turret roof (its front corner is rounded), the band sunk in a little
      this.moleHat("crown", ts * 0.065, -ts * 0.225, ts * 0.95, false);
    }
    g.restore();
  }

  /** The mole's hat, from the side or from above. */
  private moleHat(id: string, x: number, y: number, u: number, above: boolean) {
    const g = this.g;
    g.save();
    g.translate(x, y);
    if (above) {
      const col = id === "hardhat" ? "#ffd21f" : id === "cap" ? "#2f5f9a" : id === "tophat" ? "#1b1d23" : id === "party" ? "#ff5fa0" : "#f2c037";
      g.fillStyle = col;
      g.beginPath();
      g.arc(0, 0, u * (id === "tophat" ? 0.1 : 0.085), 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = id === "tophat" ? "#c63d2f" : "rgba(255,255,255,.5)";
      g.lineWidth = Math.max(1, u * 0.02);
      g.beginPath();
      g.arc(0, 0, u * 0.06, 0, Math.PI * 2);
      g.stroke();
      if (id === "crown") {
        g.fillStyle = "#e0483a";
        g.beginPath();
        g.arc(0, 0, u * 0.025, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
      return;
    }
    if (id === "hardhat" || id === "cap") {
      g.fillStyle = id === "hardhat" ? "#ffd21f" : "#2f5f9a";
      g.beginPath();
      g.arc(0, 0, u * 0.085, Math.PI, 0);
      g.fill();
      g.fillRect(-u * 0.09, -u * 0.005, id === "cap" ? u * 0.18 : u * 0.18, u * 0.025);
      if (id === "cap") g.fillRect(u * 0.04, -u * 0.005, u * 0.1, u * 0.02);
      g.fillStyle = "#fff3b0";
      g.beginPath();
      g.arc(u * 0.06, -u * 0.045, u * 0.022, 0, Math.PI * 2);
      g.fill();
    } else if (id === "tophat") {
      g.fillStyle = "#1b1d23";
      g.fillRect(-u * 0.1, -u * 0.015, u * 0.2, u * 0.025);
      g.fillRect(-u * 0.065, -u * 0.15, u * 0.13, u * 0.14);
      g.fillStyle = "#c63d2f";
      g.fillRect(-u * 0.065, -u * 0.05, u * 0.13, u * 0.03);
    } else if (id === "party") {
      g.save();
      g.rotate(-0.2);
      g.beginPath();
      g.moveTo(-u * 0.07, 0);
      g.lineTo(0, -u * 0.2);
      g.lineTo(u * 0.07, 0);
      g.closePath();
      g.fillStyle = "#ff5fa0";
      g.fill();
      g.clip();
      g.fillStyle = "#ffd21f";
      for (let k = 0; k < 3; k++) g.fillRect(-u * 0.1, -u * (0.04 + k * 0.06), u * 0.2, u * 0.02);
      g.restore();
      g.fillStyle = "#7cf0ff";
      g.beginPath();
      g.arc(-u * 0.04, -u * 0.2, u * 0.025, 0, Math.PI * 2);
      g.fill();
    } else {
      // a little gold crown with three points and a red gem
      g.fillStyle = "#f2c037";
      g.beginPath();
      g.moveTo(-u * 0.08, 0);
      g.lineTo(-u * 0.08, -u * 0.09);
      g.lineTo(-u * 0.04, -u * 0.04);
      g.lineTo(0, -u * 0.11);
      g.lineTo(u * 0.04, -u * 0.04);
      g.lineTo(u * 0.08, -u * 0.09);
      g.lineTo(u * 0.08, 0);
      g.closePath();
      g.fill();
      g.fillStyle = "#e0483a";
      g.beginPath();
      g.arc(0, -u * 0.03, u * 0.018, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  /** An arrow just around the tank, pointing to the nearest thing the mole smells, coloured by what it is. */
  private sniffArrow(game: Game, i: number, camX: number, camY: number) {
    const { g, ts } = this;
    if ((this.sniffAt -= this.frameDt / Math.max(1, game.players.length)) <= 0 || this.sniffs.length !== game.players.length) {
      this.sniffAt = 0.25;
      this.sniffs = game.players.map((_, k) => game.as(k, () => game.sniff(game.col, game.row)));
    }
    const s = this.sniffs[i];
    if (!s) return;
    const [tx, ty] = game.as(i, () => [game.cx, game.cy]);
    const ang = Math.atan2(s.r + 0.5 - ty, s.c + 0.5 - tx), dist = Math.hypot(s.r + 0.5 - ty, s.c + 0.5 - tx);
    if (dist < 0.8) return;
    const col = { fossil: "#efe0b8", crate: "#ffcf3a", gem: "#7cf0ff", ore: "#ff9a2a", miner: "#ff5a5a" }[s.kind] ?? "#fff";
    const x = tx * ts - camX + Math.cos(ang) * ts * 0.95, y = ty * ts - camY + Math.sin(ang) * ts * 0.95;
    const pulse = 0.65 + Math.sin(game.time * 6) * 0.25;
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    g.globalAlpha = pulse;
    g.shadowColor = col;
    g.shadowBlur = ts * 0.3;
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(ts * 0.18, 0);
    g.lineTo(-ts * 0.08, -ts * 0.12);
    g.lineTo(-ts * 0.02, 0);
    g.lineTo(-ts * 0.08, ts * 0.12);
    g.closePath();
    g.fill();
    g.restore();
  }

  /** Where each part of the worm is drawn (in tiles): it glides towards its real tile, so it slithers instead of jumping. */
  private wormPts: { x: number; y: number }[] = [];
  private frameDt = 1 / 60;

  /**
   * The Magma Worm: one smooth body of dark armour plates with glowing magma seams and spikes along its back,
   * thick behind the head and thin at the tail, and a head that faces where it swims: horns, glowing slit eyes and
   * jaws that snap. Drawn over the dark, so you always see it coming; it flashes white when it's been hit.
   */
  private worm(game: Game, camX: number, camY: number) {
    const { g, ts } = this, w = game.worm!, time = game.time;
    // glide every point towards its tile (a respawn far away jumps straight there)
    const target = w.segs.map(([c, r]) => ({ x: c + 0.5, y: r + 0.5 }));
    if (this.wormPts.length !== target.length || Math.hypot(this.wormPts[0].x - target[0].x, this.wormPts[0].y - target[0].y) > 3) {
      this.wormPts = target.map((p) => ({ ...p }));
    }
    const k = 1 - Math.exp(-this.frameDt * 9);
    this.wormPts.forEach((p, i) => { p.x += (target[i].x - p.x) * k; p.y += (target[i].y - p.y) * k; });
    // a gentle sideways wave along the body, as if it's swimming
    const pts = this.wormPts.map((p, i, all) => {
      const n = all[Math.min(i + 1, all.length - 1)], q = all[Math.max(i - 1, 0)];
      let dx = q.x - n.x, dy = q.y - n.y;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      const wave = Math.sin(time * 5 - i * 0.9) * 0.12 * Math.min(1, i / 2);
      return { x: (p.x - dy * wave) * ts - camX, y: (p.y + dx * wave) * ts - camY, dx, dy };
    });
    const [hx, hy] = [pts[0].x, pts[0].y];
    if (hx < -ts * 8 || hy < -ts * 8 || hx > this.w + ts * 8 || hy > this.h + ts * 8) return;
    const flash = w.hurt > 0 && Math.floor(time * 14) % 2 === 0;
    const width = (i: number) => ts * (0.78 - (0.5 * i) / Math.max(1, pts.length - 1)); // thick behind the head, thin at the tail
    g.save();
    g.lineCap = "round";
    g.lineJoin = "round";
    // a hot glow under the whole body
    g.globalCompositeOperation = "lighter";
    for (const p of pts) {
      const gl = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, ts * 1.1);
      gl.addColorStop(0, "rgba(255,110,30,.28)");
      gl.addColorStop(1, "rgba(255,110,30,0)");
      g.fillStyle = gl;
      g.fillRect(p.x - ts * 1.1, p.y - ts * 1.1, ts * 2.2, ts * 2.2);
    }
    g.globalCompositeOperation = "source-over";
    // the body, tail first: a dark rim, the armour, a lighter back ridge
    const stroke = (color: string, scale: number, off = 0) => {
      for (let i = pts.length - 1; i > 0; i--) {
        const p = pts[i], q = pts[i - 1];
        g.strokeStyle = color;
        g.lineWidth = width(i) * scale;
        g.beginPath();
        g.moveTo(p.x - p.dy * off * ts, p.y + p.dx * off * ts);
        g.lineTo(q.x - q.dy * off * ts, q.y + q.dx * off * ts);
        g.stroke();
      }
    };
    stroke("#1e0804", 1.18);
    stroke(flash ? "#ffffff" : "#5a1a0c", 1);
    stroke(flash ? "#ffffff" : "#8a2a12", 0.62, -0.06);
    stroke(flash ? "#ffffff" : "#b8441c", 0.22, -0.16);
    // armour plates: a curved plate edge across the body every half tile, with glowing magma in the seam
    for (let i = pts.length - 1; i >= 1; i--) {
      for (const t of [0, 0.5]) {
        const p = pts[i], q = pts[i - 1];
        const x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t, ww = width(i) * 0.5;
        const ang = Math.atan2(q.y - p.y, q.x - p.x);
        g.strokeStyle = flash ? "#ffffff" : "#ffb347";
        g.lineWidth = Math.max(1.2, ts * 0.045);
        g.shadowColor = "#ff7a1a";
        g.shadowBlur = ts * 0.25;
        g.beginPath();
        g.arc(x - Math.cos(ang) * ww * 0.6, y - Math.sin(ang) * ww * 0.6, ww, ang - 1.05, ang + 1.05);
        g.stroke();
        g.shadowBlur = 0;
        // a spike on its back
        const sx = x - p.dy * ww * 0.95, sy = y + p.dx * ww * 0.95, len = ww * 0.55;
        g.fillStyle = flash ? "#ffffff" : "#2a0c06";
        g.beginPath();
        g.moveTo(sx + Math.cos(ang) * len * 0.45, sy + Math.sin(ang) * len * 0.45);
        g.lineTo(sx - p.dy * len - Math.cos(ang) * len * 0.3, sy + p.dx * len - Math.sin(ang) * len * 0.3);
        g.lineTo(sx - Math.cos(ang) * len * 0.45, sy - Math.sin(ang) * len * 0.45);
        g.closePath();
        g.fill();
      }
    }
    // the head, turned the way it swims
    const fwd = Math.atan2(pts[0].y - pts[1].y, pts[0].x - pts[1].x) || 0;
    g.translate(hx, hy);
    g.rotate(fwd);
    const R = ts * 0.62;
    // horns curving back
    g.fillStyle = flash ? "#ffffff" : "#2a0c06";
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(-R * 0.1, side * R * 0.55);
      g.quadraticCurveTo(-R * 0.9, side * R * 1.25, -R * 1.25, side * R * 0.95);
      g.quadraticCurveTo(-R * 0.7, side * R * 0.8, -R * 0.35, side * R * 0.35);
      g.closePath();
      g.fill();
    }
    // skull: dark rim, armour, a lighter brow ridge
    g.fillStyle = "#1e0804";
    g.beginPath();
    g.ellipse(0, 0, R * 1.08, R * 0.86, 0, 0, Math.PI * 2);
    g.fill();
    const skull = g.createLinearGradient(-R, -R, R, R);
    skull.addColorStop(0, flash ? "#ffffff" : "#a8361a");
    skull.addColorStop(1, flash ? "#ffffff" : "#4a1408");
    g.fillStyle = skull;
    g.beginPath();
    g.ellipse(0, 0, R, R * 0.78, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = flash ? "#ffffff" : "#ffb347";
    g.lineWidth = Math.max(1.2, ts * 0.04);
    g.beginPath();
    g.arc(-R * 0.35, 0, R * 0.62, -0.9, 0.9);
    g.stroke();
    // jaws: two mandibles at the front that open and close, with teeth
    const bite = (Math.sin(time * 6) * 0.5 + 0.5) * 0.45;
    for (const side of [-1, 1]) {
      g.save();
      g.translate(R * 0.75, side * R * 0.22);
      g.rotate(side * (0.15 + bite));
      g.fillStyle = flash ? "#ffffff" : "#2a0c06";
      g.beginPath();
      g.moveTo(0, -side * R * 0.12);
      g.quadraticCurveTo(R * 0.75, side * R * 0.05, R * 0.6, side * R * 0.38);
      g.lineTo(0, side * R * 0.25);
      g.closePath();
      g.fill();
      g.fillStyle = "#fff1c4";
      for (let t = 0; t < 3; t++) {
        const tx = R * (0.12 + t * 0.15);
        g.beginPath();
        g.moveTo(tx, -side * R * 0.02);
        g.lineTo(tx + R * 0.05, side * R * 0.12);
        g.lineTo(tx + R * 0.1, -side * R * 0.02);
        g.fill();
      }
      g.restore();
    }
    // the inside of its mouth glows
    const mouth = g.createRadialGradient(R * 0.85, 0, 0, R * 0.85, 0, R * 0.45);
    mouth.addColorStop(0, `rgba(255,220,120,${0.5 + bite})`);
    mouth.addColorStop(1, "rgba(255,90,20,0)");
    g.fillStyle = mouth;
    g.beginPath();
    g.arc(R * 0.85, 0, R * 0.45, 0, Math.PI * 2);
    g.fill();
    // glowing slit eyes
    for (const side of [-1, 1]) {
      g.save();
      g.translate(R * 0.3, side * R * 0.38);
      g.shadowColor = "#ffd21f";
      g.shadowBlur = ts * 0.3;
      g.fillStyle = "#ffe14d";
      g.beginPath();
      g.ellipse(0, 0, R * 0.2, R * 0.13, side * 0.35, 0, Math.PI * 2);
      g.fill();
      g.shadowBlur = 0;
      g.fillStyle = "#7a0d00";
      g.beginPath();
      g.ellipse(R * 0.03, 0, R * 0.04, R * 0.11, side * 0.35, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    g.restore();
    // its name and health over its head
    const bw = ts * 1.9, bx = hx - bw / 2, by = hy - ts * 1.25;
    g.fillStyle = "rgba(10,6,4,.75)";
    g.beginPath();
    g.roundRect(bx - 3, by - ts * 0.3, bw + 6, ts * 0.5, 6);
    g.fill();
    g.font = `800 ${Math.round(ts * 0.2)}px system-ui, sans-serif`;
    g.textAlign = "center";
    g.fillStyle = "#ffcf7a";
    g.fillText("MAGMA WORM", hx, by - ts * 0.06);
    g.fillStyle = "#3a1208";
    g.fillRect(bx, by + ts * 0.02, bw, ts * 0.1);
    const hp = g.createLinearGradient(bx, 0, bx + bw, 0);
    hp.addColorStop(0, "#ff3d1a");
    hp.addColorStop(1, "#ffb347");
    g.fillStyle = hp;
    g.fillRect(bx, by + ts * 0.02, bw * (w.hp / WORM.hp), ts * 0.1);
    g.textAlign = "left";
  }

  /** A glinting vein: its ores show through the dark with sparkles twinkling on them. */
  private glint(game: Game, camX: number, camY: number) {
    const { g, ts } = this, gl = game.glint!;
    const fade = Math.min(1, (gl.until - game.time) / 2);
    for (const key of gl.tiles) {
      const c = key % W, r = Math.floor(key / W), tile = game.world.get(c, r);
      if (!isOre(tile)) continue;
      const sx = c * ts - camX, sy = r * ts - camY;
      if (sx < -ts || sy < -ts || sx > this.w || sy > this.h) continue;
      const v = ((Math.imul(c, 73856093) ^ Math.imul(r, 19349663)) >>> 0) & 3;
      g.globalAlpha = 0.85 * fade;
      g.drawImage(oreTex(tile, materialAt(r), v), sx, sy, ts, ts);
      // three sparkles per tile, each twinkling on its own beat
      for (let k = 0; k < 3; k++) {
        const ph = game.time * 3 + key * 0.37 + k * 2.1, a = Math.max(0, Math.sin(ph));
        if (a < 0.2) continue;
        const px = sx + ts * (0.2 + ((key * 7 + k * 13) % 10) / 16), py = sy + ts * (0.2 + ((key * 3 + k * 11) % 10) / 16), z = ts * 0.12 * a;
        g.globalAlpha = a * fade;
        g.fillStyle = "#fffbe0";
        g.fillRect(px - z, py - 1, z * 2, 2);
        g.fillRect(px - 1, py - z, 2, z * 2);
      }
    }
    g.globalAlpha = 1;
  }

  /** A lift beacon: a little post with a blinking orange lamp. */
  private beacon(x: number, y: number, time: number) {
    const { g, ts } = this;
    if (x < -ts || y < -ts || x > this.w || y > this.h) return;
    g.fillStyle = "#3a3d46";
    g.fillRect(x + ts * 0.3, y + ts * 0.82, ts * 0.4, ts * 0.12);
    g.fillStyle = "#5a5d66";
    g.fillRect(x + ts * 0.46, y + ts * 0.35, ts * 0.08, ts * 0.5);
    const on = Math.sin(time * 4) > 0;
    g.fillStyle = on ? "#ffd36b" : "#b8741a";
    g.beginPath();
    g.arc(x + ts / 2, y + ts * 0.3, ts * 0.12, 0, Math.PI * 2);
    g.fill();
  }

  /**
   * A treasure chest: planks, a rounded lid, gold bands and a lock. Your lost cargo is in a plain one; an old
   * miner's chest (`rich`) has gold peeking out from under the lid and twinkles.
   */
  private crate(x: number, y: number, rich: boolean, time: number) {
    const { g, ts: u } = this;
    if (x < -u || y < -u || x > this.w || y > this.h) return;
    const X = (f: number) => x + f * u, Y = (f: number) => y + f * u;
    const outline = "#3a210f", wood = "#9a5f2c", woodDark = "#7a4620", gold = "#e8b53a", goldLit = "#ffe08a";
    const lw = Math.max(1.5, u * 0.035);
    // shadow on the floor
    g.fillStyle = "rgba(0,0,0,.35)";
    g.beginPath();
    g.ellipse(X(0.5), Y(0.9), u * 0.4, u * 0.06, 0, 0, Math.PI * 2);
    g.fill();
    // the box, with planks
    g.fillStyle = wood;
    g.fillRect(X(0.12), Y(0.48), u * 0.76, u * 0.4);
    g.fillStyle = woodDark;
    for (const f of [0.61, 0.74]) g.fillRect(X(0.12), Y(f), u * 0.76, Math.max(1, u * 0.025));
    // the rounded lid
    g.beginPath();
    g.moveTo(X(0.12), Y(0.48));
    g.lineTo(X(0.12), Y(0.36));
    g.quadraticCurveTo(X(0.12), Y(0.16), X(0.5), Y(0.16));
    g.quadraticCurveTo(X(0.88), Y(0.16), X(0.88), Y(0.36));
    g.lineTo(X(0.88), Y(0.48));
    g.closePath();
    const lid = g.createLinearGradient(0, Y(0.16), 0, Y(0.48));
    lid.addColorStop(0, "#b8783c");
    lid.addColorStop(1, woodDark);
    g.fillStyle = lid;
    g.fill();
    g.strokeStyle = outline;
    g.lineWidth = lw;
    g.stroke();
    g.strokeRect(X(0.12), Y(0.48), u * 0.76, u * 0.4);
    // gold: the rim between lid and box, two bands over the top, and corner caps
    g.fillStyle = gold;
    g.fillRect(X(0.1), Y(0.455), u * 0.8, u * 0.055);
    for (const f of [0.25, 0.69]) {
      g.fillStyle = gold;
      g.fillRect(X(f), Y(0.2), u * 0.07, u * 0.68);
      g.fillStyle = goldLit;
      g.fillRect(X(f), Y(0.2), u * 0.022, u * 0.68);
    }
    g.fillStyle = goldLit;
    g.fillRect(X(0.1), Y(0.455), u * 0.8, u * 0.015);
    // the lock with a keyhole
    g.fillStyle = gold;
    g.beginPath();
    g.roundRect(X(0.42), Y(0.43), u * 0.16, u * 0.17, u * 0.03);
    g.fill();
    g.strokeStyle = outline;
    g.lineWidth = lw * 0.8;
    g.stroke();
    g.fillStyle = "#2a1a0c";
    g.beginPath();
    g.arc(X(0.5), Y(0.5), u * 0.025, 0, Math.PI * 2);
    g.fill();
    g.fillRect(X(0.49), Y(0.5), u * 0.02, u * 0.06);
    if (rich) {
      // gold coins peeking out under the lid, and twinkles
      g.fillStyle = "#ffd21f";
      for (const f of [0.18, 0.36, 0.62, 0.8]) {
        g.beginPath();
        g.ellipse(X(f), Y(0.45), u * 0.045, u * 0.025, 0, 0, Math.PI * 2);
        g.fill();
      }
      for (let k = 0; k < 3; k++) {
        const a = Math.max(0, Math.sin(time * 3 + k * 2.1));
        if (a < 0.25) continue;
        const px = X([0.22, 0.7, 0.86][k]), py = Y([0.22, 0.14, 0.38][k]), z = u * 0.1 * a;
        g.globalAlpha = a;
        g.fillStyle = "#fffbe0";
        g.fillRect(px - z, py - 1, z * 2, 2);
        g.fillRect(px - 1, py - z, 2, z * 2);
      }
      g.globalAlpha = 1;
    }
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
    } else if (b.key === "smelter") {
      // a 1940s foundry: brick walls under a cream band with steel-blue trim, an art-deco crown holding the sign,
      // a tall riveted chimney, factory windows, and a furnace whose arched mouth goes right down to the ground
      const top = ground - ts * 2.6, trim = "#34495a", now = performance.now() / 1000;
      // the chimney first, behind the roof line, with steel bands and a cap, and a little smoke
      const chX = x + bw - ts * 1.25, chW = ts * 0.7;
      bricks(chX, ground - ts * 4.4, chW, ts * 4.4, "#8a4632", "#6b3424");
      g.fillStyle = trim;
      for (const by of [3.6, 2.95]) g.fillRect(chX - ts * 0.05, ground - ts * by, chW + ts * 0.1, ts * 0.1);
      g.fillRect(chX - ts * 0.1, ground - ts * 4.5, chW + ts * 0.2, ts * 0.14);
      for (let k = 0; k < 3; k++) {
        const p = (now * 0.25 + k / 3) % 1;
        g.fillStyle = `rgba(120,120,130,${0.35 * (1 - p)})`;
        g.beginPath();
        g.arc(chX + chW / 2 + Math.sin(p * 6 + k) * ts * 0.2 + p * ts * 0.5, ground - ts * (4.6 + p * 1.4), ts * (0.18 + p * 0.3), 0, Math.PI * 2);
        g.fill();
      }
      // the main hall
      const hx = x + ts * 0.1, hw = bw - ts * 1.25;
      bricks(hx, top, hw, ts * 2.6, "#9a4a32", "#7a3826");
      g.fillStyle = "#efe6cf";
      g.fillRect(hx, top, hw, ts * 0.45);
      g.fillStyle = trim;
      g.fillRect(hx, top + ts * 0.45, hw, ts * 0.08);
      g.fillRect(hx - ts * 0.08, top - ts * 0.08, hw + ts * 0.16, ts * 0.1);
      // stepped art-deco crown over the furnace, with three fins
      const cx = hx + hw * 0.42;
      for (const [w2, h2] of [[ts * 2.8, ts * 0.38], [ts * 1.7, ts * 0.72]] as const) {
        g.fillStyle = "#efe6cf";
        g.fillRect(cx - w2 / 2, top - h2, w2, h2);
        g.fillStyle = trim;
        g.fillRect(cx - w2 / 2 - ts * 0.05, top - h2 - ts * 0.06, w2 + ts * 0.1, ts * 0.07);
      }
      for (const dx of [-0.5, 0, 0.5]) g.fillRect(cx + dx * ts - ts * 0.03, top - ts * 0.3, ts * 0.06, ts * 0.26);
      // the furnace: an iron arch from the ground up, riveted, full of fire
      const fw = ts * 1.75, fx = cx - fw / 2, fh = ts * 1.75;
      g.fillStyle = "#23272e";
      g.beginPath();
      g.roundRect(fx - ts * 0.14, ground - fh - ts * 0.14, fw + ts * 0.28, fh + ts * 0.14, [fw / 2 + ts * 0.14, fw / 2 + ts * 0.14, 0, 0]);
      g.fill();
      const fl = 0.8 + Math.sin(now * 9) * 0.1 + Math.sin(now * 23) * 0.05;
      const fire = g.createLinearGradient(0, ground - fh, 0, ground);
      fire.addColorStop(0, `rgba(160,40,10,${fl})`);
      fire.addColorStop(0.45, `rgba(255,120,30,${fl})`);
      fire.addColorStop(1, `rgba(255,226,140,${fl})`);
      g.fillStyle = fire;
      g.beginPath();
      g.roundRect(fx, ground - fh, fw, fh, [fw / 2, fw / 2, 0, 0]);
      g.fill();
      // a crucible glowing in the fire, and rivets on the arch
      g.fillStyle = "#3a3f48";
      g.beginPath();
      g.roundRect(cx - ts * 0.32, ground - ts * 0.62, ts * 0.64, ts * 0.5, [0, 0, ts * 0.12, ts * 0.12]);
      g.fill();
      g.fillStyle = "#ffe28a";
      g.fillRect(cx - ts * 0.27, ground - ts * 0.62, ts * 0.54, ts * 0.09);
      g.fillStyle = "#6b7380";
      for (let k = 0; k <= 6; k++) {
        const a = Math.PI + (k / 6) * Math.PI, r = fw / 2 + ts * 0.07;
        g.beginPath();
        g.arc(cx + Math.cos(a) * r, ground - fh + fw / 2 + Math.sin(a) * r, ts * 0.04, 0, Math.PI * 2);
        g.fill();
      }
      // the glow spills onto the ground in front
      const spill = g.createRadialGradient(cx, ground, 0, cx, ground, ts * 1.6);
      spill.addColorStop(0, `rgba(255,150,50,${0.35 * fl})`);
      spill.addColorStop(1, "rgba(255,150,50,0)");
      g.fillStyle = spill;
      g.fillRect(cx - ts * 1.6, ground - ts * 0.6, ts * 3.2, ts * 0.6);
      // tall factory windows with small panes
      const wx = hx + hw - ts * 1.0;
      g.fillStyle = "#efe6cf";
      g.fillRect(wx - ts * 0.08, top + ts * 0.75, ts * 0.86, ts * 1.2);
      glow(wx, top + ts * 0.83, ts * 0.7, ts * 1.04);
      g.fillStyle = trim;
      for (const k of [1, 2]) g.fillRect(wx, top + ts * 0.83 + k * ts * 0.346, ts * 0.7, ts * 0.04);
      g.fillRect(wx + ts * 0.33, top + ts * 0.83, ts * 0.04, ts * 1.04);
      // bars stacked on a pallet by the wall
      g.fillStyle = "#7a5634";
      g.fillRect(hx + hw - ts * 1.05, ground - ts * 0.1, ts * 0.85, ts * 0.1);
      for (const [i, col] of [[0, "#d9773a"], [1, "#c9a588"], [2, "#ffcf3a"]] as const) {
        const bx = hx + hw - ts * (1.0 - (i % 2) * 0.12);
        g.fillStyle = col;
        g.fillRect(bx, ground - ts * (0.24 + i * 0.13), ts * 0.62, ts * 0.12);
        g.fillStyle = "rgba(255,255,255,.35)";
        g.fillRect(bx, ground - ts * (0.24 + i * 0.13), ts * 0.62, ts * 0.03);
      }
      enamel("SMELTER", cx, top - ts * 0.37, trim, "#ffcf7a", 0.95);
    } else if (b.key === "contracts") {
      // a little wooden office with a notice board full of orders and a bell by the door
      g.fillStyle = "#8a6440";
      g.fillRect(x + ts * 0.25, ground - ts * 2.1, bw - ts * 0.5, ts * 2.1);
      g.fillStyle = "#6e4d30";
      for (let i = 1; i < 6; i++) g.fillRect(x + ts * 0.25, ground - ts * 2.1 + i * ts * 0.35, bw - ts * 0.5, ts * 0.04);
      // a pitched roof
      g.fillStyle = "#4a3a30";
      g.beginPath();
      g.moveTo(x + ts * 0.05, ground - ts * 2.05);
      g.lineTo(x + bw / 2, ground - ts * 2.85);
      g.lineTo(x + bw - ts * 0.05, ground - ts * 2.05);
      g.closePath();
      g.fill();
      // the notice board: nearly the whole wall left of the door, full of pinned orders
      const nbx = x + ts * 0.55, nby = ground - ts * 1.78, nbw = bw - ts * 2.2, nbh = ts * 1.5;
      g.fillStyle = "#c9a26a";
      g.fillRect(nbx, nby, nbw, nbh);
      g.strokeStyle = "#5a3e24";
      g.lineWidth = ts * 0.08;
      g.strokeRect(nbx, nby, nbw, nbh);
      // two rows of papers, each a little crooked, with a red pin and lines of writing
      const cols = 5, pw = ts * 0.44, ph = ts * 0.56, colors = ["#f4efe2", "#fff7c2", "#ffe0d6", "#e8f1ff", "#f4efe2"];
      for (let row = 0; row < 2; row++) {
        for (let k = 0; k < cols; k++) {
          const i = row * cols + k, tilt = ((i * 37) % 7 - 3) * 0.035;
          const px = nbx + ts * 0.12 + (k * (nbw - ts * 0.24 - pw)) / (cols - 1) + ((i * 13) % 5 - 2) * ts * 0.012;
          const py = nby + ts * 0.14 + row * ts * 0.74 + ((i * 7) % 3) * ts * 0.02;
          g.save();
          g.translate(px + pw / 2, py + ph / 2);
          g.rotate(tilt);
          g.fillStyle = "rgba(0,0,0,.18)";
          g.fillRect(-pw / 2 + 2, -ph / 2 + 2, pw, ph);
          g.fillStyle = colors[i % colors.length];
          g.fillRect(-pw / 2, -ph / 2, pw, ph);
          g.fillStyle = "rgba(0,0,0,.35)";
          g.fillRect(-pw * 0.36, -ph * 0.3, pw * 0.72, ts * 0.04); // a heading
          for (let l = 0; l < 4; l++) g.fillRect(-pw * 0.36, -ph * 0.12 + l * ts * 0.08, pw * (l === 3 ? 0.4 : 0.72), ts * 0.022);
          g.fillStyle = i % 3 === 0 ? "#2f6b4f" : "#c63d2f";
          g.beginPath();
          g.arc(0, -ph / 2 + ts * 0.02, ts * 0.04, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      }
      // the door and a bell
      g.fillStyle = "#3b2414";
      g.fillRect(x + bw - ts * 1.35, ground - ts * 1.45, ts * 0.85, ts * 1.45);
      glow(x + bw - ts * 1.25, ground - ts * 1.3, ts * 0.65, ts * 0.35);
      g.fillStyle = "#d4a017";
      g.beginPath();
      g.arc(x + bw - ts * 0.3, ground - ts * 1.55, ts * 0.12, Math.PI, 0);
      g.fill();
      enamel("CONTRACTS", x + bw / 2, ground - ts * 2.3, "#f4efe2", "#5a3e24", 0.6);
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

  /** `spots`: where each tank is on screen and which way it faces; every tank's headlight cuts through the dark. */
  private darkness(game: Game, camX: number, camY: number, spots: [number, number, Dir][]) {
    const { dg, ts, w, h } = this;
    const night = game.nightness * 0.62;
    const dim = LED.dark[game.led] ?? 1;
    if (night <= 0 && SURF * ts - camY >= h) return;
    dg.setTransform(this.dpr / 2, 0, 0, this.dpr / 2, 0, 0);
    dg.globalCompositeOperation = "source-over";
    dg.clearRect(0, 0, w, h);
    // a vertical gradient: night above ground, depth below it (the darker of the two wins)
    const y0 = (SURF - 8) * ts - camY, y1 = (SURF + 600) * ts - camY;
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
    const reach = LED.light[game.led] ?? 1;
    for (const [cx, cy, dir] of spots) {
      if (cx < -ts * 8 || cx > w + ts * 8 || cy < -ts * 8 || cy > h + ts * 8) continue;
      light(cx, cy, ts * 2.6 * reach, 1);
      const [ax, ay] = DIRS[dir];
      light(cx + ax * 1.6 * ts * reach, cy + ay * 1.6 * ts * reach, ts * 4.8 * reach, 0.95);
    }
    // lava glows, and so do the lift beacons
    for (const [lx, ly] of this.lava) light(lx, ly, ts * 1.8, 0.8);
    for (const k of game.crates) light(k.c * ts - camX + ts / 2, k.r * ts - camY + ts / 2, ts * 1.4, k.money ? 0.8 : 0.5);
    if (game.lost && game.lost.carriedBy === null) light(game.lost.c * ts - camX + ts / 2, game.lost.r * ts - camY + ts / 2, ts * 2.2, 0.9);
    for (const [bc, br] of game.beacons) light(bc * ts - camX + ts / 2, br * ts - camY + ts * 0.3, ts * 1.6, 0.7);
    if (game.nightness > 0) {
      // the shops light up the platform at night
      for (const b of BUILDINGS) light(((b.c0 + b.c1 + 1) / 2) * ts - camX, SURF * ts - camY - ts, ts * 3.2, 0.7 * game.nightness);
    }
    // scale the half-size layer up smoothly (the rest of the game is drawn as crisp pixels);
    // only the part this view used (a split view is narrower than the screen)
    const k = this.dpr / 2;
    this.g.imageSmoothingEnabled = true;
    this.g.drawImage(this.dark, 0, 0, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)), 0, 0, w, h);
    this.g.imageSmoothingEnabled = false;
  }
}
