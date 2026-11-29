// Best results over all sandbox runs (creative runs don't count), remembered in this browser.
import { METERS_PER_TILE } from "./config";
import type { Game } from "./game";

const STORE = "dscminer.highscores.v1";

export interface Highscores { deepest: number; earned: number; days: number; ores: number }

export function loadHighscores(): Highscores {
  const h: Highscores = { deepest: 0, earned: 0, days: 0, ores: 0 };
  try {
    Object.assign(h, JSON.parse(localStorage.getItem(STORE) ?? "{}"));
  } catch {
    // nothing saved yet
  }
  return h;
}

/** Records the current run if it beats a best result. Returns the scores. */
export function recordHighscores(game: Game): Highscores {
  const h = loadHighscores();
  if (game.creative) return h;
  h.deepest = Math.max(h.deepest, game.stats.deepest * METERS_PER_TILE);
  h.earned = Math.max(h.earned, game.stats.earned);
  h.days = Math.max(h.days, game.day);
  h.ores = Math.max(h.ores, game.stats.ores);
  try {
    localStorage.setItem(STORE, JSON.stringify(h));
  } catch {
    // storage blocked
  }
  return h;
}
