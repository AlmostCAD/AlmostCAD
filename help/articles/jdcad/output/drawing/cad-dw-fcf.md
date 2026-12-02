---
program: jdcad
area: DRAWING
kind: command
commands: [dw.fcf]
keywords: [feature control frame, gd&t, geometric tolerance, position, flatness, perpendicularity, datum reference, mmc, composite]
related: [cad-guide-shop-symbols, cad-dw-datum, cad-dw-tolerance]
order: 165
---
# Feature Control Frame

Feature Control Frame places a geometric tolerance: the characteristic's symbol, the tolerance with its zone and modifiers, and up to three datums.

## How to use it
1. Click **Feature Control Frame** in the SYMBOLS group.
2. Pick **Attach To**:
   - **Leader**: click the edge or point the frame points at, then click where the frame goes.
   - **Dimension**: click a dimension; the frame goes under it at once, so fill in the frame first.
   - **None**: click where the frame goes.
3. Fill in the frame.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Characteristic | Straightness, Flatness, Circularity, Cylindricity, Profile of a Line, Profile of a Surface, Angularity, Perpendicularity, Parallelism, Position, Concentricity, Symmetry, Circular Runout, Total Runout. |
| Diameter Zone | Puts Ø before the tolerance. |
| Tolerance | The tolerance as written (.010). |
| Modifier, Second Modifier | M, L, F, P, T, S, U (circled) or ST (boxed) after the tolerance. |
| Projected Height | The P zone's height, shown when a modifier is P. |
| Primary / Secondary / Tertiary Datum | The datum letters, each with its own **Modifier** (M, L or S). |
| LOWER ROW (COMPOSITE) | Tick **Composite** for a second row under the first: **Lower Tolerance**, **Lower Diameter Zone**, **Lower Datums** (letters with spaces between). |

## Good to know
- Form tolerances (Straightness, Flatness, Circularity, Cylindricity) take no datums: the dialog says so.
- A frame hung on a dimension moves with it and is deleted with it.
- Double-click a frame to change it.

## Where it is
{{ui:DRAWING › DRAWING › SYMBOLS}}

{{show:dw.fcf}}
