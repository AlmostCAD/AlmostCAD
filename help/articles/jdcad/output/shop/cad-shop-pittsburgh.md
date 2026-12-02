---
program: jdcad
area: SHOP
kind: command
commands: [shop.pittsburgh]
keywords: [pittsburgh lock, lock former, pocket, snaplock, seam, pittsburgh machine, lock seam]
related: [cad-shop-edger, cad-ref-shop-machines, cad-guide-shop-job-flow]
order: 190
---
# Pittsburgh Lock

Pittsburgh Lock runs a panel edge through the Pittsburgh machine and shows the pocket of the lock seam forming.

## How to use it
1. Make sure a Pittsburgh machine is on the floor.
2. Click **Pittsburgh Lock**. The ROLL FORMING panel opens.
3. Press **Run**. The edge is formed station by station. **Step** goes to the next station.

## The panel
It shows the machine, the Edge profile, the Panel and how wide the blank is cut (body plus allowance for the pocket), the Stations, the Feed and the Time. An EDGE SECTION drawing shows the shape at the station in view. The CHECKS cover the gauge, the allowance, the panel length against the stations, and the width.

## Tips
- A Pittsburgh seam has two halves: the pocket from this machine and the male edge from the edger. See [Male Edge](cmd:shop.edger).
- A duct piece with a Pittsburgh seam gets this step in its job flow. A piece with no Pittsburgh seam skips it.
- Fill in the machine's stations, thickest sheet and feed in [Shop Machines](cmd:shop.machines).
- With no piece in the bar, the machine runs a sample panel.

## Where it is
{{ui:SHOP › FORM › FORMERS}}

{{show:shop.pittsburgh}}
