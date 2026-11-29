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
- `W`: ondergronds omhoog rijden (of boren); aan de oppervlakte alleen links, rechts en omlaag
- `I`: inventory · `E`: winkel gebruiken (boven) · `Esc`: menu (Resume, Save game, Options)
- Alle toetsen zijn aan te passen via Esc → Options; dat wordt in de browser onthouden.

## Hoe het werkt

- **Brandstof** loopt alleen ondergronds leeg (rijden, omhoog rijden, boren). Tanken bij het Fuel Station.
- **Slijtage:** ondergronds gaat je tank langzaam kapot. Per laag (40 m) gaat dat 1,3× sneller; pantser remt het af. Bij 0% wordt je tank vernietigd: lading kwijt, respawn bij de garage. Vallen geeft geen schade.
- **Inventory (`I`):** 3 rijen van 10 vakken; gelijke items stapelen. De Cargo Hold bepaalt hoeveel items je in totaal draagt (25 → 120). Sleep een stapel naar een ander vak om te sorteren, buiten het raster om alles weg te gooien, of rechtsklik → Drop… om een aantal weg te gooien.
- **Upgrades** (elk 6×): Drill, Armor, Fuel Tank en Cargo Hold, via Copper → Iron → Gold → Emerald → Amethyst → Cobalt.
  Elk onderdeel krijgt per niveau een andere vorm en kleur.
- Zonder brandstof haalt de sleeptruck je op naar de garage: je verliest je lading en betaalt een fee.

De mijn is 128 tegels breed en 420 diep; het platform met de winkels staat in het midden.
Alle balansgetallen (prijzen, slijtage, brandstof, boorsnelheid) staan in `src/config.ts`.
Voortgang wordt automatisch in de browser bewaard (localStorage), en via Esc → Save game. Bij het openen kies je Continue of New game. Tijdens ontwikkelen kun je met `?nosave` spelen zonder je save te overschrijven.
