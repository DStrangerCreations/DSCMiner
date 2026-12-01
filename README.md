# DSC Miner

Dig deep with your drill tank, find ore and gems, sell them at the surface and buy upgrades at the garage.
A browser game by DSC, built with TypeScript and the canvas API (no game engine).

## Getting started

```bash
npm install
npm run dev
```

Production build: `npm run build` (output in `dist/`).

Play online: **https://miner.dstrangercreations.nl** (also at https://dscminer.web.app). It installs as an app (desktop and phone) and keeps working offline.
Deploy: `npm run build` then `firebase deploy --only hosting` (project `dscminer`).

## Controls

- `WASD`: drive and drill in four directions (drive into rock to drill through it)
- `W`: drive (or drill) up underground; on the surface you can only go left, right and down
- `I`: inventory · `E`: use a shop on the surface · `M`: map · `Esc`: menu (Resume, Save game, Options)
- **Dock** (bottom of the screen): your two skill slots (a bar empties while a skill runs and fills up again during
  the cooldown) and the actions with their keys: drive, bag (a thin bar shows how full your cargo is), use (lights up
  with the shop's name when you stand at one), map, horn and menu. Every tile can be clicked too, and with a controller
  it shows the controller's buttons. Phones and tablets use their on-screen buttons instead.
- **Map:** a minimap in the top-right corner (scroll on it to zoom; Esc → Options → Display turns it off) and a big map
  with `M` (or a click / tap on the minimap). On the big map you scroll or pinch to zoom, drag or use the driving keys
  to move, and the buttons jump back to your tank or show the whole mine. It shows the buildings, your teleports,
  crates, a trapped miner and the tanks, but only the part of the mine you've been near (two blocks around anything
  you dug out): the rest stays dark, so it never gives away ores or caves you haven't found.
- Every key can be rebound in Esc → Options, and the zoom level can be changed there too.
  Both are remembered in the browser.
- **Sound:** a diesel engine that revs with your tank (and a grinding drill) plus music (a march on the title screen, a calm tune while you play), all
  made in the browser (Web Audio, no sound files). Esc → Options has volume sliders for the music, the engine and the horn.
- **Controller:** left stick or d-pad drives, `A` uses a shop, `X` opens the inventory, `LB` / `RB` use skill slot 1 / 2, `Y` honks,
  `View` opens the map (stick moves it, `LB` / `RB` zoom, `A` back to your tank), `Start` opens the menu. In menus the d-pad moves, `A` selects and `B` goes back.

## Co-op

- **Two on one computer** (Esc → Co-op → Add player 2): player 2 presses `A` on their controller or `Enter` on the
  keyboard. Both share the screen while close together; when they drive apart it splits into two halves.
- **Online** (Esc → Co-op, signed in with Google): the host gets a 6-letter code, the friend joins with it. The two
  computers connect directly (WebRTC); a Firestore room (`rooms/{code}`) is only used to set up the connection and is
  deleted right after. The host runs and saves the game; the guest's own save is left untouched.
- Money and upgrades are shared; every player has their own tank, fuel, hull, cargo and paint job.

## How it works

- **Fuel** only drains underground (driving, going up, drilling). Refill it at the Fuel Station.
- **Wear:** underground your tank slowly breaks down. Every layer (40 m) it wears 1.3× faster; armor slows it down.
  At 0% hull the tank is destroyed: your cargo is lost and you respawn at the garage.
- **Inventory (`I`):** 3 rows of 10 slots; items of the same kind stack. The Cargo Hold decides how many items you
  can carry in total. Drag a stack to another slot to sort, drag it out of the grid to drop all of it,
  or right-click → Drop… to drop a number of them. On a phone a tap opens that menu.
- **Upgrades**: Drill, Engine (a little faster driving and climbing per upgrade, up to 1.35×), Armor, Fuel Tank, Cargo Hold and Cooling, going Copper → Iron → Gold → Emerald → Amethyst → Cobalt
  → Obsidian (3 upgrades per tier) → Prismarine (5 upgrades). Obsidian is 10% better than Cobalt at everything,
  Prismarine another 25%, and once all six parts have at least one
  Prismarine upgrade the tank drives 1.2× as fast.
