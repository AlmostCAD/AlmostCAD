---
program: jdcad
area: SHOP
kind: guide
commands: []
keywords: [job flow, route, routing, process, shop route, work order, sequence of machines, beads, SMACNA, liner, flow arrows]
related: [cad-shop-flow, cad-shop-arrows, cad-shop-flowstop, cad-shop-labels, cad-ref-shop-machines, cad-guide-shop-floor]
order: 3
---
# Follow a job through the shop

Job flow shows the path each piece of your design takes across the floor, machine by machine.

## Run it
1. Place the machines you own (see [the shop floor](help:cad-guide-shop-floor)).
2. Click [Play Job Flow](cmd:shop.flow). The bottom bar shows "Job flow" bar for the picked piece.
3. Press {{key:Space}} to play. Arrows from [Flow Arrows](cmd:shop.arrows) and labels from [Machine Labels](cmd:shop.labels) show the path.
4. To stop, use Stop Job Flow in the menu or press {{key:Esc}}.

## The routes
- **Sheet metal parts:** cut, brake, weld or assemble.
- **Rectangular duct:** cut; beads if needed; Pittsburgh and the male edge for Pittsburgh seams; TDC flanges for TDC/TDF ends; liner pins if lined; brake; assemble.
- **Round duct:** cut, pins if lined, rolls, assemble.
- **Frames:** weld.

## When beads are added
A rectangular panel goes to the beader when the SMACNA rule applies: the side is 19 in or wider, the panel is over 10 sq ft, the gauge is 20 or lighter, the duct is not lined, and pressure is assumed 3 in wg or less.

## If a machine is missing
A step with no machine on the floor is skipped or left unmatched. Add the machine and run again.

> Note: The shear and the spot welder are not in any route.
