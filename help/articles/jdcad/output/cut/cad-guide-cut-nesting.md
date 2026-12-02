---
program: jdcad
area: CUT
kind: guide
commands: [cut.addParts, cut.nest, cut.renest, cut.stock, cut.remnants, cut.rotate, cut.swap]
keywords: [nesting, nest, sheet layout, utilization, remnants, stock, cut list, plasma table]
related: [cad-cut-addparts, cad-cut-nest, cad-cut-stock, cad-cut-remnants, cad-cut-rotate, cad-guide-cut-programs]
order: 5
---
# Nesting parts on sheets

CUT lays the design's flat parts on sheets and writes the programs the cutting tables cut. It sits right after SHOP in the workspace menu.

## Steps
1. Switch to **CUT** in the workspace menu.
2. [Add Parts](cmd:cut.addParts): sheet metal parts (their flat patterns), flat plates, sketch profiles and DXF outlines, with how many, the material and thickness, the rotation rule and the priority.
3. Check the [Stock Library](cmd:cut.stock): the sizes on hand for each material and thickness.
4. [Nest](cmd:cut.nest). Every material and thickness gets its own nest.
5. Look over the sheets. Drag a part to move it, press {{key:R}} to turn it, [Swap Parts](cmd:cut.swap) to trade two places.
6. [Keep Remnants](cmd:cut.remnants) when the sheets are cut.

## How the nest is made
- Each part goes as far toward the sheet's start as it can, then as low as it can, at every turn its rotation rule allows, and the turn that ends nearest the start wins. A sheet is filled before the next is opened.
- The next sheet is the one that takes the most of what is left for what it costs: a remnant, a sheet size or a length of coil.
- Several orders of the parts are tried within the time limit, and the nest with the fewest parts left over and the least sheet used is kept.
- Every part stays a part gap (0.25 in at the start) from every other and an edge margin (0.125 in) from the sheet's edge, checked on the true outlines.
- Small parts can go inside the holes of bigger ones (Parts in Holes): each hole is tried first, so a part that fits one with little to spare (a 12" disc in a 13" ring) goes there instead of onto more sheet.
- On coil the sheet is as long as the parts need, to a little past the farthest part.

## Keeping up with the design
A part keeps its link to the design. When the design changes, the part's outline is worked out again and its nest is marked out of date; [Nest Again](cmd:cut.renest) makes it again. The parts, the nests and your moves are kept with the design and come back when you open it. Every change is one Undo step.

## Bending
A sheet metal part's [Bend Sequence](cmd:cut.bend) plays its bends on the press brake in SHOP.