- **Drill tiers:** the drill decides how deep you get. Topsoil and Clay Pits break with the stock drill. Every deeper
  layer is cut in three parts that need upgrade I, II and III of one tier: Stone Depths Copper, Granite Halls Iron,
  Crystal Caves Gold, Basalt Deep Emerald, The Abyss Amethyst and The Core Cobalt. Each part is also harder to break
  (×1, ×1.3, ×1.6). The Drill card in the Garage shows how deep your drill reaches.
  **Meteorite** (from the Crystal Caves down, worth about an emerald) only breaks with an Obsidian drill.
  The other upgrades are about staying alive down there.
- **Skills** (Garage → Skills, €5,000 each): Turbo Boost (drive twice as fast), Scanner (a sonar pulse that shows
  ores, gems, gas and lava within 8 tiles, also in the dark), Overdrive Drill (drill 3× as fast) and Water Cannon
  (cools the nearest lava block into open space; every upgrade cools one more block). Every player has
  two skill slots (`Shift` and `Q`, or `LB` and `RB`) and clicks a skill to make it active (when both slots are full, it asks which one to swap).
  Each skill upgrades three times (€10,000, €25,000, €50,000) for a shorter cooldown: −3 s, −4 s and −6 s
  (the Water Cannon gets a block more instead).
  On a computer two skill bars at the bottom show which skill is ready, running or cooling down.
- **Cooling** (fifth upgrade): below 3000 m the heat wears your hull, and lava burns it hard while you stand next
  to it. Cooling cuts both.
- **Hazards:** gas pockets from 1000 m look like normal rock (green wisps give them away) and explode when you
  drill them out; lava veins from 4000 m can't be drilled or driven through. Open a tunnel next to lava and it runs
  in: down first, otherwise sideways, up to 10 blocks. Dynamite never gets rid of lava (a beam over lava goes, the
  lava stays). At the very bottom lies a floor of lava nobody gets through.
- **Market** (tabs Buy, Sell, Teleports): Teleport Home, Repair Kit (+25% hull), Jerrycan, Dynamite (blows
  up the 3×3 blocks around you, dearer the deeper you have been), Lift Beacon (your own teleport point, up to 3;
  remove one for €500 in the Teleports tab), Support Beam (€200, fills the open spot in front of you, also over lava),
  the LED light (three levels, each one brighter) and the Tow Cable. Everything you sell is worth 20% less than it
  used to be.
- **Tow cable (co-op):** stand next to a teammate who ran out of fuel and press Use; they follow you on the cable
  until you reach the surface.
- **Contract Office:** every morning up to three orders like "deliver 20 iron within 2 days" (or bars), paying
  20% more than the market.
- **Smelter:** 5 ore and 1 coal make a bar (copper, iron, silver, gold, cobalt) worth 1.5× the ore that went in.
- **Paint Shop:** colours per part, a sticker for the hull (star, lightning, heart, flames, skull, DSC) and a horn
  (classic, big truck, clown, little tune). Honk with `H` (`Y` on a controller); online your friend hears it too.
- **Lost miners:** from 1500 m on, a miner sometimes gets trapped in a little cave (an SOS pin on the depth meter).
  Dig to them, let them grab your Tow Cable and drive up to the surface for a reward. They come to live in town:
  they walk around the shops, wave when you pass, and in the morning one of them may give you a discount (fuel,
  repairs or Market items) or a tip where a crate is buried. The Contract Office lists everyone you rescued.
- **The mole** (Market, €5,000): rides on the back of your tank and points an arrow at what it smells: fossil
  stones and crates (level 1, 15 blocks), also gems (level 2, 20 blocks) and rich ore (level 3, 25 blocks), and a
  trapped miner. It wears a hat from the Paint Shop.
- **The Magma Worm** lives in The Core: it swims through the lava, pushes lava at you and bites when it's close.
  The Water Cannon (on the lava it's in) and dynamite (close to it) hurt it; after every hit it dives and comes back.
  Beat it for €5,000 and the Magma paint colour.
- **Random events** while you're underground: a vein of ore starts to glint (double ore for a while), or an old
  miner's crate is buried nearby (up to €200 and a few ores, no better than gold; crates glow in the dark and ping
  when you drive over them).
