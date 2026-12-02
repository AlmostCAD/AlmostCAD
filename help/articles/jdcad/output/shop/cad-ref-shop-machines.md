---
program: jdcad
area: SHOP
kind: reference
commands: []
keywords: [machines, plasma, laser, shear, press brake, brake, TDC, Pittsburgh, edger, beader, rolls, welding table, spot welder, pin spotter, what each machine does]
related: [cad-guide-shop-floor, cad-guide-shop-job-flow, cad-guide-shop-machine-settings]
order: 2
---
# The shop machines

There are 12 machine types. Each one acts on the pieces of the open design.

| Machine | What it does with the design |
| --- | --- |
| Plasma table | Cuts flat blanks and plates. Use [Cut the Piece](cmd:shop.cutPiece) to see the cut. |
| Laser table | Cuts flat blanks and plates. |
| Shear | Squares and cuts sheet. See [Shear](cmd:shop.shear). |
| Press brake | Bends flanges and checks the bend sequence. See [Bend Sequence](cmd:shop.bend). |
| TDC former | Forms TDC/TDF duct flanges. See [TDC Flange](cmd:shop.tdc). |
| Pittsburgh | Locks the Pittsburgh seam. See [Pittsburgh Lock](cmd:shop.pittsburgh). |
| Edger | Forms the male edge for a Pittsburgh seam. See [Male Edge](cmd:shop.edger). |
| Beader | Puts stiffening beads in large panels. See [Beads](cmd:shop.beader). |
| Rolls | Rolls round duct. See [Roll a Round](cmd:shop.rolls). |
| Welding table | Welds frames and assemblies. See [MIG / TIG Weld](cmd:shop.weld). |
| Spot welder | Spot welds. See [Spot Weld](cmd:shop.spot). |
| Pin spotter | Pins liner to lined duct. See [Pin Spotter](cmd:shop.pins). |

## Routes
The [job flow](help:cad-guide-shop-job-flow) sends each kind of piece through some of these machines. The shear and the spot welder are on the floor and can be played, but they are not in any route.

## Limits
Each machine has limits you set in [Preferences > Shop Machines](help:cad-guide-shop-machine-settings): cutting area, brake length and tons, V dies, shear blade, former stations and so on.
