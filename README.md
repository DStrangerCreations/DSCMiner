# DSC Miner

Graaf diep met je mijnkarretje, vind erts en edelstenen, verkoop ze boven en koop upgrades in de garage.
Het spel zelf is volledig Engelstalig.

## Starten

```powershell
npm install
npm run dev
```

Bouwen voor productie: `npm run build` (resultaat in `dist/`).

## Besturing

- `A` / `D`: rijden, en zijwaarts boren als je tegen een blok aan rijdt
- `S`: naar beneden boren · `W`: omhoog vliegen met de boosters
- `I`: inventory · `E`: winkel gebruiken (boven) · `Esc`: menu

## Hoe het werkt

- **Brandstof** loopt alleen ondergronds leeg (rijden, vliegen, boren). Tanken bij het Fuel Station.
- **Slijtage:** ondergronds gaat je karretje langzaam kapot. Per laag (40 m) gaat dat 1,3× sneller; pantser remt het af. Repareren in de Garage.
- **Inventory:** elk weggegraven blok neemt één slot in (ook aarde en steen, die zijn een paar muntjes waard).
- **Upgrades** (elk 6×): Drill, Armor, Fuel Tank en Cargo Hold, via Copper → Iron → Gold → Emerald → Amethyst → Cobalt.
  Elk onderdeel krijgt per niveau een andere vorm en kleur.
- Zonder brandstof of met een kapotte wagen haalt de sleeptruck je op: je verliest je lading en betaalt een fee.

Alle balansgetallen (prijzen, slijtage, brandstof, boorsnelheid) staan in `src/config.ts`.
Voortgang wordt in de browser bewaard (localStorage). Tijdens ontwikkelen kun je met `?nosave` spelen zonder je save te overschrijven.
