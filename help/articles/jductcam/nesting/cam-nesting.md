---
program: jductcam
area: Nest
kind: guide
commands: []
keywords: [nest, nesting, coil, sheet, margin, part gap, separation cut, rotation, utilization, true shape, interlock, nest limit, table length, scrap, one gauge per sheet, free angle]
related: [cam-nest-screen, cam-nest-manual-layout, cam-cut-order, cam-shop-rules, cam-troubleshoot-nest, cam-nest-extras]
order: 100
summary: How AlmostCAM lays the pieces on the coil, splits the job into sheets and ends each sheet with the separation cut.
---
# Nesting on the coil

AlmostCAM nests every blank of the job on the coil for you. You never press a Nest button. The Nest tab always shows the current result.

## The shop's rules

The nest follows the NESTING & MACHINE rules on Shop Standards:

- **Coil width**: the width the pieces must fit across.
- **Table length (longest part)**: how long one sheet can run. When a sheet reaches it, the next piece goes on a new sheet.
- **Edge margin**: the clear space kept from the start of the sheet.
- **Coil side hold-off (0 = use the full coil)**: the space kept from the two coil edges. Set it to 0 if you cut right to the mill edge.
- **Part gap**: the space kept between parts.
- **Allow rotation (1=on 0=off)**: whether a part may be turned.
- **True-shape nesting (1=on 0=column)**: on by default.
- **Free-angle sweep step (0=edges only)**: how finely the nest tries turned angles.

The shipped numbers are neutral starting values. Put in your own measured ones. See [Shop Standards](help:cam-standards-screen).

## How the auto-nest places pieces

1. The job's blanks are expanded by quantity.
2. Pieces are sorted by size, largest first. The largest piece is tried in each of its turns.
3. Each piece goes where it fits tightest against what is already on the sheet. Smaller pieces tuck into the gaps of larger ones, so L-shapes and notched pieces interlock.
4. With rotation on, a piece may be turned square to a long straight edge, or at angles on the sweep step. Parts keep their cutting direction: outers clockwise, holes counter-clockwise.
5. The program also runs the plain column layout. Whichever uses less coil wins, so true-shape nesting never makes a nest worse.
6. After the last piece of a sheet, the separation cut goes just to the right of the rightmost part.

## One gauge and one material per sheet

A sheet is cut off one coil. So every piece on a sheet is the same gauge and material, and each sheet's program runs at its own feed. A job with 24 ga and 22 ga pieces gets separate sheets for each. The job report lists them, for example "24 ga galvanized: sheets 1-2".

## Reading the result

- The sheet card title names the program: the job number and a three-digit sheet number.
- **UTILIZATION** is the area of the parts over the area of coil used, up to the separation cut.
- The red line is the separation cut.
- A machine file can change the stock: a fixed sheet has no separation cut, and a sheet machine can have a shear cut instead. See [The Nest screen](help:cam-nest-screen).

## Tips

- To keep parts from turning, set Allow rotation to 0.
- A blank wider than the coil cannot be nested. See [A job that will not nest](help:cam-troubleshoot-nest).
- A piece longer than the table can be cut in two or more. See [Fillers, oversize pieces and remnants](help:cam-nest-extras).
- The order the parts are cut in is [the cut order](help:cam-cut-order).
