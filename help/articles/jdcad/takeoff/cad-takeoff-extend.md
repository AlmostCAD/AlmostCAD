---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.extend]
keywords: [continue duct, carry on, lengthen, draw from end, prolong]
related: [cad-takeoff-duct, cad-guide-takeoff-draw, cad-guide-takeoff-connectors]
order: 250
---
# Extend

Draws more duct from the end of a duct.

## How to use it
1. Pick the end cap, or the straight at the end. Or click **Extend** and then click one.
2. Click where the duct goes. Click each turn.
3. A last click on a duct, an end, a box, a unit or an air device connects it. {{key:Enter}} ends it free.

## Tips
- The new duct carries the same line on. It starts with the size of the end it grows from.
- It only works at a capped or open end. If you click anything else, the message is "Click an end cap, or the straight at a capped or open end of a duct".
- With an end picked, you can also press {{key:E}}, or use **Extend from Here** in the right-click list.
- It uses the same window and keys as [Duct](cmd:takeoff.duct).

## Where it is
{{ui:TAKEOFF › MODIFY › DUCT}} (in the menu) · key {{key:E}} · right-click list

{{show:takeoff.extend}}
