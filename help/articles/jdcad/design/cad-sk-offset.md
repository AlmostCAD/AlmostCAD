---
program: jdcad
area: DESIGN
kind: command
commands: [sk.offset]
keywords: [offset curve, parallel copy, wall thickness sketch, inset, outset, O key]
related: [cad-sk-move, cad-sk-trim, cad-shell]
order: 134
---
# Offset

Offset makes a parallel copy of a line, an arc, a circle or a whole chain, set off by a distance you pick.

## How to use it
1. In a sketch, click **Offset** or press {{key:O}}.
2. Click a curve. Every curve joined to it comes along as one chain. If you already have curves selected, they are used and you go straight to step 3.
3. Move the cursor to the side you want. An **Offset** box shows the distance. Type a number to set it.
4. Click, or press {{key:Enter}}, to make the offset.

The prompt reads "Select curves (double-click selects the chain), then click the offset side. Type the distance".

## Tips
- For lines, the offset adds a dimension between the old line and the new one. Change the number later to move it.
- Offset a closed outline inward to draw a wall or a lip.
- If the offset cannot be made, a message tells you why, and nothing is added.

## Where it is
{{ui:DESIGN › SKETCH › MODIFY}} · key {{key:O}}

{{show:sk.offset}}
