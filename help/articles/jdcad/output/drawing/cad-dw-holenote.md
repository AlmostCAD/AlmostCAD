---
program: jdcad
area: DRAWING
kind: command
commands: [dw.holeNote]
keywords: [hole note, thread note, hole callout, tapped hole, counterbore, countersink, depth, THRU, 2X]
related: [cad-guide-shop-symbols, cad-hole, cad-thread, cad-dw-holetable]
order: 170
---
# Hole and Thread Note

Hole and Thread Note writes a hole's callout on a leader: its size, THRU or its depth, its counterbore or countersink, and its thread. The words come from the hole and change when it does.

## How to use it
1. Open the **TEXT** menu and click **Hole and Thread Note**.
2. Click a hole: its circle where it is seen end on, or its side seen across.
3. Click where the note goes.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Precision | Decimal places of the sizes (.X to .XXXX). Starts at three. |
| Count | **This Hole**, or **Same Size (nX)**: the number of holes of its size the view shows, in front (2X Ø.406 THRU). |
| One Line | Everything on one line, the parts set off by commas. |

## What it reads
- Holes made by **Hole** (simple, counterbore, countersink, tapped, taper tapped), threads made by **Thread** in a hole, and round holes an **Extrude** cut makes (a whole circle cut into the part). An Extrude hole is THRU when nothing of the part is left past its end: Through All, or a distance that reaches the far face, like a 1 in cut into a 1 in plate. Else its depth is how far it goes into the part, from where the part starts. A circle cut where there is no part makes no hole.
- A tapped hole's first line is its tap drill, the next its thread as the feature keeps it (3/8-16 UNC-2B) with its depth or THRU.
- A cut that is not one whole circle (a slot, or a circle with an island inside) is not a hole to this command: put a **Leader** note on it.

## Where it is
{{ui:DRAWING › DRAWING › TEXT}}, in the menu

{{show:dw.holeNote}}
