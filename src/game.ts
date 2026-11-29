// Game state and rules: driving, digging, fuel, wear, cargo and the shops.
// The tank moves one tile at a time in four directions and turns to face where it goes.
import {
  ARMOR_WEAR, CARGO_SLOTS, DRILL_POWER, FUEL, HULL, MAX_LEVEL, PHYS, START_MONEY, TANK_LITERS, UPGRADES,
  upgradePrice, type Levels, type UpgradeKey,
} from "./config";
import { ITEMS, ITEM_ORDER, type ItemId } from "./items";
import { AIR, BUILDINGS, H, SPAWN_COL, SURF, W, World, diggable, hardnessOf, itemOf, layerOf, materialAt, type Building } from "./world";
import { fromBase64, toBase64 } from "./util";

export type Dir = "left" | "right" | "up" | "down";
export const DIRS: Record<Dir, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/** `dir` is the direction key pressed last (and still held). */
export interface Input { dir: Dir | null; up: boolean }
export interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number; grav: number }
export interface Floater { x: number; y: number; text: string; color: string; life: number }
/** One inventory slot: a stack of the same item. */
export interface Stack { id: ItemId; n: number }
/** Stack slots in the inventory (3 rows of 10). How much you can carry is counted in items, not stacks. */
export const STACK_SLOTS = 30;
export interface SaveData {
  v: 1; seed: number; money: number; levels: Levels; slots?: (Stack | null)[]; inv?: ItemId[];
  fuel: number; hull: number; x: number; y: number; world: string;
}
interface Move { dc: number; dr: number; p: number; fall: boolean }
interface Dig { c: number; r: number; dir: Dir }
export type Tone = "warn" | "good";

export class Game {
  world!: World;
  money!: number;
  levels!: Levels;
  slots!: (Stack | null)[];
  fuel!: number;
  hull!: number;
  /** The tile the tank is in (or moving out of). */
  col!: number;
  row!: number;
  dir: Dir = "right";
  private lastSide: Dir = "right";
  move: Move | null = null;
  dig: Dig | null = null;
  private fallSpeed = 0;
  /** Dig progress (0-1) per tile index; cracks stay when you stop drilling. */
  cracks = new Map<number, number>();
  particles: Particle[] = [];
  floaters: Floater[] = [];
  spin = 0;
  track = 0;
  shake = 0;
  time = 0;
  stranded = false;
  private outTimer = 0;
  private warned = { fuel: false, hull: false, full: -10 };

  onToast: (msg: string, tone?: Tone) => void = () => {};
  onStranded: (why: "fuel" | "hull") => void = () => {};

  constructor(save?: SaveData | null) {
    if (save) this.load(save);
    else this.reset();
  }

  reset(seed = Math.floor(Math.random() * 2 ** 31)) {
    this.world = new World(seed);
    this.money = START_MONEY;
    this.levels = { drill: 0, armor: 0, tank: 0, cargo: 0 };
    this.slots = emptySlots();
    this.fuel = TANK_LITERS[0];
    this.hull = HULL.max;
    this.stranded = false;
    this.cracks.clear();
    this.toSpawn();
  }

  private load(s: SaveData) {
    const tiles = fromBase64(s.world);
    // a save from an older, differently sized mine keeps its progress but gets a fresh mine
    const sameSize = tiles.length === W * H;
    this.world = new World(sameSize ? s.seed : Math.floor(Math.random() * 2 ** 31), sameSize ? tiles : undefined);
    this.money = s.money;
    const l: Partial<Levels> = s.levels ?? {};
    this.levels = { drill: l.drill ?? 0, armor: l.armor ?? 0, tank: l.tank ?? 0, cargo: l.cargo ?? 0 };
    this.slots = emptySlots();
    if (Array.isArray(s.slots)) {
      s.slots.slice(0, STACK_SLOTS).forEach((st, i) => {
        if (st && st.id in ITEMS && st.n > 0) this.slots[i] = { id: st.id, n: Math.floor(st.n) };
      });
    } else for (const id of s.inv ?? []) if (id in ITEMS) this.addItem(id); // older saves: a flat list
    this.fuel = s.fuel;
    this.hull = Math.max(1, s.hull);
    this.col = Math.floor(s.x + 0.5);
    this.row = Math.floor(s.y + 0.5);
    if (!sameSize || this.world.solid(this.col, this.row)) this.toSpawn();
  }

