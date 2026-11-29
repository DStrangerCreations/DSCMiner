// Entry point: wires input, the fixed-step game loop, rendering, UI and saving together.
import "./style.css";
import { Game, type Dir } from "./game";
import { Renderer } from "./render";
import { UI } from "./ui";
import { loadSave, writeSave } from "./save";
import { actionFor } from "./keys";

const saved = loadSave();
const game = new Game(saved);
const renderer = new Renderer(document.getElementById("game") as HTMLCanvasElement);
const save = () => writeSave(game);
const ui = new UI(game, document.getElementById("ui")!, save, () => {
  game.reset();
  save();
});
game.onToast = (msg, tone) => ui.toast(msg, tone);
game.onStranded = (why) => ui.open("rescue", why);

/** The driving direction a key is bound to (see keys.ts; players can rebind them in Options). */
const dirFor = (key: string): Dir | null => {
  const a = actionFor(key);
  return a === "up" || a === "down" || a === "left" || a === "right" ? a : null;
};
// held direction keys in the order they were pressed: the last one wins
let held: Dir[] = [];

addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  // let the browser keep its own shortcuts (reload, dev tools, …)
  if (e.ctrlKey || e.metaKey) return;
  if (ui.handleKey(k, e.repeat)) {
    held = [];
    e.preventDefault();
    return;
  }
  const dir = dirFor(k);
  if (dir) {
    if (!held.includes(dir)) held.push(dir);
    e.preventDefault();
  }
});
addEventListener("keyup", (e) => {
  const dir = dirFor(e.key.toLowerCase());
  if (dir) held = held.filter((d) => d !== dir);
});
addEventListener("blur", () => (held = []));

// physics runs in fixed 1/120 s steps, so it behaves the same at 60 Hz and 144 Hz
const STEP = 1 / 120;
let acc = 0;
let last = performance.now();
let sinceSave = 0;

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!ui.isOpen()) {
    const input = { dir: held.at(-1) ?? null, up: held.includes("up") };
    acc += dt;
    while (acc >= STEP) {
      game.update(STEP, input);
      acc -= STEP;
    }
  } else acc = 0;
  renderer.draw(game, dt);
  ui.update();
  sinceSave += dt;
  if (sinceSave > 10) {
    sinceSave = 0;
    save();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

addEventListener("visibilitychange", () => { if (document.hidden) save(); });
addEventListener("pagehide", save);
ui.showTitle(saved !== null);
if (import.meta.env.DEV) (window as unknown as { miner: Game }).miner = game;
