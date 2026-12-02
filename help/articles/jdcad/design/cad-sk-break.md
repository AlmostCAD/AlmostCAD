---
program: jdcad
area: DESIGN
kind: command
commands: [sk.break]
keywords: [split line, cut line, divide, split at intersection]
related: [cad-sk-trim, cad-sk-extend]
order: 133
---
# Break

Break cuts a line into pieces at the places where other curves cross it.

## How to use it
1. In a sketch, open the menu under **MODIFY** and click **Break**. The prompt reads "Click a line to break it at its intersections".
2. Click the line. It is now cut into separate lines at each crossing. If nothing crosses it, AlmostCAD says "No intersections".

## Tips
- Break works on lines only. Nothing is removed. Each piece is a line of its own, so you can delete, dimension or move one piece.
- Use Break when you want to dimension one part of a long line without trimming anything.
- To remove a piece, use [Trim](cmd:sk.trim) instead.

## Where it is
{{ui:DESIGN › SKETCH › MODIFY}} (open the menu under the group name)

{{show:sk.break}}
