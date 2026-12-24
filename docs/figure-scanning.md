# Figure scanning

**Scan → Figure** opens a toy Pokédex that names Pokémon figures such as Funko Pops. The Scan tab opens the card camera first; choosing **Figure** there goes straight to the Pokédex. It shows the Pokémon, plays its cry and reads everything the app knows about it aloud, with the current line lit. Nothing here changes the card collection.

## How it works

1. `FigureCamera` hands over frame after frame, or one photo when the scan button is pressed. A photo from the library is cropped to its main subject first (Apple Vision's foreground mask, iOS 17 and later).
2. `FigureVision` (`modules/card-scanner/ios`) runs `PokemonFigures.mlmodelc` on a 224 px square. It returns a similarity for all 1,025 species and for 39 everyday scenes such as an empty table or a trading card. It runs on the phone, so no photo is uploaded and there is no bill.
3. `src/lib/figure-match.ts` decides what the numbers mean:
   - **Seen:** the best species has to beat the best scene by a margin. Otherwise the Pokédex has "no data", or points to the card scanner when the scene is a card.
   - **Head start:** Pokémon that are sold as Pops rank above lookalikes that never were. The list is `POPS`; add new releases there. Every other species can still match.
   - **Live view:** frames are averaged. Two that agree are enough with a clear lead, four without one.
4. A wrong guess is easy to fix: the D-pad steps through the other guesses, and **Not it?** offers them with a search of every Pokémon.

The words come from `src/lib/pokedex-script.ts` and the bundled species data. The voice is Fred, which comes with iOS, or the app's usual voice pitched down when Fred is missing. With VoiceOver on, VoiceOver speaks instead.

## The device

The Pokédex is a Blender render (`scripts/blender-scanner-device.py`, `assets/blender/scanner-device.blend`) in two hinged panels, and the script measures where each blank screen and key sits. `ScannerDevice` lays live content over those rectangles in `assets/crafted/scanner/layout.json`, so art and controls stay lined up at any size. Phones keep it upright; an iPad on its side opens it like a book. With Reduce Motion it is already open.

## The model

[SigLIP 2](https://huggingface.co/google/siglip2-base-patch16-224) ViT-B/16 by Google (Apache 2.0). It compares pictures with words, so it needs no training photos. `scripts/figure-eval/build-model.py` bakes the species names into the picture half and compresses it from 178 MB to 69 MB. Rebuild it when `species.json` gains Pokémon. A new model is a native change: it needs a new build, not an EAS Update.

## Measurements

December 2026, with the shipping Swift code and matching rules on an M4 Mac. The pictures are 81 crops from three family photos of one Pokémon advent calendar, plus scenes without a Pokémon.

| Picture | Right |
| --- | --- |
| Figure clearly visible | 20 of 20 |
| Cropped tight | 8 of 8 |
| Loose framing, 1.4× / 1.8× / 2.4× | 7 / 7 / 4 of 8 |
| Partly hidden behind others | 6 of 12 |
| No Pokémon, correctly refused | 17 of 17 |

The head start and margins were tuned on these same pictures, which clearly show about 14 species, so expect other figures to do worse. A photo of a whole group names only one of them. To measure more figures, crop photos into a folder and follow the notes at the top of `scripts/figure-eval/identify.swift` and `evaluate.cjs`.

Speed, heat and the live camera still need a physical iPhone; the simulator has no camera.
