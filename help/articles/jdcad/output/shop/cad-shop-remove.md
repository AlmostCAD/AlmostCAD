---
program: jdcad
area: SHOP
kind: command
commands: [shop.remove]
keywords: [delete machine, take off floor, get rid of machine, hide machine]
related: [cad-shop-add, cad-guide-shop-floor, cad-shop-resetlayout]
order: 40
---
# Remove Machine

Remove Machine takes the picked machine off the floor.

## How to use it
1. Click the machine.
2. Click **Remove Machine**, or press {{key:Del}}.

You can also use Remove in the MACHINE panel, or right-click the machine in the browser and choose **Remove**. If a simulation is playing on that machine, it closes.

## Tips
- To keep the machine but leave it out, hide it instead: click its eye in the browser. A hidden machine is not used for any piece, and the job flow skips it.
- If you remove the only machine of a kind, that step of a piece's job flow in the bottom bar is grayed out. Its tip reads "No ... on the floor". Add one again with [Add Machine](cmd:shop.add).
- {{key:Ctrl+Z}} puts it back.
- [Reset Layout…](cmd:shop.resetLayout) puts the whole generic shop back.

## Where it is
{{ui:SHOP › FLOOR › LAYOUT}} · key {{key:Del}}

{{show:shop.remove}}
