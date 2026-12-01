// Entry point: wires input (keyboard, controllers, touch), the fixed-step game loop, rendering, UI,
// saving, cloud saves and co-op (two players on one computer, or two computers online) together.
import "./style.css";
import { AUTOSAVE, SKILL_INFO, type SkillId } from "./config";
import { cloud } from "./cloud";
import { Game, Tank, type Dir, type Input, type SaveData } from "./game";
import { recordHighscores } from "./highscores";
import { Controls, PAD, type Device } from "./input";
import { actionFor, keys } from "./keys";
import { Net } from "./net";
import { Renderer } from "./render";
import { loadSave, writeSave } from "./save";
import { applyUiScale } from "./settings";
import { sound } from "./audio";
import { setupTouch } from "./touch";
import { UI, type SaveReason } from "./ui";

applyUiScale();
const saved = loadSave();
const game = new Game(saved);
const renderer = new Renderer(document.getElementById("game") as HTMLCanvasElement);
const controls = new Controls();
/** Waiting for player 2 to press a button on the device they want to play with. */
let joinWait = false;

/**
 * Always saves on this device (free). Only Save game and the 15-minute cloud autosave upload,
 * and the cloud skips a save that didn't change, so a player costs as few writes as possible.
 * A guest in someone else's online game saves nothing: that game is the host's, and the guest's
 * own save must stay as it was.
 */
function save(why: SaveReason = "local") {
  if (game.me !== 0) return;
  writeSave(game);
  cloud.setScore(recordHighscores(game).earned);
  if (why === "manual" || why === "cloud") cloud.push(game.toSave(), why === "manual");
}

const deviceName = (d: Device) => (d === "kb" ? "Keyboard" : `Controller ${d + 1}`);

const net: Net = new Net(game, {
  changed: () => ui.refreshCoop(),
  toast: (msg, tone) => ui.toast(msg, tone),
  enterGuest: () => {
    // keep our own game safe on this device before switching to the host's
    save("local");
    joinWait = false;
    controls.p2 = null;
    ui.close();
  },
  leaveGuest: () => {
    // back to our own game, exactly as it was saved
    game.me = 0;
    game.players = [new Tank()];
    const own = loadSave();
    if (own) game.restore(own);
    else game.reset();
    ui.close();
  },
  layer: (l) => ui.announce(l),
  achievement: (a, tier, reward) => ui.achievement(a, tier, reward),
  stranded: (why) => ui.open("rescue", why, game.me),
  ping: (kind) => sound.ping(kind),
  horn: (kind) => sound.horn(kind),
});

/** Player 2 pressed a button on the device they want to play with. */
function joinLocal(d: Device) {
  joinWait = false;
  // player 1 must keep something to play with
  if (d === "kb" && controls.connected().length === 0) {
    ui.toast("Player 1 needs a controller to give player 2 the keyboard.", "warn");
    ui.refreshCoop();
    return;
  }
  if (game.addPlayer(false) < 0) return;
  controls.p2 = d;
  ui.close();
  ui.toast(`Player 2 joined with the ${deviceName(d).toLowerCase()}!`, "good");
}

