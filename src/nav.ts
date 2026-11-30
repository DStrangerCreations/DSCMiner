// Moving through menus with a controller (or the arrow keys): the focus jumps to the nearest
// button in the direction pushed, judged by where things are on screen.
import type { Dir } from "./game";

const FOCUSABLE = 'button:not(:disabled), input[type="range"], [data-nav]';

const visible = (el: HTMLElement) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";

/** Everything in `root` you can move to. */
export const focusables = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);

/** Puts the focus on the main button of `root` (or the first one) if nothing inside it has focus yet. */
export function ensureFocus(root: HTMLElement): HTMLElement | null {
  const active = document.activeElement as HTMLElement | null;
  if (active && root.contains(active) && active !== root && visible(active)) return active;
  const items = focusables(root);
  // the main button, else the first real button (the close cross comes last)
  const first = items.find((el) => el.matches(".primary")) ?? items.find((el) => !el.matches(".x")) ?? items[0] ?? null;
  first?.focus({ preventScroll: false });
  return first;
}

/** Moves the focus to the closest item in direction `dir`. Returns false if there is nothing that way. */
export function navigate(root: HTMLElement, dir: Dir): boolean {
  const active = document.activeElement as HTMLElement | null;
  if (!active || !root.contains(active) || active === root) return !!ensureFocus(root);
  const a = active.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best: HTMLElement | null = null, bestScore = Infinity;
  for (const el of focusables(root)) {
    if (el === active) continue;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    // distance along the direction pushed, and how far off to the side
    const along = dir === "right" ? x - ax : dir === "left" ? ax - x : dir === "down" ? y - ay : ay - y;
    const side = dir === "left" || dir === "right" ? Math.abs(y - ay) : Math.abs(x - ax);
    // overlapping rows / columns count as straight ahead
    const lined = dir === "left" || dir === "right" ? r.bottom > a.top + 2 && r.top < a.bottom - 2 : r.right > a.left + 2 && r.left < a.right - 2;
    if (along <= 2) continue;
    const score = along + (lined ? 0 : side * 2.5 + 40);
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  if (!best) return false;
  best.focus();
  best.scrollIntoView({ block: "nearest", inline: "nearest" });
  return true;
}

/** A name for an element that survives the panel being drawn again, so the focus can return to it. */
export function focusKey(el: Element | null): string | null {
  if (!(el instanceof HTMLElement)) return null;
  const d = el.dataset;
  const parts = ["act", "tact", "key", "id", "i", "part", "paint", "layer", "mode", "a", "low"].filter((k) => d[k] !== undefined).map((k) => `${k}=${d[k]}`);
  if (el.matches("[data-zoom]")) parts.push("zoom");
  if (el.matches("[data-ui]")) parts.push("ui");
  if (el.matches("[data-music]")) parts.push("music");
  if (el.matches("[data-engine]")) parts.push("engine");
  return parts.length ? parts.join("&") : null;
}

/** Finds the element with this focus key again in `root`. */
export function byFocusKey(root: HTMLElement, key: string | null): HTMLElement | null {
  if (!key) return null;
  return focusables(root).find((el) => focusKey(el) === key) ?? null;
}
