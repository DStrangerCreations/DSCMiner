// Display settings, remembered in this browser.

const STORE = "dscminer.settings.v1";
export const ZOOM = { min: 0.75, max: 2.5, step: 0.25, default: 1.25 };

interface Settings { zoom: number }

function load(): Settings {
  const s: Settings = { zoom: ZOOM.default };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<Settings> | null;
    if (typeof saved?.zoom === "number") s.zoom = clampZoom(saved.zoom);
  } catch {
    // nothing saved (or storage blocked): use the defaults
  }
  return s;
}

const clampZoom = (z: number) => Math.min(ZOOM.max, Math.max(ZOOM.min, z));

export const settings: Settings = load();

export function setZoom(z: number) {
  settings.zoom = clampZoom(z);
  try {
    localStorage.setItem(STORE, JSON.stringify(settings));
  } catch {
    // storage blocked: the zoom still applies until the page is closed
  }
}
