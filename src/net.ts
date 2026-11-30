// Online co-op for two: a direct connection between the host's and the guest's computer (WebRTC).
// The host runs the real game and saves it; the guest sends what they press and gets back where
// everything is, 15 times a second. The guest's own save stays untouched while they are away.
//
// Setting up the connection goes through a short-lived Firestore room (see cloud.ts). Everything
// that arrives over the connection is checked before it is used: the other side could be anyone
// who has the code.
import { ACHIEVEMENTS, type AchievementDef } from "./achievements";
import { BEACONS, SKILL_IDS, SKILL_SLOTS, TOOL_PRICE, UPGRADES, type SkillId } from "./config";
import { cloud } from "./cloud";
import { DIRS, Tank, type Dir, type Floater, type Game, type SaveData, type Tone } from "./game";
import { BARS, ITEMS } from "./items";
import { PAINT_PARTS, hornById, moleHatById, stickerById } from "./paint";
import { AIR, H, LAVA, LAYERS, SUPPORT, W } from "./world";

const ICE: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
/** Seconds between two updates from the host. */
const SNAPSHOT = 1 / 15;
/** Room codes: 6 letters and digits without look-alikes (no 0/O, 1/I). */
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** The guest sends small messages only; anything bigger is ignored. */
const MAX_GUEST_MSG = 4000;
const MAX_HOST_MSG = 600000;
const CONNECT_TIMEOUT = 25000;

const isInt = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const isDir = (v: unknown): v is Dir => typeof v === "string" && v in DIRS;
const TONES = ["warn", "good"];

/**
 * What the guest may ask the host to do with the guest's tank: the method and a check of its
 * arguments (returns the arguments to use, or null to refuse).
 */
const COMMANDS: Record<string, (a: unknown[]) => unknown[] | null> = {
  sell: (a) => (a[0] == null ? [] : typeof a[0] === "string" && a[0] in ITEMS ? [a[0]] : null),
  buyTool: (a) => (typeof a[0] === "string" && a[0] in TOOL_PRICE ? [a[0]] : null),
  buyLed: () => [],
  buyBoost: () => [],
  tryBoost: () => [],
  tryScan: () => [],
  deliverContract: (a) => (isInt(a[0], 0, 2) ? [a[0]] : null),
  equipSkill: (a) => (isInt(a[0], 0, SKILL_SLOTS - 1) && (a[1] === null || SKILL_IDS.includes(a[1] as SkillId)) ? [a[0], a[1]] : null),
  tryOverdrive: () => [],
  tryWater: () => [],
  buyWater: () => [],
  honk: () => [],
  buyMole: () => [],
  setShadow: (a) => (typeof a[0] === "boolean" ? [a[0]] : null),
  setCrown: (a) => (typeof a[0] === "boolean" ? [a[0]] : null),
  setPickaxe: (a) => (typeof a[0] === "boolean" ? [a[0]] : null),
  buyMoleHat: (a) => (typeof a[0] === "string" && moleHatById(a[0]) ? [a[0]] : null),
  setMoleHat: (a) => (a[0] === null || (typeof a[0] === "string" && moleHatById(a[0])) ? [a[0]] : null),
  smelt: (a) => (typeof a[0] === "string" && BARS.some((b) => b.bar === a[0]) && isInt(a[1], 1, 100) ? [a[0], a[1]] : null),
  buySticker: (a) => (typeof a[0] === "string" && stickerById(a[0]) ? [a[0]] : null),
  setSticker: (a) => (a[0] === null || (typeof a[0] === "string" && stickerById(a[0])) ? [a[0]] : null),
  buyHorn: (a) => (typeof a[0] === "string" && hornById(a[0]) ? [a[0]] : null),
  setHorn: (a) => (typeof a[0] === "string" && hornById(a[0]) ? [a[0]] : null),
  removeBeacon: (a) => (isInt(a[0], 0, BEACONS - 1) ? [a[0]] : null),
  buyScanner: () => [],
  buyOverdrive: () => [],
  upgradeSkill: (a) => (SKILL_IDS.includes(a[0] as SkillId) ? [a[0]] : null),
  teleportTo: (a) => (isInt(a[0], 1, LAYERS.length - 1) ? [a[0]] : null),
  buyPaint: (a) => (typeof a[0] === "string" && a[0].length < 40 ? [a[0]] : null),
  setPaint: (a) => (PAINT_PARTS.some((p) => p.key === a[0]) && (a[1] === null || (typeof a[1] === "string" && a[1].length < 40)) ? [a[0], a[1]] : null),
  refuel: () => [],
  repair: () => [],
  buyUpgrade: (a) => (UPGRADES.some((u) => u.key === a[0]) ? [a[0]] : null),
  tow: () => [],
  respawn: () => [],
  useItem: (a) => (isInt(a[0], 0, 29) ? [a[0]] : null),
  drop: (a) => (isInt(a[0], 0, 29) && (a[1] == null || isInt(a[1], 1, 1e6)) ? [a[0], a[1] ?? undefined] : null),
  moveSlot: (a) => (isInt(a[0], 0, 29) && isInt(a[1], 0, 29) ? [a[0], a[1]] : null),
  towMate: () => [],
  buyTowCable: () => [],
  teleportBeacon: (a) => (isInt(a[0], 0, BEACONS - 1) ? [a[0]] : null),
};

