---
program: jdcad
area: DESIGN
kind: command
commands: [sk.extend]
keywords: [lengthen, stretch line, extend to, make longer]
related: [cad-sk-trim, cad-sk-break]
order: 132
---
# Extend

Extend lengthens a line until it meets the next curve.

## How to use it
1. In a sketch, open the menu under **MODIFY** and click **Extend**. The prompt reads "Click near the end of a line to extend it".
2. Click the line close to the end you want to lengthen.
3. The line grows to the next curve in its way and is tied to it.

## Tips
- Click close to the end that should move. The end nearer your click is the one that extends.
- Extend works on lines only. If there is nothing in the way, AlmostCAD says "Nothing to extend to" and the line stays as it is.
- To cut away instead, use [Trim](cmd:sk.trim).

## Where it is
{{ui:DESIGN › SKETCH › MODIFY}} (open the menu under the group name)

{{show:sk.extend}}
