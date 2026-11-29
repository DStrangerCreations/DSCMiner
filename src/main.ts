// Entry point: wires input, the fixed-step game loop, rendering, UI, saving and cloud saves together.
import "./style.css";
import { AUTOSAVE } from "./config";
import { cloud } from "./cloud";
import { Game, type Dir, type SaveData } from "./game";
import { recordHighscores } from "./highscores";
import { actionFor, keys } from "./keys";
import { Renderer } from "./render";
import { loadSave, writeSave } from "./save";
import { applyUiScale } from "./settings";
import { setupTouch } from "./touch";
import { UI, type SaveReason } from "./ui";

applyUiScale();
const saved = loadSave();
const game = new Game(saved);
const renderer = new Renderer(document.getElementById("game") as HTMLCanvasElement);

/**
 * Always saves on this device (free). Only Save game and the 15-minute cloud autosave upload,
 * and the cloud skips a save that didn't change, so a player costs as few writes as possible.
 */
function save(why: SaveReason = "local") {
  writeSave(game);
  recordHighscores(game);
  if (why === "manual" || why === "cloud") cloud.push(game.toSave(), why === "manual");
}

const root = document.getElementById("ui")!;
const ui = new UI(game, root, {
  save,
  newGame: (mode) => {
    game.reset(mode);
    save("manual");
  },
  toTitle: () => ui.showTitle(true),
  signIn: () => cloud.signIn().catch((e: { code?: string }) => {
    // tell the player what went wrong instead of a generic error
    const code = e?.code ?? "";
    if (code.includes("popup-closed") || code.includes("cancelled-popup")) return;
    const msg = code.includes("operation-not-allowed") || code.includes("configuration-not-found")
      ? "Google sign-in isn't switched on for this game yet."
      : code.includes("popup-blocked") ? "Your browser blocked the sign-in window. Allow pop-ups and try again."
      : code.includes("unauthorized-domain") ? "Signing in isn't allowed on this address."
      : code.includes("network") ? "No internet connection. Try again when you're online."
      : "Signing in didn't work. Try again?";
    ui.toast(msg, "warn");
  }),
  signOut: () => cloud.signOut().then(() => ui.toast("Signed out. Your game is still saved on this device.")),
  loadCloud: (s: SaveData) => {
    game.restore(s);
    writeSave(game);
    ui.toast("Cloud save loaded", "good");
  },
  keepLocal: () => cloud.push(game.toSave(), true),
});
game.onToast = (msg, tone) => ui.toast(msg, tone);
game.onStranded = (why) => ui.open("rescue", why);
game.onLayer = (layer) => ui.announce(layer);
game.onAchievement = (a, tier) => ui.achievement(a, tier);

// signing in: compare the cloud save with this device's save and keep the newest (or ask)
cloud.onChange(async (user) => {
  ui.setUser(user);
  if (!user) return;
  try {
    const remote = await cloud.pull();
    const local = game.toSave();
    if (!remote) cloud.push(local, true);
    else if ((remote.savedAt ?? 0) > (saved?.savedAt ?? local.savedAt ?? 0) || !saved) ui.askCloud(remote);
    else cloud.push(local, true);
  } catch {
    ui.toast("Couldn't reach the cloud. Playing on this device for now.", "warn");
  }
});
void cloud.start();

/** The driving direction a key is bound to (see keys.ts; players can rebind them in Options). */
const dirFor = (key: string): Dir | null => {
  const a = actionFor(key);
  return a === "up" || a === "down" || a === "left" || a === "right" ? a : null;
};
// held direction keys in the order they were pressed: the last one wins
let held: Dir[] = [];
const press = (d: Dir) => { if (!held.includes(d)) held.push(d); };
const release = (d: Dir) => { held = held.filter((x) => x !== d); };
const boost = () => { if (game.tryBoost()) ui.toast("Turbo boost!", "good"); };

addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  // let the browser keep its own shortcuts (reload, dev tools, …)
  if (e.ctrlKey || e.metaKey) return;
  if (ui.handleKey(k, e.repeat)) {
    held = [];
    e.preventDefault();
    return;
  }
  if (actionFor(k) === "boost") {
    if (!e.repeat) boost();
    e.preventDefault();
    return;
  }
  const dir = dirFor(k);
  if (dir) {
    press(dir);
    e.preventDefault();
  }
});
addEventListener("keyup", (e) => {
  const dir = dirFor(e.key.toLowerCase());
  if (dir) release(dir);
});
addEventListener("blur", () => (held = []));

setupTouch(root, {
  press, release, boost,
  inventory: () => ui.handleKey(keys.inventory, false),
  use: () => ui.handleKey(keys.interact, false),
  menu: () => ui.handleKey("escape", false),
});

// physics runs in fixed 1/120 s steps, so it behaves the same at 60 Hz and 144 Hz
const STEP = 1 / 120;
let acc = 0;
let last = performance.now();
let sinceLocal = 0;
let sinceCloud = 0;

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
    sinceLocal += dt;
    sinceCloud += dt;
    if (sinceCloud > AUTOSAVE.cloud) {
      sinceCloud = sinceLocal = 0;
      save("cloud");
    } else if (sinceLocal > AUTOSAVE.local) {
      sinceLocal = 0;
      save("local");
    }
  } else acc = 0;
  if (!ui.coveredByTitle) renderer.draw(game, dt);
  ui.update();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// leaving the page: keep progress on this device, and send any waiting cloud save
addEventListener("visibilitychange", () => {
  if (document.hidden) {
    // closing or switching away: one last cloud save, so up to 15 minutes of play isn't lost
    save("local");
    void cloud.saveNow(game.toSave());
  }
});
addEventListener("pagehide", () => save("local"));
ui.showTitle(saved !== null);

// installable app: cache the game for offline play (production builds only)
if (import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js");
if (import.meta.env.DEV) (window as unknown as { miner: Game }).miner = game;
