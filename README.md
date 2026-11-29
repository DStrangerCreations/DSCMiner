# DSC Miner

Graaf diep met je boortank, vind erts en edelstenen, verkoop ze boven en koop upgrades in de garage.
Het spel zelf is volledig Engelstalig.

## Starten

```powershell
npm install
npm run dev
```

Bouwen voor productie: `npm run build` (resultaat in `dist/`).

## Besturing

- `WASD`: rijden en boren in vier richtingen (rij tegen steen aan om erdoorheen te boren)
- `W`: omhoog klimmen langs een schachtwand; aan de oppervlakte alleen links, rechts en omlaag
- `I`: inventory · `E`: winkel gebruiken (boven) · `Esc`: menu

## Hoe het werkt

- **Brandstof** loopt alleen ondergronds leeg (rijden, vliegen, boren). Tanken bij het Fuel Station.
- **Slijtage:** ondergronds gaat je tank langzaam kapot. Per laag (40 m) gaat dat 1,3× sneller; pantser remt het af. Bij 0% wordt je tank vernietigd: lading kwijt, respawn bij de garage. Vallen geeft geen schade.
- **Inventory:** elk weggegraven blok neemt één slot in (ook aarde en steen, die zijn een paar muntjes waard).
- **Upgrades** (elk 6×): Drill, Armor, Fuel Tank en Cargo Hold, via Copper → Iron → Gold → Emerald → Amethyst → Cobalt.
  Elk onderdeel krijgt per niveau een andere vorm en kleur.
- Zonder brandstof haalt de sleeptruck je op naar de garage: je verliest je lading en betaalt een fee.

Alle balansgetallen (prijzen, slijtage, brandstof, boorsnelheid) staan in `src/config.ts`.
Voortgang wordt in de browser bewaard (localStorage). Tijdens ontwikkelen kun je met `?nosave` spelen zonder je save te overschrijven.