export interface NetHooks {
  /** The co-op screen should show the new state. */
  changed: () => void;
  toast: (msg: string, tone?: Tone) => void;
  /** Guest: the host's game arrived; switch to it (keep your own save safe first). */
  enterGuest: () => void;
  /** Guest: back to your own game. */
  leaveGuest: () => void;
  /** Guest: a layer reached for the first time, an achievement, or your tank got stuck. */
  layer: (l: number) => void;
  achievement: (a: AchievementDef, tier: number, reward: number) => void;
  stranded: (why: "fuel" | "hull") => void;
  /** Guest: a find of yours (fossil, relic or crate): play the ping. */
  ping: (kind: "relic" | "crate") => void;
  /** Guest: the host honked. */
  horn: (kind: string) => void;
}

export class Net {
  role: "host" | "guest" | null = null;
  code = "";
  status = "";
  /** The other player's first name. */
  friend: string | null = null;
  private pc: RTCPeerConnection | null = null;
  private ch: RTCDataChannel | null = null;
  private stopRoom: (() => void) | null = null;
  private timer = 0;
  private since = 0;
  private lastShared = "";
  /** Host: what the guest is pressing. */
  guestDir: Dir | null = null;
  /** Guest: what we last sent. */
  private sentDir: Dir | null | undefined = undefined;
  private sentAt = 0;
  /** Host: commands from the guest in the last second (to ignore floods). */
  private budget = { t: 0, n: 0 };
  /** Guest: the original game methods, wrapped to also send the command to the host. */
  private wrapped: string[] = [];

  constructor(private game: Game, private hooks: NetHooks) {}

  /** Connected and playing together. */
  get active() { return this.ch?.readyState === "open"; }
  get busy() { return this.role !== null; }

  // ---------------------------------------------------------------- host

  async host() {
    if (this.role || !cloud.user) return;
    this.role = "host";
    this.code = randomCode();
    this.setStatus("Opening a room…");
    try {
      const pc = this.newPeer();
      this.bind(pc.createDataChannel("game", { ordered: true }));
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      if (this.pc !== pc) return; // stopped in the meantime
      this.stopRoom = await cloud.createRoom(this.code, pc.localDescription!.sdp, (answer, name) => {
        if (this.pc !== pc) return;
        this.friend = clean(name);
        this.setStatus(`${this.friend} is joining…`);
        pc.setRemoteDescription({ type: "answer", sdp: answer }).catch(() => this.fail("Couldn't connect to your friend."));
      });
      this.setStatus("Waiting for your friend to join with this code…");
    } catch {
      this.fail("Couldn't open a room. Check your internet connection.");
    }
  }

  // ---------------------------------------------------------------- guest

  async join(code: string) {
    if (this.role || !cloud.user) return;
    this.role = "guest";
    this.code = code;
    this.setStatus("Looking for the game…");
    try {
      const room = await cloud.readRoom(code);
      if (!room) return this.fail("There's no open game with that code.");
      this.friend = clean(room.name);
      const pc = this.newPeer();
      pc.ondatachannel = (e) => this.bind(e.channel);
      await pc.setRemoteDescription({ type: "offer", sdp: room.offer });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      if (this.pc !== pc) return;
      await cloud.answerRoom(code, pc.localDescription!.sdp);
      this.setStatus(`Connecting to ${this.friend}…`);
      this.timer = window.setTimeout(() => { if (!this.active) this.fail("Couldn't connect. Your networks may block direct connections."); }, CONNECT_TIMEOUT);
    } catch {
      this.fail("Couldn't join that game.");
    }
  }

