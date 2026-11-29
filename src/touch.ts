// On-screen controls for phones and tablets: a direction pad on the left, E above Bag on the right
// with Boost next to Bag, and Menu in the top-right corner.
// They only appear on touch screens; a keyboard keeps working next to them.
import type { Dir } from "./game";

export interface TouchHooks {
  press: (d: Dir) => void;
  release: (d: Dir) => void;
  inventory: () => void;
  use: () => void;
  boost: () => void;
  menu: () => void;
}

export function setupTouch(root: HTMLElement, hooks: TouchHooks) {
  if (!matchMedia("(pointer: coarse)").matches) return;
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
      <button data-a="use" style="grid-area: 1 / 2">E</button>
      <button data-a="boost" style="grid-area: 2 / 1">Boost</button>
      <button data-a="inventory" style="grid-area: 2 / 2">Bag</button>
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
      hooks[b.dataset.a as "menu" | "inventory" | "use" | "boost"]();
    });
  }
}
