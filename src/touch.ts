// On-screen controls for phones and tablets: a direction pad on the left, E above Bag on the right
// with the two skill slots next to them, and Menu in the top-right corner.
// They only appear on touch screens; a keyboard keeps working next to them.
import type { Dir } from "./game";

export interface TouchHooks {
  press: (d: Dir) => void;
  release: (d: Dir) => void;
  inventory: () => void;
  use: () => void;
  skill1: () => void;
  skill2: () => void;
  menu: () => void;
}

/** Shows the names of the skills in the two slots on their buttons. */
export interface Touch { label: (names: string[]) => void }

export function setupTouch(root: HTMLElement, hooks: TouchHooks): Touch | null {
  if (!matchMedia("(pointer: coarse)").matches) return null;
  const el = document.createElement("div");
  el.className = "touch";
  el.innerHTML = `
    <div class="t-pad">
      <button data-d="up" aria-label="Up">▲</button>
      <button data-d="left" aria-label="Left">◀</button>
      <button data-d="right" aria-label="Right">▶</button>
      <button data-d="down" aria-label="Down">▼</button>
    </div>
    <button class="t-menu" data-a="menu">Menu</button>
    <div class="t-acts">
      <button data-a="use" style="grid-area: 1 / 3">E</button>
      <button data-a="skill2" style="grid-area: 1 / 2">—</button>
      <button data-a="skill1" style="grid-area: 2 / 2">—</button>
      <button data-a="inventory" style="grid-area: 2 / 3">Bag</button>
    </div>`;
  root.append(el);
  el.addEventListener("contextmenu", (e) => e.preventDefault());
  for (const b of el.querySelectorAll<HTMLButtonElement>("[data-d]")) {
    const d = b.dataset.d as Dir;
    const down = (e: PointerEvent) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      b.classList.add("on");
      hooks.press(d);
    };
    const up = () => {
      b.classList.remove("on");
      hooks.release(d);
    };
    b.addEventListener("pointerdown", down);
    b.addEventListener("pointerup", up);
    b.addEventListener("pointercancel", up);
  }
  for (const b of el.querySelectorAll<HTMLButtonElement>("[data-a]")) {
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      hooks[b.dataset.a as "menu" | "inventory" | "use" | "skill1" | "skill2"]();
    });
  }
  let shown = "";
  return {
    label: (names) => {
      const key = names.join("|");
      if (key === shown) return;
      shown = key;
      el.querySelector("[data-a=skill1]")!.textContent = names[0] ?? "—";
      el.querySelector("[data-a=skill2]")!.textContent = names[1] ?? "—";
    },
  };
}
