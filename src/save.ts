// Progress is kept in this browser (localStorage): money, upgrades, cargo and the dug-out mine.
import type { Game, SaveData } from "./game";

const KEY = "dscminer.save.v1";
// dev only: ?nosave lets a test tab play without overwriting the real save
const READ_ONLY = import.meta.env.DEV && new URLSearchParams(location.search).has("nosave");

export function loadSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as SaveData;
    return (data?.v === 1 || data?.v === 2) && (typeof data.world === "string" || typeof data.dug === "string") ? data : null;
  } catch {
    return null;
  }
}

export function writeSave(game: Game) {
  if (READ_ONLY) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(game.toSave()));
  } catch {
    // storage full or blocked (private mode): the game still works, it just won't remember
  }
}
