---
program: jdcad
area: SHOP
kind: command
commands: [shop.weld]
keywords: [mig, tig, welding table, weld seams, corner welds, welder, tack, bead, arc time]
related: [cad-ref-shop-machines, cad-shop-spot, cad-guide-shop-job-flow]
order: 230
---
# MIG / TIG Weld

MIG / TIG Weld welds a piece's seams on the welding table. The gun travels each seam at the welding speed.

## How to use it
1. Make sure a welding table is on the floor.
2. Click **MIG / TIG Weld**. The WELDING panel opens.
3. Press **Run**. The gun runs each seam. The arc is on only while the gun travels a seam. The bead grows behind it. **Step** goes to the next seam.

## What gets welded
- A duct is a box of four sheets. Its two L halves slide together. A Pittsburgh lock needs no arc. The gun runs the four long corner seams of a welded seam, and the part is turned over for the corners on its underside. A duct with TDC ends gets its corners tacked.
- A sheet metal piece is folded on the table, and the gun runs the corner seams where two flanges meet.
- With no piece, it welds a sample: a 12 x 12 x 24 box of 16 ga.

## The panel
Machine, Piece, Seams (how many, their length, and the TDC tacks), Speed (in/min), and Time (the arc time and the whole run). The checks say whether the piece fits on the table top. If it hangs over, it tells you by how much.

## Tips
- Enter the welding speed in [Shop Machines](cmd:shop.machines). Without it, a generic speed is used and the panel says so.
- Welding is the last step of most pieces in the job flow. A duct whose seam is not welded (a Pittsburgh lock, for example) shows "Assemble" instead of "Weld + assemble".

## Where it is
{{ui:SHOP › ASSEMBLE › WELD}}

{{show:shop.weld}}