  toSave(): SaveData {
    return {
      v: 1, seed: this.world.seed, money: this.money, levels: { ...this.levels }, slots: this.slots.map((st) => (st ? { ...st } : null)),
      fuel: this.fuel, hull: this.hull, x: this.col, y: this.row, world: toBase64(this.world.tiles),
    };
  }

  private toSpawn() {
    this.col = SPAWN_COL;
    this.row = SURF - 1;
    this.move = null;
    this.dig = null;
    this.dir = "right";
    this.fallSpeed = 0;
  }

  /** Centre of the tank in tiles, including the part of a move already done. */
  get cx() { return this.col + 0.5 + (this.move ? this.move.dc * this.move.p : 0); }
  get cy() { return this.row + 0.5 + (this.move ? this.move.dr * this.move.p : 0); }
  get tank() { return TANK_LITERS[this.levels.tank]; }
  get cargoCap() { return CARGO_SLOTS[this.levels.cargo]; }
  get underground() { return this.cy > SURF; }
  get depth() { return Math.max(0, Math.floor(this.cy - SURF + 0.5)); }
  get layer() { return layerOf(Math.floor(this.cy)); }
  /** Hull points lost per second at the current depth. */
  get wearRate() { return HULL.wearBase * Math.pow(HULL.layerMult, this.layer) * ARMOR_WEAR[this.levels.armor]; }

  /** The shop the tank is parked in front of, if any. */
  building(): Building | null {
    if (this.move || this.row !== SURF - 1) return null;
    return BUILDINGS.find((b) => this.col >= b.c0 && this.col <= b.c1) ?? null;
  }

  // ---------------------------------------------------------------- simulation

