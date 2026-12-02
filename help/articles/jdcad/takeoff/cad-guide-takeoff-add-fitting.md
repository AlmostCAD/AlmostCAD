---
program: jdcad
area: TAKEOFF
kind: guide
commands: [takeoff.addFitting]
keywords: [insert tee, put in elbow, wye, lateral, cross, transition, offset, damper, cap, end cap, boot, plenum, hood, curb, tile, fitting type, round to rect]
related: [cad-takeoff-addfitting, cad-ref-takeoff-fittings, cad-guide-takeoff-properties, cad-guide-takeoff-draw, cad-guide-takeoff-duct-tab]
order: 100
---
# Add Fitting: tiles, rows and types

[Add Fitting](cmd:takeoff.addFitting) is a window of tiles. You pick a tile, set what it asks for, and click on the duct. The page [Every fitting you can add](help:cad-ref-takeoff-fittings) lists every Type for every duct shape.

## Place a fitting
1. Click **Add Fitting** in {{ui:TAKEOFF › MODIFY › DUCT}} or {{ui:TAKEOFF › DUCT › ALMOSTCAM}}. The **ADD FITTING** window opens.
2. Pick a tile. The rows above the tiles change to what that fitting needs.
3. Set the rows (see the table).
4. Pick a **Type** if more than one is listed. The list follows the duct under the pointer, with its own shape first.
5. Move over the duct. The hint says what a click does. Click to place it.
6. The tool stays on. Place the next one, or click **OK** to end. **Cancel** takes back everything you placed in this go.

## The three groups
| Group | Where a click goes | Tiles |
| --- | --- | --- |
| ON AN END | At the end of a duct | Elbow, Reducing elbow, Cap / End, Split (pants / Y), Boot, Plenum / grille box, Hood / cowl, Screen / wall plate, Curb / adapter |
| OFF A STRAIGHT | On the side of a straight (a tee up: on its top; a tee down: on its bottom) | Tap / spin-in, Tee, Y / lateral, Cross, Tee up (riser), Tee down (drop) |
| IN A STRAIGHT | In the middle of a straight | Duct, Transition, Offset, Offset & return, Damper, Fire / smoke / backdraft, Sound attenuator, Duct coil / heater, Access door, Splitter, Coupling / flex, Multi tap, Perforated tray |

## The rows
| Row | Choices and what it does |
| --- | --- |
| Turn | 90°, 45°, Up, Down. For an elbow. |
| End | Cap, Open, Riser, Drop. How the end is finished. |
| Legs | 2 or 3. For a split. |
| Angle | 45° or 90°. For a branch. |
| Branch size | Blank gives a round duct about half the main's width, at least 6". A rectangular tee, Y or cross gets a rectangular branch half the main's width and as deep. A rectangular tap gets a square about as big as that round. |
| Size after | Blank gives a duct 2" narrower, or about as big. |
| Up / down | How far a rise or drop goes. Starts at 6 in. |
| Type | The fitting as AlmostCAM makes it. |

Only the rows that fit the tile are shown.

Under them, **Connectors & Seam** and **Material & Gauge** set what AlmostCAM makes the fitting with, as in the DUCT tab's tools. See [The DUCT tab](help:cad-guide-takeoff-duct-tab).

## Every fitting on every duct
You can add every fitting to every kind of duct. If you pick one made for another shape, it is placed with the duct changed for it. For example, a transition goes in for you. The Types list shows the fittings for the duct's own shape first.

## After it is placed
- Pick it to change it. Its **Type**, size and values are in the PROPERTIES panel. See [The PROPERTIES panel](help:cad-guide-takeoff-properties).
- To take it out, pick it and press {{key:Delete}}. The duct on each side is left with an open end.

## Tips
- Placing a damper, an access door or a splitter is the same as [Add Accessory](cmd:takeoff.accessory).
- A tap can be turned into a tee, and a tee into a tap, in PROPERTIES.
- If the straight it sits in is shorter than the fitting, PROPERTIES shows a **Room** row. Check where it goes.
