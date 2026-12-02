---
program: jdcad
area: DRAWING
kind: command
commands: [dw.holeTable]
keywords: [hole table, hole chart, tagged holes, A1, x y location, ordinate holes, hole schedule]
related: [cad-guide-shop-symbols, cad-dw-holenote]
order: 172
---
# Hole Table

Hole Table lists every hole a view shows end on, tags each one at the hole (A1, A2 ...) and gives its X and Y from an origin you click, its size, depth and thread.

## How to use it
1. Open the **TABLES** menu and click **Hole Table**.
2. Click the view.
3. Click the origin (X0 Y0): a corner or a hole of the view. A small cross marks it.
4. Click where the table goes (its top-left corner).
5. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Title | Starts at HOLE TABLE. |
| Group by Size | On: a letter for each size of hole, numbered within it (A1, A2, B1). Off: H1, H2, H3 ... |
| Precision | Decimal places of X, Y, sizes and depths. Starts at three. |

## Columns
HOLE, X LOC, Y LOC, SIZE (with its counterbore or countersink), DEPTH (THRU or the depth), THREAD.

## Good to know
- Holes are those made by **Hole**, threads made by **Thread** in a hole, and round holes an **Extrude** cut makes (a whole circle cut into the part).
- The table follows the design: a hole added, moved or resized shows at once.
- Double-click the table to change its title, grouping and precision.

## Where it is
{{ui:DRAWING › DRAWING › TABLES}}, in the menu

{{show:dw.holeTable}}