const root = document.getElementById("ui")!;
const ui: UI = new UI(game, root, {
  save,
  newGame: (mode) => {
    net.leave(true);
    game.reset(mode);
    save("manual");
  },
  toTitle: () => {
    // the main menu ends an online game
    net.leave(true);
    ui.showTitle(true);
  },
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
  signOut: () => {
    net.leave(true);
    void cloud.signOut().then(() => ui.toast("Signed out. Your game is still saved on this device."));
  },
  loadCloud: (s: SaveData) => {
    net.leave(true);
    game.restore(s);
    writeSave(game);
    ui.toast("Cloud save loaded", "good");
  },
  keepLocal: () => cloud.push(game.toSave(), true),
  leaderboard: () => cloud.topScores(),
  myUid: () => cloud.user?.uid ?? null,
  skill: (slot) => skill(0, slot),
  coop: {
    state: () => ({
      local: controls.p2 === null ? null : deviceName(controls.p2),
      waiting: joinWait,
      online: net.role ? { role: net.role, code: net.code, status: net.status, friend: net.friend } : null,
      signedIn: !!cloud.user,
    }),
    joinLocal: () => { joinWait = true; },
    cancelJoin: () => { joinWait = false; },
    removeLocal: () => {
      game.removePlayer(1);
      controls.p2 = null;
      ui.toast("Player 2 left. Their tank waits in the save for next time.");
    },
    host: () => void net.host(),
    join: (code) => void net.join(code),
    leave: () => net.leave(),
  },
});
game.onToast = (msg, tone, player) => {
  if (player !== undefined && game.players[player]?.remote) net.toGuest("toast", { m: msg, tone });
  else ui.toast(msg, tone, game.players.length > 1 && !net.active ? player : undefined);
};
game.onStranded = (why, player) => {
  if (game.players[player]?.remote) net.toGuest("stranded", { why });
  else ui.open("rescue", why, player);
};
game.onLayer = (layer) => {
  ui.announce(layer);
  net.toGuest("layer", { l: layer });
};
game.onPing = (kind, player) => {
  if (game.players[player]?.remote) net.toGuest("ping", { k: kind });
  else sound.ping(kind);
};
game.onHorn = (horn, player) => {
  sound.horn(horn);
  // the host's own horn is heard by the guest too (a guest's horn already played on the guest's side)
  if (!game.players[player]?.remote) net.toGuest("horn", { k: horn });
};
game.onAchievement = (a, tier, reward) => {
  ui.achievement(a, tier, reward);
  net.toGuest("ach", { id: a.id, tier, reward });
};
controls.onPadMode = (on) => ui.setPadMode(on);

