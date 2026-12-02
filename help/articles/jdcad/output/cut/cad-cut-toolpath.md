---
program: jdcad
area: CUT
kind: command
commands: [cut.toolpath]
keywords: [simulate, play program, check program, verify program]
related: [cad-guide-cut-programs, cad-shop-toolpath, cad-guide-shop-toolpath]
order: 62
---
# Toolpath Check

Toolpath Check plays a nested sheet's program on the table in SHOP and checks it.

## How to use it
1. Pick a sheet: click a part on it, or right-click a sheet in the browser and pick **Toolpath Check**. With nothing picked, the first sheet of the nest in the NEST panel plays.
2. Click {{ui:CUT > PROGRAM > PROGRAMS > Toolpath Check}}.
3. SHOP opens the plasma table (or the laser) with the program: holes first, rapids over cut parts, open cuts, the separation cut, the time it takes.

A coil sheet plays on the coil's whole length. The laser has no post yet: its path plays in the plasma's dialect. SHOP's [Cut the Piece](cmd:shop.cutPiece) plays the program of the sheet a part is nested on too.
