// Display settings, remembered in this browser.

const STORE = "dscminer.settings.v1";
export const ZOOM = { min: 0.75, max: 2.5, step: 0.25, default: 1.25 };
export const UI_SCALE = { min: 0.75, max: 1.5, step: 0.05, default: 1 };

/** low: simpler graphics for slower PCs and phones. */
interface Settings { zoom: number; ui: number; low: boolean }

const clamp = (v: number, r: { min: number; max: number }) => Math.min(r.max, Math.max(r.min, v));

function load(): Settings {
  const s: Settings = { zoom: ZOOM.default, ui: UI_SCALE.default, low: false };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<Settings> | null;
    if (typeof saved?.zoom === "number") s.zoom = clamp(saved.zoom, ZOOM);
    if (typeof saved?.ui === "number") s.ui = clamp(saved.ui, UI_SCALE);
    if (typeof saved?.low === "boolean") s.low = saved.low;
  } catch {
    // nothing saved (or storage blocked): use the defaults
  }
  return s;
}

export const settings: Settings = load();

function persist() {
  try {
    localStorage.setItem(STORE, JSON.stringify(settings));
  } catch {
    // storage blocked: the setting still applies until the page is closed
  }
}

export function setZoom(z: number) {
  settings.zoom = clamp(z, ZOOM);
  persist();
}

/** Scales the whole interface (HUD, menus) through a CSS variable. */
export function setUiScale(v: number) {
  settings.ui = clamp(v, UI_SCALE);
  applyUiScale();
  persist();
}

/** Switches between high and low graphics; the renderer listens for this to resize itself. */
export function setLowGraphics(low: boolean) {
  settings.low = low;
  persist();
  dispatchEvent(new Event("dscminer:graphics"));
}

export const applyUiScale = () => document.documentElement.style.setProperty("--ui", String(settings.ui));