  /** Stops hosting or leaves the game. */
  leave(quiet = false) {
    if (!this.role) return;
    this.send({ t: "bye" });
    this.end(quiet ? "" : this.role === "host" ? "Stopped hosting." : "You left the game.");
  }

  // ---------------------------------------------------------------- connection

  private newPeer() {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    this.pc = pc;
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return;
      if (pc.connectionState === "failed" || pc.connectionState === "closed") this.end(this.active ? "The connection was lost." : "Couldn't connect.");
    };
    return pc;
  }

  private bind(ch: RTCDataChannel) {
    this.ch = ch;
    ch.onopen = () => this.opened();
    ch.onclose = () => { if (this.ch === ch) this.end(this.role === "host" ? `${this.friend ?? "Your friend"} left the game.` : "The host closed the game."); };
    ch.onmessage = (e) => this.receive(e.data);
  }

  private opened() {
    clearTimeout(this.timer);
    if (this.role === "host") {
      // the room has done its job
      this.stopRoom?.();
      this.stopRoom = null;
      void cloud.deleteRoom(this.code);
      const g = this.game;
      if (g.addPlayer(true) < 0) return this.leave();
      g.log = { tiles: [], floaters: [] };
      this.lastShared = "";
      const { mate: _mate, ...save } = g.toSave();
      this.send({ t: "hello", save, tanks: [g.netTank(0), g.netTank(1)] });
      this.setStatus(`Playing with ${this.friend ?? "your friend"}.`);
      this.hooks.toast(`${this.friend ?? "Your friend"} joined your game!`, "good");
    } else this.setStatus(`Joining ${this.friend ?? "the game"}…`);
  }

  /** Ends the session on this side and puts everything back. */
  private end(msg: string) {
    const role = this.role;
    if (!role) return;
    clearTimeout(this.timer);
    this.stopRoom?.();
    this.stopRoom = null;
    if (role === "host") void cloud.deleteRoom(this.code);
    const ch = this.ch, pc = this.pc;
    this.ch = null;
    this.pc = null;
    try { ch?.close(); } catch { /* already closed */ }
    try { pc?.close(); } catch { /* already closed */ }
    this.role = null;
    this.code = "";
    this.friend = null;
    this.guestDir = null;
    this.sentDir = undefined;
    const g = this.game;
    if (role === "host") {
      g.log = null;
      // the guest's tank leaves; its cargo stays behind in a crate
      const i = g.players.findIndex((p) => p.remote);
      if (i > 0) g.removePlayer(i);
    } else if (g.me !== 0) {
      this.unwrap();
      this.hooks.leaveGuest();
    }
    this.setStatus("");
    if (msg) this.hooks.toast(msg, "warn");
  }

  private fail(msg: string) {
    this.end("");
    this.hooks.toast(msg, "warn");
  }

  private setStatus(s: string) {
    this.status = s;
    this.hooks.changed();
  }

  private send(msg: object) {
    if (this.ch?.readyState !== "open") return;
    try {
      this.ch.send(JSON.stringify(msg));
    } catch {
      // the channel closed while sending: onclose ends the session
    }
  }

  private receive(data: unknown) {
    if (typeof data !== "string" || data.length > (this.role === "host" ? MAX_GUEST_MSG : MAX_HOST_MSG)) return;
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (!m || typeof m !== "object") return;
    if (m.t === "bye") return this.end(this.role === "host" ? `${this.friend ?? "Your friend"} left the game.` : "The host closed the game.");
    if (this.role === "host") this.fromGuest(m);
    else this.fromHost(m);
  }

  // ---------------------------------------------------------------- host side

  private fromGuest(m: Record<string, unknown>) {
    const g = this.game;
    const guest = g.players.findIndex((p) => p.remote);
    if (guest < 1) return;
    if (m.t === "in") {
      this.guestDir = isDir(m.d) ? m.d : null;
      return;
    }
    if (m.t === "do" && typeof m.m === "string" && Object.hasOwn(COMMANDS, m.m) && Array.isArray(m.a)) {
      // at most 20 commands a second; nobody clicks faster than that
      const now = performance.now();
      if (now - this.budget.t > 1000) this.budget = { t: now, n: 0 };
      if (++this.budget.n > 20) return;
      const args = COMMANDS[m.m](m.a.slice(0, 3));
      if (!args) return;
      const fn = (g as unknown as Record<string, (...a: unknown[]) => unknown>)[m.m];
      g.as(guest, () => fn.apply(g, args));
    }
  }

  /** Host, every frame: send the game state to the guest a few times a second. */
  tick(dt: number) {
    if (this.role !== "host" || !this.active) return;
    this.since += dt;
    if (this.since < SNAPSHOT) return;
    this.since = 0;
    const g = this.game;
    // only the shared progress: encoding the whole mine 15 times a second would cost the host a lot
    const shared = JSON.stringify({ ...g.sharedState(), stats: { layers: g.stats.layers, deepest: g.stats.deepest, found: g.stats.found } });
    const msg: Record<string, unknown> = {
      t: "s", tanks: [g.netTank(0), g.netTank(1)], clock: g.clock,
      cracks: [...g.cracks].map(([k, c]) => [k, Math.round(c.p * 100) / 100]),
      glint: g.glint ? { tiles: g.glint.tiles, left: g.glint.until - g.time } : null,
      worm: g.worm ? { segs: g.worm.segs, hp: g.worm.hp, hurt: g.worm.hurt } : null,
    };
    // the shared part (money, crates, …) only when it changed
    if (shared !== this.lastShared) {
      this.lastShared = shared;
      msg.shared = JSON.parse(shared);
    }
    if (g.log) {
      msg.tiles = g.log.tiles.splice(0);
      msg.floaters = g.log.floaters.splice(0);
    }
    this.send(msg);
  }

  /** Host: tell the guest something that happened to their tank or to the shared game. */
  toGuest(kind: "toast" | "layer" | "ach" | "stranded" | "ping" | "horn", data: Record<string, unknown>) {
    if (this.role === "host") this.send({ t: kind, ...data });
  }

  // ---------------------------------------------------------------- guest side

  private fromHost(m: Record<string, unknown>) {
    const g = this.game;
    switch (m.t) {
      case "hello": {
        if (!m.save || typeof m.save !== "object") return;
        this.hooks.enterGuest();
        g.me = 1;
        // the host's tank (0) and ours (1); restore() checks everything in the save
        g.players = [new Tank(true), new Tank(false)];
        g.restore(m.save as SaveData);
        g.players[0].remote = true;
        g.players[1].remote = false;
        if (Array.isArray(m.tanks)) m.tanks.slice(0, 2).forEach((t, i) => g.applyNetTank(i, t));
        this.wrap();
        this.setStatus(`Playing in ${this.friend ?? "your friend"}'s game. The host saves it.`);
        this.hooks.toast(`Joined ${this.friend ?? "your friend"}'s game!`, "good");
        return;
      }
      case "s": {
        if (g.me !== 1) return;
        if (Array.isArray(m.tanks)) m.tanks.slice(0, 2).forEach((t, i) => g.applyNetTank(i, t));
        if (typeof m.clock === "number" && Number.isFinite(m.clock)) g.clock = m.clock;
        const gl = m.glint as { tiles?: unknown; left?: unknown } | null;
        g.glint = gl && Array.isArray(gl.tiles) && typeof gl.left === "number"
          ? { tiles: gl.tiles.filter((k): k is number => isInt(k, 0, W * H - 1)).slice(0, 12), until: g.time + Math.min(60, gl.left) } : null;
        const wm = m.worm as { segs?: unknown; hp?: unknown; hurt?: unknown } | null;
        g.worm = wm && Array.isArray(wm.segs) && isInt(wm.hp, 0, 100)
          ? {
            segs: wm.segs.filter((p): p is [number, number] => Array.isArray(p) && isInt(p[0], 0, W - 1) && isInt(p[1], 0, H - 1)).slice(0, 12),
            hp: wm.hp, step: 0, spit: 0, bite: 0, hurt: typeof wm.hurt === "number" ? Math.min(1, wm.hurt) : 0, target: 0,
          } : null;
        if (g.worm && !g.worm.segs.length) g.worm = null;
        if (m.shared && typeof m.shared === "object") g.applyShared(m.shared as Partial<SaveData>);
        if (Array.isArray(m.tiles)) {
          // only digging (air) and support beams can change a tile
          for (const t of m.tiles.slice(0, 2000)) {
            if (Array.isArray(t) && isInt(t[0], 0, W * H - 1) && (t[1] === AIR || t[1] === SUPPORT || t[1] === LAVA)) g.world.set(t[0] % W, Math.floor(t[0] / W), t[1]);
          }
        }
        if (Array.isArray(m.cracks)) {
          g.cracks.clear();
          for (const c of m.cracks.slice(0, 500)) {
            if (Array.isArray(c) && isInt(c[0], 0, W * H - 1) && typeof c[1] === "number" && c[1] > 0 && c[1] < 1) g.cracks.set(c[0], { p: c[1], t: g.time });
          }
        }
        if (Array.isArray(m.floaters)) {
          for (const f of m.floaters.slice(0, 20) as Partial<Floater>[]) {
            if (typeof f?.x === "number" && typeof f.y === "number" && typeof f.text === "string" && typeof f.color === "string" && /^#[0-9a-f]{3,8}$/i.test(f.color)) {
              g.floaters.push({ x: f.x, y: f.y, text: f.text.slice(0, 40), color: f.color, life: Math.min(3, Number(f.life) || 1.4) });
            }
          }
        }
        return;
      }
      case "toast":
        if (typeof m.m === "string") this.hooks.toast(m.m.slice(0, 160), TONES.includes(m.tone as string) ? (m.tone as Tone) : undefined);
        return;
      case "layer":
        if (isInt(m.l, 1, LAYERS.length - 1)) this.hooks.layer(m.l);
        return;
      case "ach": {
        const a = ACHIEVEMENTS.find((x) => x.id === m.id);
        if (a && isInt(m.tier, 1, a.tiers.length)) this.hooks.achievement(a, m.tier, isInt(m.reward, 0, 1e9) ? m.reward : 0);
        return;
      }
      case "stranded":
        if (m.why === "fuel" || m.why === "hull") this.hooks.stranded(m.why);
        return;
      case "horn":
        if (typeof m.k === "string" && hornById(m.k)) this.hooks.horn(m.k);
        return;
      case "ping":
        if (m.k === "relic" || m.k === "crate") this.hooks.ping(m.k);
        return;
    }
  }

  /** Guest, every frame: tell the host what we are pressing (when it changes, and once a second anyway). */
  sendInput(dir: Dir | null) {
    if (this.role !== "guest" || !this.active) return;
    const now = performance.now();
    if (dir === this.sentDir && now - this.sentAt < 1000) return;
    this.sentDir = dir;
    this.sentAt = now;
    this.send({ t: "in", d: dir });
  }

  /**
   * Guest: shop purchases, the inventory and the rescue screen run on our copy of the game right
   * away (so the screen answers at once) and are sent to the host, whose answer then overrides ours.
   */
  private wrap() {
    const g = this.game as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const name of Object.keys(COMMANDS)) {
      const orig = g[name];
      g[name] = (...a: unknown[]) => {
        if (this.game.cur === this.game.me) this.send({ t: "do", m: name, a });
        return orig.apply(this.game, a);
      };
      this.wrapped.push(name);
    }
  }

  private unwrap() {
    const g = this.game as unknown as Record<string, unknown>;
    for (const name of this.wrapped) delete g[name];
    this.wrapped = [];
  }
}

/** Waits until the connection candidates are gathered (at most a few seconds), so one offer is enough. */
function gathered(pc: RTCPeerConnection) {
  return new Promise<void>((done) => {
    if (pc.iceGatheringState === "complete") return done();
    const t = setTimeout(done, 4000);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(t);
        done();
      }
    });
  });
}

function randomCode() {
  const r = crypto.getRandomValues(new Uint8Array(6));
  return [...r].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join("");
}

/** A name from the other side: plain text, short. */
const clean = (s: string) => s.replace(/[\u0000-\u001f<>]/g, "").slice(0, 40) || "Friend";
