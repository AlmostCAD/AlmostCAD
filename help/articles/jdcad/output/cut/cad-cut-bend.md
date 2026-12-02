---
program: jdcad
area: CUT
kind: command
commands: [cut.bend]
keywords: [press brake, brake, bend order, bends]
related: [cad-guide-cut-nesting, cad-shop-bend, cad-guide-shop-bend-sequence]
order: 12
---
# Bend Sequence

Bend Sequence plays a sheet metal part's bends on the press brake, from the cutting list.

## How to use it
1. Pick the part: click it on a sheet, or right-click its row in the browser and pick **Bend Sequence**.
2. Click {{ui:CUT > NEST > PARTS > Bend Sequence}}.
3. SHOP opens with the part in the bottom bar and the brake playing its bends: the order, the back gauge, the tons, and what would hit the ram, the die or the fingers.

Only a sheet metal part has bends: a plate, a sketch profile or a DXF outline is refused in words. The body must be shown in the design. With nothing picked, the first sheet metal part on the list plays.
