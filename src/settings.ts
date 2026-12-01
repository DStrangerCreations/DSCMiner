// Display settings, remembered in this browser.

const STORE = "dscminer.settings.v1";
export const ZOOM = { min: 0.75, max: 2.5, step: 0.25, default: 1.25 };
export const UI_SCALE = { min: 0.75, max: 1.5, step: 0.05, default: 1 };

/** low: simpler graphics for slower PCs and phones. music / engine: sound volumes (0-1). */
interface Settings { zoom: number; ui: number; low: boolean; music: number; engine: number; horn: number; minimap: boolean }
const VOLUME = { min: 0, max: 1 };

const clamp = (v: number, r: { min: number; max: number }) => Math.min(r.max, Math.max(r.min, v));

function load(): Settings {
  const s: Settings = { zoom: ZOOM.default, ui: UI_SCALE.default, low: false, music: 0.5, engine: 0.6, horn: 0.7, minimap: true };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<Settings> | null;
    if (typeof saved?.zoom === "number") s.zoom = clamp(saved.zoom, ZOOM);
    if (typeof saved?.ui === "number") s.ui = clamp(saved.ui, UI_SCALE);
    if (typeof saved?.low === "boolean") s.low = saved.low;
    if (typeof saved?.music === "number") s.music = clamp(saved.music, VOLUME);
    if (typeof saved?.engine === "number") s.engine = clamp(saved.engine, VOLUME);
    if (typeof saved?.horn === "number") s.horn = clamp(saved.horn, VOLUME);
    if (typeof saved?.minimap === "boolean") s.minimap = saved.minimap;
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

/** The minimap in the top-right corner, on or off. */
export function setMinimap(on: boolean) {
  settings.minimap = on;
  persist();
}

/** Music, tank engine or horn volume (0-1); the sound engine listens for this. */
export function setVolume(which: "music" | "engine" | "horn", v: number) {
  settings[which] = clamp(v, VOLUME);
  persist();
  dispatchEvent(new Event("dscminer:sound"));
}

export const applyUiScale = () => document.documentElement.style.setProperty("--ui", String(settings.ui));
