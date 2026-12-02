---
program: jdcad
area: PRINT
kind: command
commands: [print.split]
keywords: [too big, cut in half, dowel pins, large part, split part]
related: [cad-guide-printing, cad-print-slice, cad-print-settings]
order: 61
---
# Split for Bed

Split for Bed cuts a part bigger than the bed in two, across its longest side that is too long, at its middle. It adds a Plane Cut step on the timeline (Split, the cut filled) with dowel pin pockets in both halves and the pins as bodies of their own. Both halves and the pins go on the plates and are arranged. The cut and the plate's change are one undo step: Ctrl+Z puts the part back whole on the plate. Edit the Plane Cut step to move the cut or change the pins.

## How to use it
1. Click **Split for Bed**, or the button under the check, or right-click the part and pick **Split for Bed**. With nothing picked it takes the first part too big for the bed, on the plate shown first, then on the others.
2. Set the pins and click **OK**. Split again if a half is still too big.

## Options
- **Pins** (2), **Pin Diameter** (1/4 in), **Pin Depth** into each half (1/2 in), **Pin Clearance** on the radius (0.006 in).

## When it refuses
- Every part fits: "Every part fits the bed".
- Pins outside 0 to 12, a diameter or depth of 0, or a negative clearance is refused.
- A pin needs its diameter of wall round it. A thin part has room for fewer pins than asked: the message says how many were made.
- A solid: Split for Bed cuts mesh bodies. Split the solid with SOLID › MODIFY › Split Body at a construction plane.

## Where it is
{{ui:PRINT › SETUP › CHECK}}

{{show:print.split}}
