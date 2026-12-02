---
program: jdcad
area: DESIGN
kind: command
commands: [sk.trim]
keywords: [cut away, trim lines, remove segment, clean up corners, T key]
related: [cad-sk-extend, cad-sk-break, cad-sk-fillet]
order: 131
---
# Trim

Trim removes the part of a line, arc or circle that sits between other lines. You click the piece you do not want.

## How to use it
1. In a sketch, click **Trim** or press {{key:T}}. The prompt reads "Click the segments to remove".
2. Click the piece of a curve to remove. The piece goes up to the next line that crosses it.
3. Keep clicking to remove more. Press {{key:Esc}} to stop.

## Tips
- Trim cuts the piece you click back to the nearest curves that cross it. If nothing crosses it, the whole curve goes.
- Projected (purple) curves cannot be trimmed. AlmostCAD says "Cannot trim this".
- To clean up a corner where two lines run past each other, click the two extra tails.
- To make a line longer instead, use [Extend](cmd:sk.extend). To cut a line without removing anything, use [Break](cmd:sk.break).
- Undo brings a trimmed piece back.

## Where it is
{{ui:DESIGN › SKETCH › MODIFY}} · key {{key:T}}

{{show:sk.trim}}
