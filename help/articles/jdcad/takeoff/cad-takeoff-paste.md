---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.paste]
keywords: [ctrl v, place copy, drop copies, put duct]
related: [cad-takeoff-copy, cad-guide-takeoff-disconnect-delete, cad-guide-takeoff-connectors]
order: 160
---
# Paste

Puts the copied duct lines where you point.

## How to use it
1. Copy duct lines with [Copy](cmd:takeoff.copy) ({{key:Ctrl+C}}).
2. Click **Paste** or press {{key:Ctrl+V}}.
3. The copies follow the pointer over the plan.
4. Click where they go. {{key:Enter}} puts them where they are now. {{key:Esc}} stops.
5. The new lines are picked. They are named after the old ones with "-copy".

## Tips
- The copies come in unconnected. Drag their ends onto a duct to connect them. See [Connectors](help:cad-guide-takeoff-connectors).
- Branches and tees stay joined only between lines you copied together. A box, a drop or a unit at an end is left open.
- The copies keep their sizes and heights.
- Paste is grayed out until you have copied something. With nothing copied the message is "Nothing to paste: pick duct lines and press Ctrl+C first".
- Each paste is one step in Undo.

## Where it is
{{ui:TAKEOFF › MODIFY › EDIT}} · key {{key:Ctrl+V}} · right-click list

{{show:takeoff.paste}}
