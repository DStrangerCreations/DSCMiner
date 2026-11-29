// Game state and rules: driving, digging, fuel, wear, cargo and the shops.
import {
  ARMOR_WEAR, CARGO_SLOTS, CART, DRILL_POWER, FUEL, HULL, MAX_LEVEL, PHYS, START_MONEY, TANK_LITERS, UPGRADES,
  upgradePrice, type Levels, type UpgradeKey,
} from "./config";
import { ITEMS, ITEM_ORDER, type ItemId } from "./items";
import { AIR, BUILDINGS, SPAWN_X, SURF, W, World, diggable, hardnessOf, itemOf, layerOf, materialAt, type Building } from "./world";
import { clamp, fromBase64, toBase64 } from "./util";

export interface Input { left: boolean; right: boolean; up: boolean; down: boolean }
export interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }
export interface Floater { x: number; y: number; text: string; color: string; life: number }
export interface SaveData {
  v: 1; seed: number; money: number; levels: Levels; inv: ItemId[];
  fuel: number; hull: number; x: number; y: number; world: string;
}
type Dig = { c: number; r: number; dir: "down" | "left" | "right" };
export type Tone = "warn" | "good";

const EPS = 1e-6;

export class Game {
  world!: World;
  money!: number;
  levels!: Levels;
  inv!: ItemId[];
  fuel!: number;
  hull!: number;
  x!: number;
  y!: number;
  vx = 0;
  vy = 0;
  grounded = false;
  facing: 1 | -1 = 1;
  drillDown = false;
  dig: Dig | null = null;
  /** Dig progress (0-1) per tile index; cracks stay when you stop drilling. */
  cracks = new Map<number, number>();
  particles: Particle[] = [];
  floaters: Floater[] = [];
  spin = 0;
  wheel = 0;
  thrusting = false;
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
    this.inv = [];
    this.fuel = TANK_LITERS[0];
    this.hull = HULL.max;
    this.toSpawn();
  }

  private load(s: SaveData) {
    this.world = new World(s.seed, fromBase64(s.world));
    this.money = s.money;
    const l: Partial<Levels> = s.levels ?? {};
    this.levels = { drill: l.drill ?? 0, armor: l.armor ?? 0, tank: l.tank ?? 0, cargo: l.cargo ?? 0 };
    this.inv = s.inv.filter((id) => id in ITEMS);
    this.fuel = s.fuel;
    this.hull = s.hull;
    this.x = s.x;
    this.y = s.y;
  }

  toSave(): SaveData {
    return {
      v: 1, seed: this.world.seed, money: this.money, levels: { ...this.levels }, inv: [...this.inv],
      fuel: this.fuel, hull: this.hull, x: this.x, y: this.y, world: toBase64(this.world.tiles),
    };
  }

  private toSpawn() {
    this.x = SPAWN_X;
    this.y = SURF - CART.h;
    this.vx = this.vy = 0;
    this.dig = null;
    this.drillDown = false;
  }

  get tank() { return TANK_LITERS[this.levels.tank]; }
  get cargoCap() { return CARGO_SLOTS[this.levels.cargo]; }
  get underground() { return this.y + CART.h > SURF + 0.05; }
  get depth() { return Math.max(0, Math.floor(this.y + CART.h - SURF)); }
  get layer() { return layerOf(Math.floor(this.y + CART.h - 0.01)); }
  /** Hull points lost per second at the current depth. */
  get wearRate() { return HULL.wearBase * Math.pow(HULL.layerMult, this.layer) * ARMOR_WEAR[this.levels.armor]; }

  /** The shop the cart is parked in front of, if any. */
  building(): Building | null {
    if (this.underground || !this.grounded) return null;
    const cx = this.x + CART.w / 2;
    return BUILDINGS.find((b) => cx >= b.c0 && cx <= b.c1 + 1) ?? null;
  }

  // ---------------------------------------------------------------- simulation

  update(dt: number, inp: Input) {
    this.time += dt;
    const under = this.underground;
    // fuel only runs out underground; on the surface you can always drive to the pump
    const powered = !this.stranded && (!under || this.fuel > 0);
    this.thrusting = false;
    if (this.dig) this.updateDig(dt, inp, powered, under);
    if (!this.dig) this.updateDrive(dt, inp, powered, under);

    if (under && !this.stranded) {
      this.hull -= this.wearRate * dt;
      if (this.fuel <= 0) {
        this.fuel = 0;
        this.outTimer += dt;
      } else this.outTimer = 0;
      if (this.hull <= 0 || this.outTimer > 0.8) {
        this.stranded = true;
        this.hull = Math.max(0, this.hull);
        this.vx = 0;
        this.dig = null;
        this.onStranded(this.hull <= 0 ? "hull" : "fuel");
      }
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

    this.shake = Math.max(0, this.shake - dt * 4);
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += 18 * dt;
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

  private updateDig(dt: number, inp: Input, powered: boolean, under: boolean) {
    const d = this.dig!;
    const held = d.dir === "down" ? inp.down : d.dir === "right" ? inp.right : inp.left;
    const t = this.world.get(d.c, d.r);
    if (!held || !powered || !diggable(t)) {
      this.dig = null;
      return;
    }
    const key = d.r * W + d.c;
    const p = (this.cracks.get(key) ?? 0) + (dt * DRILL_POWER[this.levels.drill]) / hardnessOf(t, d.r);
    this.spin += dt * 6;
    this.shake = 1;
    if (under) this.fuel -= FUEL.dig * dt;
    // debris flies from the spot where the drill touches the block
    const hx = d.dir === "down" ? d.c + 0.5 : d.dir === "right" ? d.c + 0.05 : d.c + 0.95;
    const hy = d.dir === "down" ? d.r + 0.05 : d.r + 0.5;
    if (Math.random() < dt * 25) this.debris(hx, hy, t, d.r, 1);
    if (p >= 1) {
      this.cracks.delete(key);
      this.world.set(d.c, d.r, AIR);
      this.debris(d.c + 0.5, d.r + 0.5, t, d.r, 10);
      this.collect(itemOf(t), d.c + 0.5, d.r + 0.3);
      this.dig = null;
    } else this.cracks.set(key, p);
  }

  private updateDrive(dt: number, inp: Input, powered: boolean, under: boolean) {
    const ax = powered ? (inp.right ? 1 : 0) - (inp.left ? 1 : 0) : 0;
    if (ax) {
      // turning around brakes harder than coasting
      if (Math.sign(this.vx) === -ax) this.vx += ax * PHYS.friction * dt;
      this.vx += ax * PHYS.accel * dt;
      this.facing = ax > 0 ? 1 : -1;
      this.drillDown = false;
    } else {
      const f = (this.grounded ? PHYS.friction : PHYS.airFriction) * dt;
      this.vx = Math.abs(this.vx) <= f ? 0 : this.vx - Math.sign(this.vx) * f;
    }
    this.vx = clamp(this.vx, -PHYS.maxSpeed, PHYS.maxSpeed);
    this.thrusting = inp.up && powered;
    this.vy += PHYS.gravity * dt;
    if (this.thrusting) this.vy -= PHYS.thrust * dt;
    this.vy = clamp(this.vy, -PHYS.maxRise, PHYS.maxFall);

    // move one axis at a time and push back out of any tile we ran into
    this.x += this.vx * dt;
    if (this.hits()) {
      this.x = this.vx > 0 ? Math.floor(this.x + CART.w - EPS) - CART.w : Math.floor(this.x) + 1;
      this.vx = 0;
    }
    const fall = this.vy;
    this.y += this.vy * dt;
    this.grounded = false;
    if (this.hits()) {
      if (this.vy > 0) {
        this.y = Math.floor(this.y + CART.h - EPS) - CART.h;
        this.grounded = true;
        if (fall > HULL.fallSafe) this.hardLanding(fall);
      } else this.y = Math.floor(this.y) + 1;
      this.vy = 0;
    }
    this.wheel += (this.vx * dt) / 0.1;

    if (under) {
      if (ax) this.fuel -= FUEL.drive * dt;
      if (this.thrusting) this.fuel -= FUEL.thrust * dt;
    }
    if (this.thrusting && Math.random() < dt * 40) {
      this.particles.push({
        x: this.x + CART.w / 2 - this.facing * 0.18, y: this.y + CART.h, vx: (Math.random() - 0.5) * 1.2, vy: 3 + Math.random() * 2,
        life: 0.3, max: 0.3, color: Math.random() < 0.5 ? "#ffb02e" : "#ffe07a", size: 0.07,
      });
    }
    if (this.grounded && powered) this.tryDig(inp, ax);
  }

  private hits(): boolean {
    const c0 = Math.floor(this.x), c1 = Math.floor(this.x + CART.w - EPS);
    const r0 = Math.floor(this.y), r1 = Math.floor(this.y + CART.h - EPS);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (this.world.solid(c, r)) return true;
    return false;
  }

  private tryDig(inp: Input, ax: number) {
    const floorRow = Math.round(this.y + CART.h);
    if (inp.down) {
      const c = Math.floor(this.x + CART.w / 2);
      if (diggable(this.world.get(c, floorRow))) {
        this.x = c + (1 - CART.w) / 2; // line up with the shaft
        this.vx = 0;
        this.drillDown = true;
        this.dig = { c, r: floorRow, dir: "down" };
      }
      return;
    }
    if (ax) {
      const r = floorRow - 1;
      const c = ax > 0 ? Math.floor(this.x + CART.w + 0.05) : Math.floor(this.x - 0.05);
      const gap = ax > 0 ? c - (this.x + CART.w) : this.x - (c + 1);
      if (gap < 0.06 && diggable(this.world.get(c, r))) {
        this.vx = 0;
        this.dig = { c, r, dir: ax > 0 ? "right" : "left" };
      }
    }
  }

  private hardLanding(speed: number) {
    const dmg = (speed - HULL.fallSafe) * HULL.fallDamage * ARMOR_WEAR[this.levels.armor];
    this.hull -= dmg;
    if (dmg >= 3) this.onToast(`Hard landing! −${Math.round(dmg)} hull`, "warn");
    for (let i = 0; i < 8; i++) {
      this.particles.push({
        x: this.x + Math.random() * CART.w, y: this.y + CART.h, vx: (Math.random() - 0.5) * 3, vy: -Math.random() * 2,
        life: 0.5, max: 0.5, color: "#9c8c78", size: 0.06,
      });
    }
  }

  private debris(x: number, y: number, tile: number, row: number, n: number) {
    const item = itemOf(tile);
    const rock = itemOf(materialAt(row));
    for (let i = 0; i < n; i++) {
      const id = item && ITEMS[item].kind !== "rock" && Math.random() < 0.5 ? item : rock ?? item;
      this.particles.push({
        x, y, vx: (Math.random() - 0.5) * 4, vy: -Math.random() * 4,
        life: 0.4 + Math.random() * 0.4, max: 0.8, color: id ? ITEMS[id].color : "#777", size: 0.05 + Math.random() * 0.06,
      });
    }
  }

  private collect(item: ItemId | null, x: number, y: number) {
    if (!item) return;
    if (this.inv.length >= this.cargoCap) {
      if (this.time - this.warned.full > 2.5) {
        this.warned.full = this.time;
        this.onToast("Cargo full! Press I to drop some rocks.", "warn");
      }
      return;
    }
    this.inv.push(item);
    const def = ITEMS[item];
    if (def.kind !== "rock") this.floaters.push({ x, y, text: `+${def.name}`, color: def.color, life: 1.4 });
  }

  // ---------------------------------------------------------------- cargo & shops

  /** Items in the cart grouped by type, cheapest first. */
  counts(): [ItemId, number][] {
    const m = new Map<ItemId, number>();
    for (const id of this.inv) m.set(id, (m.get(id) ?? 0) + 1);
    return ITEM_ORDER.filter((id) => m.has(id)).map((id) => [id, m.get(id)!]);
  }

  cargoValue() {
    return this.inv.reduce((s, id) => s + ITEMS[id].value, 0);
  }

  drop(id: ItemId, all: boolean) {
    if (all) this.inv = this.inv.filter((x) => x !== id);
    else {
      const i = this.inv.lastIndexOf(id);
      if (i >= 0) this.inv.splice(i, 1);
    }
  }

  sell(id?: ItemId): number {
    const sold = this.inv.filter((x) => !id || x === id);
    const total = sold.reduce((s, x) => s + ITEMS[x].value, 0);
    this.inv = id ? this.inv.filter((x) => x !== id) : [];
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

  /** Rescue after running dry or breaking down: you lose your cargo and pay a fee. */
  tow() {
    this.money -= this.towFee();
    this.inv = [];
    this.fuel = Math.max(this.fuel, this.tank * 0.3);
    this.hull = Math.max(this.hull, 30);
    this.stranded = false;
    this.outTimer = 0;
    this.toSpawn();
  }
}
