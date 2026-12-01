// The map: a small minimap in the top-right corner and a big map (M) you can pan and zoom.
// The whole mine is kept as one picture of one pixel per tile, rebuilt only when the mine changed.
// You only see what you've been near: tiles within a few blocks of anything you dug out.
// Ores, gas pockets, caves and crates further away stay hidden as plain rock.

import type { Game } from "./game";
import type { World } from "./world";
import { ITEMS, type ItemId } from "./items";
import { paintById } from "./paint";
import { settings } from "./settings";
import { METERS_PER_TILE } from "./config";
import {
  AIR, BEDROCK, BUILDINGS, CONCRETE, FOSSIL, GAS, H, LAVA, LAYERS, MAGMA, ORE0, ORES, SUPPORT, SURF, W,
  freshTiles, materialAt,
} from "./world";

/** How far around a dug-out tile you can see (tiles). */
const SIGHT = 2;
/** The minimap: pixels per tile (CSS px), and how often it is redrawn (seconds). */
const MINI = { min: 2, max: 6, start: 3, every: 1 / 15 };
/** The big map: pixels per tile when it opens, and the closest zoom. */
const BIG = { start: 6, max: 18 };

const BUILDING_COLORS: Record<string, string> = {
  paint: "#d65db1", market: "#f2c14e", contracts: "#b08a5a", garage: "#4a90d9", smelter: "#d0613a", fuel: "#e04848",
};
/** The rock tile ids (they are also the layer materials) and the item that has their colour. */
const ROCK_ITEMS: Record<number, ItemId> = { 1: "dirt", 2: "clay", 3: "stone", 4: "granite", 5: "basalt", [MAGMA]: "magma" };

/** "#rrggbb" as one pixel of ImageData (little-endian: alpha, blue, green, red), made lighter or darker by `k`. */
function px(hex: string, k = 1): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return ((0xff << 24) | (ch(n & 255) << 16) | (ch((n >> 8) & 255) << 8) | ch(n >> 16)) >>> 0;
}

/** The colour of every tile id once it has been seen. */
const TILE = new Uint32Array(64);
TILE[AIR] = px("#0b0d15");
for (const [t, id] of Object.entries(ROCK_ITEMS)) TILE[+t] = px(ITEMS[id].color, 0.85);
TILE[BEDROCK] = px("#17181f");
TILE[CONCRETE] = px("#8c9098");
ORES.forEach((id, i) => (TILE[ORE0 + i] = px(ITEMS[id].color, 1.15)));
TILE[LAVA] = px("#ff6a1a");
TILE[SUPPORT] = px("#b07a3e");
TILE[FOSSIL] = px("#d8cba6");
const SKY = px("#5f93c4"), SKY_LOW = px("#8fb9de");

export class MineMap {
  /** The mine as one pixel per tile. */
  private pic = document.createElement("canvas");
  private img = new ImageData(W, H);
  private pix = new Uint32Array(this.img.data.buffer);
  private open = new Uint8Array(W * H);
  private tmp = new Uint8Array(W * H);
  /** Tiles a player has been near (rebuilt with the picture). */
  private seen = new Uint8Array(W * H);
  /** Per row: rock nobody has seen yet (its layer's colour, much darker), a lighter speck, and the rock gas hides in. */
  private rows = Array.from({ length: H }, (_, r) => {
    if (r < SURF) return [SKY, SKY, SKY];
    const mat = materialAt(r), hex = ITEMS[ROCK_ITEMS[mat] ?? "basalt"].color;
    return [px(hex, 0.42), px(hex, 0.52), TILE[mat]];
  });
  /** The mine the picture shows (a new game or a loaded save is a new World). */
  private builtFor: World | null = null;
  private sinceMini = MINI.every;
  private miniScale = MINI.start;
  /** Where the big map looks (tile coordinates of its middle), its zoom, and whether it follows your tank. Kept between openings. */
  private view = { cx: 0, cy: 0, s: BIG.start, follow: true };
  /** The big map's canvas while it is open. */
  private bigCanvas: HTMLCanvasElement | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinched = false;
  private lastBig = "";

