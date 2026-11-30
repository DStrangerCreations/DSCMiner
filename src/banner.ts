// The title banner: a cut-through of the mine in the game's own pixel art, with the drill tank
// at the end of its tunnel, breaking into a vein of iron. Two layers (dirt and stone), only coal and iron.
import { drawTank } from "./tank";
import { crackTex, grassTex, materialTex, oreTex, wallTex } from "./textures";
import { DIRT, STONE, oreTile } from "./world";
import { rng } from "./util";

const T = 48; // one tile in the banner (3× the 16 px textures, so it stays crisp)
const SKY = 96;
const ROWS = 5;
export const BANNER_H = SKY + ROWS * T;

export function drawBanner(c: HTMLCanvasElement, w: number) {
  const dpr = Math.min(devicePixelRatio || 1, 2), h = BANNER_H;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  c.style.width = w + "px";
  c.style.height = h + "px";
  const g = c.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.imageSmoothingEnabled = false;
  g.save();
  g.beginPath();
  g.roundRect(0, 0, w, h, 18);
  g.clip();

  // sky with a sun and a line of hills
  const sky = g.createLinearGradient(0, 0, 0, SKY);
  sky.addColorStop(0, "#4f9be6");
  sky.addColorStop(1, "#bfe0ff");
  g.fillStyle = sky;
  g.fillRect(0, 0, w, SKY);
  g.fillStyle = "#fff4c2";
  g.beginPath();
  g.arc(w * 0.86, 34, 18, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#6fb27c";
  g.beginPath();
  g.moveTo(0, SKY);
  for (let x = 0; x <= w; x += 8) g.lineTo(x, SKY - 14 - Math.sin(x / 80) * 9 - Math.sin(x / 27) * 3);
  g.lineTo(w, SKY);
  g.fill();

  // the mine: a shaft from the surface, then a tunnel to the right
  const cols = Math.ceil(w / T);
  const shaft = Math.max(2, Math.round(cols * 0.28)), tunnelRow = 3, end = Math.round(cols * 0.6);
  const mat = (r: number) => (r < 2 ? DIRT : STONE);
  const isAir = (c2: number, r: number) => (c2 === shaft && r <= tunnelRow) || (r === tunnelRow && c2 > shaft && c2 <= end);
  const R = rng(7);
  for (let r = 0; r < ROWS; r++) {
    for (let c2 = 0; c2 < cols; c2++) {
      const x = c2 * T, y = SKY + r * T, v = (c2 * 7 + r * 3) & 3;
      if (isAir(c2, r)) {
        g.drawImage(wallTex(mat(r), v), x, y, T, T);
        continue;
      }
      const target = r === tunnelRow && c2 === end + 1;
      // coal near the top, iron in the stone; the tank is drilling into iron
      const ore = target ? "iron" : R() < 0.15 ? (r < 2 || R() < 0.35 ? "coal" : "iron") : null;
      g.drawImage(ore ? oreTex(oreTile(ore), mat(r), v) : materialTex(mat(r), v), x, y, T, T);
      if (target) g.drawImage(crackTex(3), x, y, T, T);
      if (r === 0 && !isAir(c2, r)) g.drawImage(grassTex(v), x, y - 6, T, 15);
      // a soft shadow where rock meets the tunnel
      g.fillStyle = "rgba(0,0,0,.3)";
      if (isAir(c2, r + 1)) g.fillRect(x, y + T - 3, T, 3);
      if (isAir(c2 - 1, r)) g.fillRect(x, y, 3, T);
      if (isAir(c2 + 1, r)) g.fillRect(x + T - 3, y, 3, T);
    }
  }

  // deeper is darker, except around the tank's headlight
  const dark = g.createLinearGradient(0, SKY, 0, h);
  dark.addColorStop(0, "rgba(4,5,12,0)");
  dark.addColorStop(1, "rgba(4,5,12,.45)");
  g.fillStyle = dark;
  g.fillRect(0, SKY, w, h - SKY);
  const tx = end * T + T / 2, ty = SKY + tunnelRow * T + T / 2;
  const glow = g.createRadialGradient(tx + T, ty, 4, tx + T, ty, T * 3);
  glow.addColorStop(0, "rgba(255,230,160,.35)");
  glow.addColorStop(1, "rgba(255,230,160,0)");
  g.fillStyle = glow;
  g.fillRect(tx - T * 2, ty - T * 3, T * 6, T * 6);

  // debris flying off the iron, and the tank itself
  const D = rng(3);
  for (let i = 0; i < 14; i++) {
    g.fillStyle = ["#c9a588", "#9aa3ad", "#e8d6c4", "#6a6e77"][i % 4];
    const s = 2 + Math.floor(D() * 3);
    g.fillRect(tx + T * 0.6 + D() * T * 0.6, ty - T * 0.6 + D() * T * 1.1, s, s);
  }
  // one tile big, like in the game; seen from the side the tank is drawn resting on the floor of its
  // tile, so lift it by that amount to put it in the middle of the tunnel
  const lift = (0.5 - 0.42 * 0.86) * T;
  drawTank(g, tx, ty - lift, T, {
    drill: 6, engine: 6, armor: 6, tank: 6, cargo: 6, cooling: 6, angle: 0, spin: 0.35, track: 0.3, // every part at Iron III
    fill: 0.8, fillColors: ["#c9a588", "#26262c", "#c9a588", "#26262c", "#c9a588"], fuel: 0.8,
  });
  g.restore();

  // frame
  g.strokeStyle = "rgba(255,255,255,.14)";
  g.lineWidth = 2;
  g.beginPath();
  g.roundRect(1, 1, w - 2, h - 2, 17);
  g.stroke();
}
