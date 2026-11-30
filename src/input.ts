// Controllers (gamepads) and which player each input device belongs to.
// Player 1 plays with the keyboard and every controller, until a second player joins with one
// device of their own (a controller, or the keyboard): from then on that device is player 2's.
import type { Dir } from "./game";

/** The keyboard, or a controller by its slot number. */
export type Device = "kb" | number;

/** Standard gamepad buttons (the Xbox names; PlayStation: A = ✕, B = ○, X = □, Y = △). */
export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;

const DEAD = 0.45;
/** Menu navigation repeats while a direction is held: first after this delay, then at this interval. */
const REPEAT = { first: 0.38, every: 0.12 };

interface PadState { buttons: boolean[]; dir: Dir | null; navDir: Dir | null; navNext: number }

export interface PadHandlers {
  /** A button went down on a controller. */
  button: (pad: number, button: number) => void;
  /** A direction was pushed (and repeats while held): for moving through menus. */
  nav: (pad: number, dir: Dir) => void;
}

/** The direction a controller points: the d-pad, or else the left stick (whichever axis is pushed furthest). */
function padDir(p: Gamepad): Dir | null {
  const b = (i: number) => !!p.buttons[i]?.pressed;
  if (b(PAD.UP)) return "up";
  if (b(PAD.DOWN)) return "down";
  if (b(PAD.LEFT)) return "left";
  if (b(PAD.RIGHT)) return "right";
  const x = p.axes[0] ?? 0, y = p.axes[1] ?? 0;
  if (Math.max(Math.abs(x), Math.abs(y)) < DEAD) return null;
  return Math.abs(x) > Math.abs(y) ? (x < 0 ? "left" : "right") : y < 0 ? "up" : "down";
}

export class Controls {
  private pads = new Map<number, PadState>();
  /** The device player 2 uses, or null without a second player on this computer. */
  p2: Device | null = null;
  /** A controller was the last thing used (for the button hints and the focus ring in menus). */
  padMode = false;
  onPadMode: (on: boolean) => void = () => {};

  constructor() {
    // mouse or keyboard use switches the hints back
    const off = () => this.setPadMode(false);
    addEventListener("pointerdown", off);
    addEventListener("keydown", off);
    addEventListener("gamepaddisconnected", (e) => this.pads.delete(e.gamepad.index));
  }

  private setPadMode(on: boolean) {
    if (this.padMode === on) return;
    this.padMode = on;
    document.body.classList.toggle("pad", on);
    this.onPadMode(on);
  }

  /** Which player (0 or 1) a device belongs to. */
  owner(d: Device) { return d === this.p2 ? 1 : 0; }

  /** Controllers that are plugged in right now. */
  connected(): number[] {
    return [...navigator.getGamepads?.() ?? []].filter((p): p is Gamepad => !!p && p.connected).map((p) => p.index);
  }

  /** Reads every controller: calls the handlers for new presses, and remembers where each one points. */
  poll(now: number, h: PadHandlers) {
    const t = now / 1000;
    for (const p of navigator.getGamepads?.() ?? []) {
      if (!p || !p.connected) continue;
      let s = this.pads.get(p.index);
      if (!s) this.pads.set(p.index, (s = { buttons: [], dir: null, navDir: null, navNext: 0 }));
      const pressed = p.buttons.map((b) => b.pressed);
      const dir = padDir(p);
      if (pressed.some((v, i) => v && !s!.buttons[i]) || (dir && dir !== s.dir)) this.setPadMode(true);
      pressed.forEach((v, i) => { if (v && !s!.buttons[i] && (i < PAD.UP || i > PAD.RIGHT)) h.button(p.index, i); });
      // menu movement: once when pushed, then repeating while held
      if (dir !== s.navDir) {
        s.navDir = dir;
        s.navNext = t + REPEAT.first;
        if (dir) h.nav(p.index, dir);
      } else if (dir && t >= s.navNext) {
        s.navNext = t + REPEAT.every;
        h.nav(p.index, dir);
      }
      s.buttons = pressed;
      s.dir = dir;
    }
  }

  /** Where player `player`'s controllers point (the first one that points somewhere). */
  padDir(player: number): Dir | null {
    for (const [i, s] of this.pads) if (this.owner(i) === player && s.dir) return s.dir;
    return null;
  }

  /** A short rumble, for a controller that supports it. */
  rumble(pad: number, ms = 120, strength = 0.5) {
    const p = navigator.getGamepads?.()[pad] as (Gamepad & { vibrationActuator?: { playEffect: (t: string, o: object) => Promise<unknown> } }) | null;
    void p?.vibrationActuator?.playEffect("dual-rumble", { duration: ms, strongMagnitude: strength, weakMagnitude: strength }).catch(() => {});
  }
}