  update(dt: number, inp: Input) {
    this.time += dt;
    const under = this.underground;
    // fuel only runs out underground; on the surface you can always drive to the pump
    const powered = !this.stranded && (!under || this.fuel > 0);
    if (!this.stranded) {
      if (this.move) this.updateMove(dt, under);
      else if (this.dig) this.updateDig(dt, inp, powered, under);
      if (!this.move && !this.dig) this.decide(inp, powered);
    }

    if (under && !this.stranded) {
      this.hull = Math.max(0, this.hull - this.wearRate * dt);
      if (this.fuel <= 0) {
        this.fuel = 0;
        this.outTimer += dt;
      } else this.outTimer = 0;
      if (!this.warned.fuel && this.fuel < this.tank * 0.2) {
        this.warned.fuel = true;
        this.onToast("Fuel low! Head back up.", "warn");
      }
      if (!this.warned.hull && this.hull < 30) {
        this.warned.hull = true;
        this.onToast("Hull damaged! Repair it at the Garage.", "warn");
      }
    } else if (!under) {
      this.warned.fuel = this.fuel < this.tank * 0.2;
      this.warned.hull = this.hull < 30;
    }
    if (!this.stranded && (this.hull <= 0 || this.outTimer > 0.8)) {
      this.stranded = true;
      this.dig = null;
      if (this.hull <= 0) this.explode();
      this.onStranded(this.hull <= 0 ? "hull" : "fuel");
    }

    this.shake = Math.max(0, this.shake - dt * 4);
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += 18 * p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const f of this.floaters) {
      f.life -= dt;
      f.y -= dt * 0.8;
    }
    this.floaters = this.floaters.filter((f) => f.life > 0);
  }

  /** Can the tank go up from where it is? Underground it drives up an open tunnel or drills into the rock above. */
  private canClimb(): boolean {
    if (this.row < SURF) return false; // on the surface there is no "up"
    const above = this.world.get(this.col, this.row - 1);
    return above === AIR || diggable(above);
  }

  /** Standing still on a tile: fall, or start the next move or dig. */
  private decide(inp: Input, powered: boolean) {
    const climbing = inp.up && powered && this.canClimb();
    // the tank stays put on the surface (even over its own hole) and inside a shaft or tunnel;
    // it only falls through open space with nothing around it, like a cave
    const held = this.row < SURF || this.world.solid(this.col - 1, this.row) || this.world.solid(this.col + 1, this.row);
    if (this.world.get(this.col, this.row + 1) === AIR && !held && !climbing) {
      if (this.fallSpeed === 0) this.fallSpeed = PHYS.fallStart;
      this.move = { dc: 0, dr: 1, p: 0, fall: true };
      return;
    }
    this.fallSpeed = 0;
    const d = inp.dir;
    if (!powered || !d) return;
    if (d === "up" && !this.canClimb()) return;
    this.dir = d;
    if (d === "left" || d === "right") this.lastSide = d;
    const [dc, dr] = DIRS[d];
    const t = this.world.get(this.col + dc, this.row + dr);
    if (t === AIR) this.move = { dc, dr, p: 0, fall: false };
    else if (diggable(t)) this.dig = { c: this.col + dc, r: this.row + dr, dir: d };
  }

  private updateMove(dt: number, under: boolean) {
    const m = this.move!;
    let speed: number;
    if (m.fall) {
      this.fallSpeed = Math.min(PHYS.maxFall, this.fallSpeed + PHYS.gravity * dt);
      speed = this.fallSpeed;
    } else {
      speed = m.dr < 0 ? PHYS.climb : PHYS.speed;
      this.track += speed * dt;
      this.spin += dt * 1.5;
      if (under) this.fuel -= (m.dr < 0 ? FUEL.climb : FUEL.drive) * dt;
      if (Math.random() < dt * 8) this.smoke();
    }
    m.p += speed * dt;
    if (m.p >= 1) {
      this.col += m.dc;
      this.row += m.dr;
      this.move = null;
      // back on the surface after climbing: level out again
      if (this.row === SURF - 1 && this.dir === "up") this.dir = this.lastSide;
    }
  }

  private updateDig(dt: number, inp: Input, powered: boolean, under: boolean) {
    const d = this.dig!;
    const t = this.world.get(d.c, d.r);
    if (inp.dir !== d.dir || !powered || !diggable(t)) {
      this.dig = null;
      return;
    }
    const key = d.r * W + d.c;
    const p = (this.cracks.get(key) ?? 0) + (dt * DRILL_POWER[this.levels.drill]) / hardnessOf(t, d.r);
    this.spin += dt * 6;
    this.shake = 1;
    if (under) this.fuel -= FUEL.dig * dt;
    const [dc, dr] = DIRS[d.dir];
    // debris flies from the spot where the drill touches the block
    const hx = this.col + 0.5 + dc * 0.55, hy = this.row + 0.5 + dr * 0.55;
    if (Math.random() < dt * 25) this.debris(hx, hy, t, d.r, 1);
    if (p >= 1) {
      this.cracks.delete(key);
      this.world.set(d.c, d.r, AIR);
      this.debris(d.c + 0.5, d.r + 0.5, t, d.r, 10);
      this.collect(itemOf(t), d.c + 0.5, d.r + 0.3);
      this.dig = null;
      this.move = { dc, dr, p: 0, fall: false }; // drive into the hole
    } else this.cracks.set(key, p);
  }

  private smoke() {
    const [dc, dr] = DIRS[this.dir];
    this.particles.push({
      x: this.cx - dc * 0.45, y: this.cy - dr * 0.45 - 0.2, vx: (Math.random() - 0.5) * 0.4, vy: -0.6 - Math.random() * 0.4,
      life: 0.7, max: 0.7, color: "#8c8f96", size: 0.06 + Math.random() * 0.05, grav: 0,
    });
  }

  private explode() {
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 5;
      this.particles.push({
        x: this.cx, y: this.cy, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 2,
        life: 0.6 + Math.random() * 0.6, max: 1.2, color: ["#ff8a1e", "#ffd21f", "#5a5d66", "#2a2d35"][i % 4], size: 0.08 + Math.random() * 0.1, grav: 1,
      });
    }
    this.shake = 3;
  }

  private debris(x: number, y: number, tile: number, row: number, n: number) {
    const item = itemOf(tile);
    const rock = itemOf(materialAt(row));
    for (let i = 0; i < n; i++) {
      const id = item && ITEMS[item].kind !== "rock" && Math.random() < 0.5 ? item : rock ?? item;
      this.particles.push({
        x, y, vx: (Math.random() - 0.5) * 4, vy: -Math.random() * 4,
        life: 0.4 + Math.random() * 0.4, max: 0.8, color: id ? ITEMS[id].color : "#777", size: 0.05 + Math.random() * 0.06, grav: 1,
      });
    }
  }

  private collect(item: ItemId | null, x: number, y: number) {
    if (!item) return;
    if (this.carried >= this.cargoCap) {
      if (this.time - this.warned.full > 2.5) {
        this.warned.full = this.time;
        this.onToast("Cargo full! Press I to drop some rocks.", "warn");
      }
      return;
    }
    this.addItem(item);
    const def = ITEMS[item];
    if (def.kind !== "rock") this.floaters.push({ x, y, text: `+${def.name}`, color: def.color, life: 1.4 });
  }

  // ---------------------------------------------------------------- cargo & shops

  /** Total number of items carried (this is what the cargo hold limits). */
  get carried() {
    return this.slots.reduce((s, st) => s + (st?.n ?? 0), 0);
  }

  /** Puts an item on its stack, or on the first free slot. */
  private addItem(id: ItemId) {
    const st = this.slots.find((x) => x?.id === id);
    if (st) st.n++;
    else {
      const i = this.slots.indexOf(null);
      if (i >= 0) this.slots[i] = { id, n: 1 };
    }
  }

  /** A few colours of what is in the hopper, for drawing the ore pile. */
  cargoColors(): string[] {
    return this.slots.flatMap((st) => (st ? Array(Math.min(st.n, 2)).fill(ITEMS[st.id].color) : [])).slice(0, 6);
  }

  /** Items in the tank grouped by type, cheapest first. */
  counts(): [ItemId, number][] {
    const m = new Map<ItemId, number>();
    for (const st of this.slots) if (st) m.set(st.id, (m.get(st.id) ?? 0) + st.n);
    return ITEM_ORDER.filter((id) => m.has(id)).map((id) => [id, m.get(id)!]);
  }

  cargoValue() {
    return this.slots.reduce((s, st) => s + (st ? st.n * ITEMS[st.id].value : 0), 0);
  }

  /** Throws away `amount` items from slot i (all of them when left out). */
  drop(i: number, amount?: number): Stack | null {
    const st = this.slots[i];
    if (!st) return null;
    const n = Math.max(1, Math.min(st.n, Math.floor(amount ?? st.n)));
    st.n -= n;
    if (st.n <= 0) this.slots[i] = null;
    return { id: st.id, n };
  }

  /** Moves a stack to another slot: swaps with what is there, or merges the same item. */
  moveSlot(from: number, to: number) {
    if (from === to) return;
    const a = this.slots[from], b = this.slots[to];
    if (a && b && a.id === b.id) {
      b.n += a.n;
      this.slots[from] = null;
    } else {
      this.slots[from] = b;
      this.slots[to] = a;
    }
  }

  sell(id?: ItemId): number {
    let total = 0;
    this.slots = this.slots.map((st) => {
      if (!st || (id && st.id !== id)) return st;
      total += st.n * ITEMS[st.id].value;
      return null;
    });
    this.money += total;
    return total;
  }

  refuelCost() { return Math.ceil((this.tank - this.fuel) * FUEL.price); }

  refuel() {
    const cost = this.refuelCost();
    if (cost <= this.money) {
      this.money -= cost;
      this.fuel = this.tank;
    } else {
      this.fuel += this.money / FUEL.price;
      this.money = 0;
    }
  }

  repairCost() { return Math.ceil((HULL.max - this.hull) * HULL.repairPrice); }

  repair() {
    const cost = this.repairCost();
    if (cost <= this.money) {
      this.money -= cost;
      this.hull = HULL.max;
    } else {
      this.hull += this.money / HULL.repairPrice;
      this.money = 0;
    }
  }

  buyUpgrade(key: UpgradeKey): boolean {
    const lvl = this.levels[key];
    const def = UPGRADES.find((u) => u.key === key)!;
    if (lvl >= MAX_LEVEL) return false;
    const price = upgradePrice(def, lvl + 1);
    if (this.money < price) return false;
    this.money -= price;
    this.levels[key] = lvl + 1;
    return true;
  }

  towFee() { return Math.min(Math.floor(this.money), Math.round(25 + this.depth * 0.6)); }

  /** Out of fuel: a tow truck pulls you to the garage. You lose your cargo and pay a fee. */
  tow() {
    this.money -= this.towFee();
    this.slots = emptySlots();
    this.fuel = Math.max(this.fuel, this.tank * 0.3);
    this.stranded = false;
    this.outTimer = 0;
    this.toSpawn();
  }

  /** Destroyed: you respawn at the garage with a patched-up hull, but the cargo is gone. */
  respawn() {
    this.slots = emptySlots();
    this.hull = HULL.max;
    this.fuel = Math.max(this.fuel, this.tank * 0.3);
    this.stranded = false;
    this.outTimer = 0;
    this.toSpawn();
  }
}

const emptySlots = (): (Stack | null)[] => new Array(STACK_SLOTS).fill(null);