- **Fossils and relics:** fossil stones (rock with a pale ammonite in it, from 200 m down) give a fossil or relic when
  you break them, with a little ping; deeper ones give rarer and more valuable finds. Sell them, and
  collect them all in Achievements → Fossils & relics.
- **Highscores** (title screen and the pause menu): the players who earned the most in one run, selling, contracts,
  crates and rewards (achievement money doesn't count). Sign in with Google and your best run goes on the list with
  your first name when your game saves to the cloud (Firestore `scores/{uid}`: anyone may read the top 25, each player
  writes only their own row, the score only goes up). The list is read at most once every 5 minutes.
- **Clean Sweep** (hidden achievement): dig out every block of the mine (lava, bedrock and the shops' concrete
  don't count). It unlocks the Shadow skin (a black, see-through tank and mole) and a crown for the tank and the
  mole; switch them on and off in the Paint Shop.
- **Every achievement done** (all tiers, Clean Sweep included): your mole gets a pickaxe to carry, just for looks.
- **Achievements pay:** from tier II on, every achievement tier gives a little money (ore achievements less); the
  reward of the next tier is shown on each card. Ore Miner and the collectors have a sixth tier at 1000.
- **Prestige (New Game+):** once every part is Prismarine, the Garage offers a prestige: a new mine and a fresh start,
  with +10% on everything you earn per prestige level (★ next to the logo). Unlocked paint colours stay.
- **Out of fuel:** a tow truck brings you back to the garage; you lose your cargo and pay a fee.

There is no gravity: the tank stays wherever you stop it.
One block is 5 m. The mine is 178 blocks wide and 1400 deep (7000 m), with the shop platform in the middle and a
floor of lava below it. Saves from before the 5 m blocks keep their money, upgrades, items and achievements, but start
in a new mine.

**The Core** (from 5600 m, Cobalt drill): glowing magma rock, rivers of lava and far more heat, so Cooling really
matters down there. Its treasure is **Sunstone** (€2,400, worth more than a diamond).

All balance numbers (prices, wear, fuel, drill speed) live in `src/config.ts`.

Progress is saved automatically in the browser (localStorage), or with Esc → Save game. When you open the game you
choose Continue or New game. During development you can add `?nosave` to the URL to play without overwriting your save.

## Cloud saves

Sign in with Google (title screen or Options) and your save goes to Firestore (`saves/{uid}`, only readable and writable
by you, see `firestore.rules`). The game saves on this device every 5 minutes and after purchases; it uploads to the cloud on Save game,
every 15 minutes and when you close the game, and only when something changed. Offline the game saves on the device
and Firestore uploads the save once you are back online. A save holds only the dug-out tiles (a few KB). On phones and tablets an on-screen
direction pad and buttons appear.

## Project layout

| File | What it does |
|---|---|
| `src/world.ts` | The mine grid: layers, caves, ore veins and the shop platform, generated from a seed |
| `src/game.ts` | Game rules: tile-by-tile driving, digging, fuel, wear, inventory stacks and the shops |
| `src/render.ts` | Draws the sky, tiles, shops, particles, the tank and the underground darkness |
| `src/tank.ts` | The drill tank (side and top view), changing per upgrade tier |
| `src/textures.ts` | Pixel-art textures for rock, ore and cut gems, and the item icons |
| `src/ui.ts` | HUD and panels: title, pause menu, options, garage, market, fuel station, inventory |
| `src/minimap.ts` | The minimap and the big map: one pixel per tile; digging a block only redraws the 5×5 tiles around it |
| `src/keys.ts`, `src/settings.ts` | Key bindings and display settings, saved in the browser |
| `src/cloud.ts` | Google sign-in and cloud saves (Firebase) |
| `src/touch.ts` | On-screen controls for touch screens |
| `public/sw.js` | Service worker that stores the game for offline play |
| `src/config.ts` | Balance numbers |
