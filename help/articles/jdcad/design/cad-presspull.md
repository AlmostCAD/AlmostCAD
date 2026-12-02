---
program: jdcad
area: DESIGN
kind: command
commands: [presspull]
keywords: [push pull, offset face, move face, grow, shrink, thicken face, Q key]
related: [cad-extrude, cad-fillet]
order: 40
---
# Press Pull

Press Pull moves a face in or out to make a part bigger or smaller. If you pick an edge, it rounds it.

## How to use it
1. Click **Press Pull** or press {{key:Q}}.
2. Click a flat face on the body. The prompt reads "Select a planar face (or an edge to fillet)".
3. Set the **Distance**. It starts at 1/4 in. Drag the arrow that stands on the middle of the face, or type the number in the box beside it.
4. Click **OK**.

## Tips
- Pick an edge instead of a face and Press Pull turns into [Fillet](cmd:fillet).
- It is also in the right-click marking menu.
- The arrow points out from the face. Drag it back into the body, or type a negative number, to push the face in. It lands on 1/16 in steps; hold {{key:Shift}} to drag free.
- Type the number for an exact amount. Fractions work.

## Where it is
{{ui:DESIGN › SOLID › MODIFY}} · key {{key:Q}}

{{show:presspull}}
