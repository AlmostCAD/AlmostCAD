---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.addFitting]
keywords: [insert fitting, elbow, tee, tap, wye, y, cross, transition, offset, damper, cap, boot, plenum, hood, tiles, place fitting]
related: [cad-guide-takeoff-add-fitting, cad-ref-takeoff-fittings, cad-takeoff-split, cad-takeoff-accessory]
order: 220
---
# Add Fitting

Places a fitting on the duct and connects it. Pick a tile, pick a Type, then click the duct.

## How to use it
1. Click **Add Fitting**. The **ADD FITTING** window opens with tiles in three groups.
2. Pick a tile. The rows above it change to what that fitting needs.
3. Pick a **Type** if the list shows more than one. The list changes to the duct under the pointer, with its own shape first.
4. Move over the duct. The hint says what a click would do. Click to place it.
5. The tool stays on for the next one. Click **OK** to end it, or **Cancel** to take back everything you placed.

## The tiles
| Group | Tiles |
| --- | --- |
| ON AN END | Elbow, Reducing elbow, Cap / End, Split (pants / Y), Boot, Plenum / grille box, Hood / cowl, Screen / wall plate, Curb / adapter |
| OFF A STRAIGHT | Tap / spin-in, Tee, Y / lateral, Cross, Tee up (riser) |
| IN A STRAIGHT | Duct, Transition, Offset, Offset & return, Damper, Fire / smoke / backdraft, Sound attenuator, Duct coil / heater, Access door, Splitter, Coupling / flex, Multi tap, Perforated tray |

## Tips
- Every fitting is offered on every duct shape. One made for another shape is placed with the duct changed for it: a transition goes in for you.
- Each placement is one step in Undo.
- For the full list of Types by duct shape, see [Every fitting you can add](help:cad-ref-takeoff-fittings).

## Where it is
{{ui:TAKEOFF › MODIFY › DUCT}} · right-click list

{{show:takeoff.addFitting}}