// signing in: compare the cloud save with this device's save and keep the newest (or ask)
cloud.onChange(async (user) => {
  ui.setUser(user);
  ui.refreshCoop();
  if (!user || game.me !== 0) return;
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

// ---------------------------------------------------------------- keyboard

/** The driving direction a key is bound to (see keys.ts; players can rebind them in Options). */
const dirFor = (key: string): Dir | null => {
  const a = actionFor(key);
  return a === "up" || a === "down" || a === "left" || a === "right" ? a : null;
};
// held direction keys in the order they were pressed: the last one wins
let held: Dir[] = [];
const press = (d: Dir) => { if (!held.includes(d)) held.push(d); };
const release = (d: Dir) => { held = held.filter((x) => x !== d); };

/** The tank a local player drives: player 1 drives "our" tank, player 2 the second one. */
const tankOf = (player: number) => (player === 0 ? game.me : 1);
/** A skill key: uses the skill in slot 0 or 1 of a local player's tank. */
const SKILL_ON: Record<SkillId, string> = { boost: "Turbo boost!", scanner: "Scanning…", overdrive: "Overdrive!", water: "Psssh! Lava cooled." };
const skill = (player: number, slot: number) => {
  const tank = tankOf(player), tag = game.players.length > 1 && !net.active ? player : undefined;
  const id = game.players[tank]?.skills[slot];
  if (!id) ui.toast("No skill in this slot. Buy skills and pick two in the Garage (Skills).", "warn", tag);
  else if (game.as(tank, () => game.useSkill(slot))) ui.toast(SKILL_ON[id], "good", tag);
};

addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  // let the browser keep its own shortcuts (reload, dev tools, …)
  if (e.ctrlKey || e.metaKey) return;
  if (joinWait && k === "enter") {
    e.preventDefault();
    joinLocal("kb");
    return;
  }
  // typing a room code: the letters go into the box, not to the game
  if (e.target instanceof HTMLInputElement && e.target.matches("[data-code]") && k !== "escape") return;
  const player = controls.owner("kb");
  if (ui.handleKey(k, e.repeat, tankOf(player))) {
    held = [];
    e.preventDefault();
    return;
  }
  const act = actionFor(k);
  if (act === "horn") {
    if (!e.repeat) { const t = tankOf(player); game.as(t, () => game.honk()); }
    e.preventDefault();
    return;
  }
  if (act === "skill1" || act === "skill2") {
    if (!e.repeat) skill(player, act === "skill1" ? 0 : 1);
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

const touch = setupTouch(root, {
  press, release, skill1: () => skill(0, 0), skill2: () => skill(0, 1),
  inventory: () => ui.handleKey(keys.inventory, false),
  use: () => ui.handleKey(keys.interact, false),
  menu: () => ui.handleKey("escape", false),
});

// ---------------------------------------------------------------- controllers

const padHandlers = {
  button: (pad: number, b: number) => {
    sound.start(); // a controller press also unlocks sound
    if (joinWait && b === PAD.A) {
      joinLocal(pad);
      return;
    }
    const player = controls.owner(pad), tank = tankOf(player);
    if (ui.isOpen()) {
      if (b === PAD.A) ui.padAccept();
      else if (b === PAD.B || b === PAD.START) ui.padBack(tank);
      else if ((b === PAD.X && ui.openKind === "inventory") || (b === PAD.BACK && ui.openKind === "map")) ui.close();
      else if (b === PAD.LB || b === PAD.RB) ui.padShoulder(b === PAD.LB ? -1 : 1);
      return;
    }
    if (b === PAD.A) ui.handleKey(keys.interact, false, tank);
    else if (b === PAD.X) ui.handleKey(keys.inventory, false, tank);
    else if (b === PAD.BACK) ui.handleKey(keys.map, false, tank);
    else if (b === PAD.START) ui.handleKey("escape", false, tank);
    else if (b === PAD.LB) skill(player, 0);
    else if (b === PAD.Y) { const t = tankOf(player); game.as(t, () => game.honk()); }
    else if (b === PAD.RB) skill(player, 1);
  },
  nav: (_pad: number, dir: Dir) => { if (ui.isOpen()) ui.padNav(dir); },
};

/** What a local player is steering: their keys (if the keyboard is theirs) or their controller. */
function steer(player: number): Dir | null {
  if (controls.owner("kb") === player && held.length) return held.at(-1)!;
  return controls.padDir(player);
}

// ---------------------------------------------------------------- the loop

// physics runs in fixed 1/120 s steps, so it behaves the same at 60 Hz and 144 Hz
const STEP = 1 / 120;
let acc = 0;
let last = performance.now();
let sinceLocal = 0;
let sinceCloud = 0;

function frame(now: number) {
  controls.poll(now, padHandlers);
  // the title screen has its own song; the game song stops when you go back to the main menu
  sound.setTrack(ui.coveredByTitle ? "title" : "game");
  sound.tick();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const menu = ui.isOpen();
  if (net.role === "guest" && game.me === 1) {
    // a guest only sends what they press; the host moves the tanks and sends them back
    net.sendInput(menu ? null : steer(0));
    game.update(dt, [], true);
  } else if (!menu || net.active) {
    // an online game keeps running while the host is in a shop (the guest is still playing)
    const inputs: (Input | null)[] = game.players.map((t, i) => {
      if (t.remote) return { dir: net.guestDir };
      if (menu) return null;
      return { dir: steer(i === 0 ? 0 : 1) };
    });
    acc += dt;
    while (acc >= STEP) {
      game.update(STEP, inputs);
      acc -= STEP;
    }
    net.tick(dt);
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
  // two players on this computer share the screen (split when apart); online each sees their own tank
  const follow = game.players.length > 1 && !game.players.some((p) => p.remote) && game.me === 0 ? [0, 1] : [game.me];
  if (!ui.coveredByTitle) renderer.draw(game, dt, follow);
  // the engines of the tanks on this computer: heard while you play, quiet in menus and on the title
  const mine = game.players.filter((t, i) => i === game.me || !t.remote);
  sound.engine({
    on: !ui.coveredByTitle && (!menu || net.active) && mine.some((t) => !t.stranded),
    moving: mine.some((t) => !!t.move && !t.stranded),
    digging: mine.some((t) => !!t.dig),
    boost: mine.some((t) => t.boostTime > 0),
    overdrive: mine.some((t) => t.overTime > 0 && !!t.dig),
  });
  // the touch buttons show the names of the skills in the slots
  touch?.label(game.players[game.me].skills.map((id) => (id ? SKILL_INFO[id].short : "—")));
  ui.update(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// leaving the page: keep progress on this device, and send any waiting cloud save
addEventListener("visibilitychange", () => {
  if (document.hidden && game.me === 0) {
    // closing or switching away: one last cloud save, so up to 15 minutes of play isn't lost
    save("local");
    void cloud.saveNow(game.toSave());
  }
});
addEventListener("pagehide", () => {
  save("local");
  net.leave(true);
});
ui.showTitle(saved !== null);

// installable app: cache the game for offline play (production builds only)
if (import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js");
if (import.meta.env.DEV) Object.assign(window as object, { miner: game, minerNet: net, minerControls: controls, minerSound: sound });
