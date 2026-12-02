---
program: jdcad
area: SHOP
kind: command
commands: [shop.flowStop]
keywords: [stop, halt, cancel flow, pause job]
related: [cad-shop-flow, cad-guide-shop-job-flow]
order: 110
---
# Stop Job Flow

Stop Job Flow stops the job flow where it is.

## How to use it
1. While the flow plays, click the **FLOW** label in the ribbon (it has a small arrow) and choose **Stop Job Flow**.
2. Or press {{key:Esc}}, or press the pause button in the bottom bar.

The machine you were on stays open, paused. You can look around it, step it, or press play on it.

## Tips
- To go on, play the machine's own simulation from the bar by clicking its step, or start [Play Job Flow](cmd:shop.flow) again.
- Clicking a different step in the bar also stops the flow, and plays that machine.
- Picking another piece stops it too.

## Where it is
{{ui:SHOP › FLOOR › FLOW}} (in the group's menu)

{{show:shop.flowStop}}