  constructor(private game: Game, private mini: HTMLCanvasElement, openBig: () => void) {
    this.pic.width = W;
    this.pic.height = H;
    mini.addEventListener("click", openBig);
    mini.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.miniScale = Math.min(MINI.max, Math.max(MINI.min, this.miniScale + (e.deltaY < 0 ? 1 : -1)));
      this.sinceMini = MINI.every;
    }, { passive: false });
  }

  /** Called every frame. `playing`: the mine is on screen (not the title). */
  tick(dt: number, playing: boolean) {
    const showMini = playing && settings.minimap;
    if (this.mini.hidden === showMini) {
      this.mini.hidden = !showMini;
      document.body.classList.toggle("has-minimap", showMini);
    }
    if (!showMini && !this.bigCanvas) return;
    const w = this.game.world;
    if (!w) return;
    this.sinceMini += dt;
    // a new mine (or a save loaded, or far too much changed at once): everything; otherwise only around what changed
    if (w !== this.builtFor || !w.changed) this.build();
    else if (w.changed.length) this.update(w.changed);
    if (showMini && this.sinceMini >= MINI.every) {
      this.sinceMini = 0;
      this.drawMini();
    }
    if (this.bigCanvas) this.drawBig(this.bigCanvas);
  }

  // ---------------------------------------------------------------- the picture of the mine

  /** The colour of tile `i` (in row `r`, column `c`) on the map. */
  private colour(tiles: Uint8Array, i: number, r: number, c: number): number {
    const t = tiles[i], [dark, speck, rock] = this.rows[r];
    if (r < SURF) return t === AIR ? (r >= SURF - 2 ? SKY_LOW : SKY) : TILE[t];
    if (!this.seen[i]) return (c * 7 + r * 13) % 11 === 0 ? speck : dark;
    // a gas pocket looks like the rock around it, here too
    return t === GAS ? rock : TILE[t] || dark;
  }

  /**
   * Only the tiles that changed since last time: each one opens up the SIGHT × SIGHT area around it.
   * Digging a block touches 25 pixels instead of the whole mine.
   */
  private update(changed: number[]) {
    const w = this.game.world, tiles = w.tiles, fresh = freshTiles(w.seed);
    const { open, seen, pix } = this;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (const i of changed) {
      const c = i % W, r = (i - c) / W;
      open[i] = tiles[i] !== fresh[i] ? 1 : 0;
      const a = Math.max(0, c - SIGHT), b = Math.min(W - 1, c + SIGHT), top = Math.max(0, r - SIGHT), bot = Math.min(H - 1, r + SIGHT);
      for (let rr = top; rr <= bot; rr++) {
        for (let cc = a; cc <= b; cc++) {
          const k = rr * W + cc;
          if (open[i]) seen[k] = 1;
          pix[k] = this.colour(tiles, k, rr, cc);
        }
      }
      x0 = Math.min(x0, a); x1 = Math.max(x1, b); y0 = Math.min(y0, top); y1 = Math.max(y1, bot);
    }
    changed.length = 0;
    // only the changed rectangle goes to the picture
    this.pic.getContext("2d")!.putImageData(this.img, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }

  /** The whole mine from scratch (a new mine, or a save loaded). */
  private build() {
    const w = this.game.world, tiles = w.tiles, fresh = freshTiles(w.seed);
    this.builtFor = w;
    // from now on the mine keeps a list of what changes, so the map only redraws that
    w.changed = [];
    const { open, seen, tmp, pix } = this;
    // what the players changed: dug out, beams put down, lava that flowed
    for (let i = 0; i < tiles.length; i++) open[i] = tiles[i] !== fresh[i] ? 1 : 0;
    // everything within SIGHT tiles of a change has been seen: a sliding window along the rows, then down the columns
    for (let r = 0; r < H; r++) {
      const o = r * W;
      let n = 0;
      for (let c = 0; c < SIGHT; c++) n += open[o + c];
      for (let c = 0; c < W; c++) {
        if (c + SIGHT < W) n += open[o + c + SIGHT];
        tmp[o + c] = n > 0 ? 1 : 0;
        if (c - SIGHT >= 0) n -= open[o + c - SIGHT];
      }
    }
    for (let c = 0; c < W; c++) {
      let n = 0;
      for (let r = 0; r < SIGHT; r++) n += tmp[r * W + c];
      for (let r = 0; r < H; r++) {
        if (r + SIGHT < H) n += tmp[(r + SIGHT) * W + c];
        // the sky and the top row of the ground are always in view
        seen[r * W + c] = n > 0 || r <= SURF ? 1 : 0;
        if (r - SIGHT >= 0) n -= tmp[(r - SIGHT) * W + c];
      }
    }
    for (let r = 0, i = 0; r < H; r++) for (let c = 0; c < W; c++, i++) pix[i] = this.colour(tiles, i, r, c);
    this.pic.getContext("2d")!.putImageData(this.img, 0, 0);
  }

  // ---------------------------------------------------------------- drawing

  /** Where a tank is right now (tiles), halfway through a move too. */
  private spot(i: number): [number, number] {
    const t = this.game.players[i], m = t.move;
    return [t.col + 0.5 + (m ? m.dc * m.p : 0), t.row + 0.5 + (m ? m.dr * m.p : 0)];
  }

  /** Sizes a canvas to its box on screen (sharp on high-density screens). */
  private fit(canvas: HTMLCanvasElement) {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return { g: canvas.getContext("2d")!, w, h, dpr };
  }

  private drawMini() {
    const { g, w, h, dpr } = this.fit(this.mini);
    const s = this.miniScale * dpr;
    const [mx, my] = this.spot(this.game.me);
    // centred on your tank, but never past the edges of the mine (the sky shows at the top)
    const vw = w / s, vh = h / s;
    const x0 = Math.min(W - vw, Math.max(0, mx - vw / 2)), y0 = Math.min(H - vh, Math.max(0, my - vh / 2));
    this.paint(g, w, h, x0, y0, s, dpr, false);
  }

  private drawBig(canvas: HTMLCanvasElement) {
    const { g, w, h, dpr } = this.fit(canvas);
    const v = this.view;
    if (v.follow) [v.cx, v.cy] = this.spot(this.game.me);
    v.s = Math.min(BIG.max, Math.max(this.minScale(canvas), v.s));
    const s = v.s * dpr, vw = w / s, vh = h / s;
    // when the whole width (or height) fits it stays in the middle; otherwise the view stays inside the mine
    v.cx = vw >= W ? W / 2 : Math.min(W - vw / 2, Math.max(vw / 2, v.cx));
    v.cy = vh >= H ? H / 2 : Math.min(H - vh / 2, Math.max(vh / 2, v.cy));
    // only draw again when something on it changed (the SOS dot blinks)
    const g2 = this.game;
    const key = [w, h, v.cx.toFixed(2), v.cy.toFixed(2), s.toFixed(3), this.game.world.version, g2.players.map((_, i) => this.spot(i).join()).join(";"),
      g2.beacons.length, g2.crates.length, g2.worm ? g2.worm.segs.join() : "", g2.lost ? (performance.now() / 80) | 0 : ""].join("|");
    if (key === this.lastBig) return;
    this.lastBig = key;
    this.paint(g, w, h, v.cx - vw / 2, v.cy - vh / 2, s, dpr, true);
  }

  /**
   * Draws the mine from tile (x0, y0) at `s` pixels per tile, with the buildings, teleports, crates you've seen,
   * a trapped miner, the worm and the tanks on top. `big` adds the names of the buildings and the layers.
   */
  private paint(g: CanvasRenderingContext2D, w: number, h: number, x0: number, y0: number, s: number, d: number, big: boolean) {
    const game = this.game;
    const X = (c: number) => (c - x0) * s, Y = (r: number) => (r - y0) * s;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#07080c";
    g.fillRect(0, 0, w, h);
    g.imageSmoothingEnabled = false;
    g.drawImage(this.pic, x0, y0, w / s, h / s, 0, 0, w, h);
    const dot = (x: number, y: number, r: number, fill: string, line = "#000c") => {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fillStyle = fill;
      g.fill();
      g.lineWidth = Math.max(d, r * 0.3);
      g.strokeStyle = line;
      g.stroke();
    };
    const text = (t: string, x: number, y: number, size: number, color = "#fff", align: CanvasTextAlign = "center", base: CanvasTextBaseline = "bottom") => {
      g.font = `800 ${Math.round(size * d)}px system-ui, sans-serif`;
      g.textAlign = align;
      g.textBaseline = base;
      g.lineJoin = "round";
      g.lineWidth = 4 * d;
      g.strokeStyle = "#000c";
      g.strokeText(t, x, y);
      g.fillStyle = color;
      g.fillText(t, x, y);
    };

    // the layers: a dashed line and a name where each one starts (big map)
    if (big) {
      LAYERS.forEach((l, i) => {
        const y = Y(SURF + l.from);
        if (y < -30 * d || y > h) return;
        if (i > 0) {
          g.strokeStyle = "#ffffff38";
          g.lineWidth = d;
          g.setLineDash([6 * d, 6 * d]);
          g.beginPath();
          g.moveTo(0, y);
          g.lineTo(w, y);
          g.stroke();
          g.setLineDash([]);
        }
        const known = game.stats.layers.includes(i);
        text(`${l.from * METERS_PER_TILE} m · ${known ? l.name : "???"}`, 10 * d, y + 6 * d, 13, known ? "#fff" : "#ffffff90", "left", "top");
      });
    }

    // the buildings on the surface
    for (const b of BUILDINGS) {
      const x = X(b.c0), bw = (b.c1 - b.c0 + 1) * s, bh = Math.max(3 * d, 2.6 * s), y = Y(SURF) - bh;
      if (x > w || x + bw < 0) continue;
      g.fillStyle = BUILDING_COLORS[b.key] ?? "#ccc";
      g.fillRect(x, y, bw, bh);
      g.fillStyle = "#0006";
      g.fillRect(x, y + bh * 0.72, bw, bh * 0.28);
      // its name above it, only when it fits between the neighbours (zoomed in far enough)
      if (big) {
        g.font = `800 ${Math.round(12 * d)}px system-ui, sans-serif`;
        if (g.measureText(b.name).width <= bw + 3 * s) text(b.name, x + bw / 2, y - 3 * d, 12);
      }
    }

    // crates you have been near
    const cs = Math.max(2 * d, s * 0.7);
    g.fillStyle = "#ffcf3a";
    for (const k of game.crates) if (this.seen[k.r * W + k.c]) g.fillRect(X(k.c + 0.5) - cs / 2, Y(k.r + 0.5) - cs / 2, cs, cs);
    // teleports: the layer checkpoints (violet) and your lift beacons (cyan diamonds)
    for (const [c, r] of Object.values(game.checkpoints)) dot(X(c + 0.5), Y(r + 0.5), Math.max(2.5 * d, s * 0.45), "#b48cff");
    for (const [c, r] of game.beacons) {
      const x = X(c + 0.5), y = Y(r + 0.5), k = Math.max(3.5 * d, s * 0.6);
      g.beginPath();
      g.moveTo(x, y - k); g.lineTo(x + k, y); g.lineTo(x, y + k); g.lineTo(x - k, y); g.closePath();
      g.fillStyle = "#3fe0ff";
      g.fill();
      g.strokeStyle = "#000c";
      g.lineWidth = d;
      g.stroke();
    }
    // a miner calling for help
    if (game.lost) {
      const x = X(game.lost.c + 0.5), y = Y(game.lost.r + 0.5);
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 160);
      dot(x, y, Math.max(3 * d, s * 0.6) * (1 + pulse * 0.5), "#ff3b3b", "#fff");
      if (big) text("SOS", x, y - Math.max(8 * d, s), 12, "#ff9a9a");
    }
    // the Magma Worm, while it is out
    if (game.worm) {
      g.fillStyle = "#ff4a1a";
      const ws = Math.max(2 * d, s);
      for (const [c, r] of game.worm.segs) g.fillRect(X(c + 0.5) - ws / 2, Y(r + 0.5) - ws / 2, ws, ws);
    }

    // the tanks, yours last so it is on top
    const order = game.players.map((_, i) => i).sort((a, b) => (a === game.me ? 1 : b === game.me ? -1 : a - b));
    for (const i of order) {
      const t = game.players[i];
      const [cx, cy] = this.spot(i);
      const x = X(cx), y = Y(cy), r = Math.max((big ? 5 : 3.5) * d, s * 0.7);
      if (i === game.me) {
        // a soft glow so you find yourself at a glance
        g.beginPath();
        g.arc(x, y, r * 2.2, 0, Math.PI * 2);
        g.fillStyle = "#ffd21f40";
        g.fill();
      }
      const paint = t.paint.hull ? paintById(t.paint.hull)?.color : undefined;
      dot(x, y, r, paint ?? (i === 0 ? "#ffd21f" : "#5ec8ff"), "#fff");
      // a little arrow: the way it faces
      const [dx, dy] = t.dir === "left" ? [-1, 0] : t.dir === "right" ? [1, 0] : t.dir === "up" ? [0, -1] : [0, 1];
      g.beginPath();
      g.moveTo(x + dx * r * 2, y + dy * r * 2);
      g.lineTo(x + dx * r * 1.1 - dy * r * 0.65, y + dy * r * 1.1 + dx * r * 0.65);
      g.lineTo(x + dx * r * 1.1 + dy * r * 0.65, y + dy * r * 1.1 - dx * r * 0.65);
      g.closePath();
      g.fillStyle = "#fff";
      g.fill();
      if (game.players.length > 1) text(`P${i + 1}`, x, y - r - 3 * d, big ? 13 : 10, i === 0 ? "#ffd21f" : "#5ec8ff");
    }
  }

  // ---------------------------------------------------------------- the big map

  /** The zoom (CSS px per tile) where the whole mine fits in the canvas. */
  private minScale(canvas: HTMLCanvasElement) {
    return Math.min(canvas.clientWidth / W, canvas.clientHeight / H);
  }

  /** The big map was opened in `canvas`: mouse wheel and pinch zoom, dragging moves it. */
  attach(canvas: HTMLCanvasElement) {
    this.bigCanvas = canvas;
    this.lastBig = "";
    this.pointers.clear();
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.zoomAt(e.deltaY < 0 ? 1.25 : 0.8, e.offsetX, e.offsetY);
    }, { passive: false });
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (this.pointers.size === 1) this.pinched = false;
    });
    canvas.addEventListener("pointermove", (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      if (this.pointers.size >= 2) {
        // two fingers: pinch to zoom around the point between them
        const [a, b] = [...this.pointers.values()];
        const before = Math.hypot(a.x - b.x, a.y - b.y);
        p.x = e.offsetX; p.y = e.offsetY;
        const after = Math.hypot(a.x - b.x, a.y - b.y);
        if (before > 0 && after > 0) this.zoomAt(after / before, (a.x + b.x) / 2, (a.y + b.y) / 2);
        this.pinched = true;
        return;
      }
      // one finger or the mouse: drag the map (not right after a pinch, so it doesn't jump)
      if (!this.pinched) {
        this.view.cx -= (e.offsetX - p.x) / this.view.s;
        this.view.cy -= (e.offsetY - p.y) / this.view.s;
        this.view.follow = false;
      }
      p.x = e.offsetX; p.y = e.offsetY;
    });
    const up = (e: PointerEvent) => this.pointers.delete(e.pointerId);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
  }

  /** The big map was closed. */
  detach() {
    this.bigCanvas = null;
    this.pointers.clear();
  }

  /** Zooms by `k`, keeping the point under (x, y) (CSS px in the canvas; the middle if left out) where it is. */
  zoomAt(k: number, x?: number, y?: number) {
    const c = this.bigCanvas, v = this.view;
    if (!c) return;
    const cw = c.clientWidth, ch = c.clientHeight;
    const px = x ?? cw / 2, py = y ?? ch / 2;
    const tx = v.cx + (px - cw / 2) / v.s, ty = v.cy + (py - ch / 2) / v.s;
    const s = Math.min(BIG.max, Math.max(this.minScale(c), v.s * k));
    if (x !== undefined) {
      // zooming at the mouse moves the view; zooming with the buttons keeps following your tank
      v.cx = tx - (px - cw / 2) / s;
      v.cy = ty - (py - ch / 2) / s;
      v.follow = false;
    }
    v.s = s;
  }

  /** Moves the big map a bit (keys, controller). */
  pan(dc: number, dr: number) {
    if (!this.bigCanvas) return;
    const step = Math.max(3, 140 / this.view.s);
    this.view.cx += dc * step;
    this.view.cy += dr * step;
    this.view.follow = false;
  }

  /** Back to your tank, following it again. */
  centre() {
    this.view.follow = true;
    if (this.view.s < 4) this.view.s = BIG.start;
  }

  /** The whole mine on screen. */
  whole() {
    if (!this.bigCanvas) return;
    this.view = { cx: W / 2, cy: H / 2, s: this.minScale(this.bigCanvas), follow: false };
  }
}
