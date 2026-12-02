---
program: jdcad
area: SHOP
kind: command
commands: [shop.flow]
keywords: [job flow, play job, run through shop, workflow, route, production flow, walk the piece]
related: [cad-guide-shop-job-flow, cad-shop-flowstop, cad-shop-arrows, cad-ref-shop-machines]
order: 90
---
# Play Job Flow

Play Job Flow runs the piece in the bottom bar through the shop, one machine after another, from the first cut to the last weld.

## How to use it
1. Pick the piece in the bottom bar. The arrows at its left go to the first, previous, next and last piece. The piece's name is on the right, like "Sample Duct · piece 1 of 3".
2. Click **Play Job Flow**, or press {{key:Space}} with no simulation open. You can also press the play button in the bar.
3. Each machine on the piece's route plays in turn. The camera goes to each one. The step you are on is lit in the bar, and finished steps get a check mark.
4. At the end, the last machine puts its work away, the view goes back to the whole floor, and the steps that played stay checked.

Press {{key:Esc}} or [Stop Job Flow](cmd:shop.flowStop) to stop.

## What if a machine is missing
A step whose machine is not on the floor, or is hidden, is skipped, and a message says which one to add. It is not checked off.

## Tips
- Click a step in the bar to stop the flow there and play just that machine.
- Picking another piece stops the flow.
- If you change the floor while it plays (move a machine, change Shop Machines), the flow carries on from the step it was at.
- The route depends on the piece. See [the job flow guide](help:cad-guide-shop-job-flow).

## Where it is
{{ui:SHOP › FLOOR › FLOW}} · key {{key:Space}}

{{show:shop.flow}}
