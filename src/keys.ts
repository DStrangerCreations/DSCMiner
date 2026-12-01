// Key bindings: one key per action, remembered in this browser. Esc always opens the menu.

export type Action = "up" | "down" | "left" | "right" | "inventory" | "interact" | "skill1" | "skill2" | "horn" | "map";

export const ACTIONS: { key: Action; label: string }[] = [
  { key: "up", label: "Drive up" },
  { key: "down", label: "Drive down" },
  { key: "left", label: "Drive left" },
  { key: "right", label: "Drive right" },
  { key: "inventory", label: "Open inventory" },
  { key: "interact", label: "Use" },
  { key: "skill1", label: "Skill slot 1" },
  { key: "skill2", label: "Skill slot 2" },
  { key: "horn", label: "Horn" },
  { key: "map", label: "Open map" },
];

const DEFAULTS: Record<Action, string> = { up: "w", down: "s", left: "a", right: "d", inventory: "i", interact: "e", skill1: "shift", skill2: "q", horn: "h", map: "m" };
const STORE = "dscminer.keys.v1";

function load(): Record<Action, string> {
  const keys = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<Record<Action, string>> | null;
    for (const a of ACTIONS) if (typeof saved?.[a.key] === "string") keys[a.key] = saved[a.key]!;
    // the old Turbo Boost key becomes skill slot 1
    const old = (saved as { boost?: unknown } | null)?.boost;
    if (typeof old === "string" && typeof saved?.skill1 !== "string") keys.skill1 = old;
  } catch {
    // no saved bindings (or storage blocked): use the defaults
  }
  return keys;
}

export const keys: Record<Action, string> = load();

function persist() {
  try {
    localStorage.setItem(STORE, JSON.stringify(keys));
  } catch {
    // storage blocked: the binding still works until the page is closed
  }
}

/** Binds a key to an action. If another action already used that key, the two swap. */
export function bind(action: Action, key: string) {
  const other = ACTIONS.find((a) => a.key !== action && keys[a.key] === key);
  if (other) keys[other.key] = keys[action];
  keys[action] = key;
  persist();
}

export function resetKeys() {
  Object.assign(keys, DEFAULTS);
  persist();
}

// arrow keys always drive too, unless they are bound to something else
const ARROWS: Record<string, Action> = { arrowup: "up", arrowdown: "down", arrowleft: "left", arrowright: "right" };

export function actionFor(key: string): Action | null {
  return ACTIONS.find((a) => keys[a.key] === key)?.key ?? ARROWS[key] ?? null;
}

const NAMES: Record<string, string> = {
  " ": "Space", arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→", enter: "Enter", shift: "Shift",
  control: "Ctrl", alt: "Alt", tab: "Tab", backspace: "Backspace", escape: "Esc", capslock: "Caps",
};

/** How a key is shown on screen. */
export const keyLabel = (k: string) => NAMES[k] ?? (k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1));
