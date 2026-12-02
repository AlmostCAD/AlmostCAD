---
program: jdcad
area: DESIGN
kind: command
commands: [move]
keywords: [translate, rotate, copy body, position, drag, pivot, M key, move component, nudge, move face, move hole, move boss, move pocket, faces, direction, component xyz, design xyz, pick direction, move along edge]
related: [cad-anchor, cad-component-new, cad-guide-move-copy]
order: 45
---
# Move/Copy

Move/Copy moves, turns or copies bodies and components. It can also move faces: a hole, pocket, slot or boss to another place on its part. You can drag a handle or type exact numbers.

## How to use it
1. Click **Move/Copy** or press {{key:M}}.
2. Pick **Components**, **Bodies** or **Faces** in **Move Object**, then click what to move.
3. Pick a **Move Type** button: **Free Move**, **Translate**, **Rotate**, **Point to Point** or **Point to Position**.
4. Drag the handle, or type the numbers (see below).
5. Turn on **Create Copy** to leave the original where it is.
6. Click **OK**.

## Options
| Move Type | What you set |
| --- | --- |
| Free Move | Drag the handle, or type **X Distance**, **Y Distance**, **Z Distance** and **X Angle**, **Y Angle**, **Z Angle**. Use **Set Pivot** to move the handle first. |
| Translate | Pick a **Direction**: **Design XYZ** moves along the design's X, Y and Z. **Component XYZ** moves along the component's own X, Y and Z, as it is turned now. Both use **X Distance**, **Y Distance** and **Z Distance**. **Pick Direction** moves along an edge or axis you pick in **Along**, by one **Distance**. |
| Rotate | **Axis** and **Angle**. |
| Point to Point | Pick an **Origin Point** and a **Target Point**. The body moves so the first lands on the second. |
| Point to Position | Pick an **Origin Point**, then set **X Position**, **Y Position** and **Z Position**. |

## Moving faces
With **Move Object** set to **Faces**, the faces you pick move, and the part closes up behind them. If you pick faces before you press {{key:M}}, Move Object starts on **Faces**.
- **A hole, pocket, slot or boss** moves whole: its walls, floor or top come along even if you pick only one of its faces. It keeps its size. Any **Move Type** works, so you can also turn it. The place it came from is filled in. Moving a hole is not the same as [Press Pull](cmd:presspull), which makes it bigger or smaller where it is.
- **A flat face** that is not part of a hole, pocket, slot or boss (the end of a plate, for example) moves straight out or in, the way Press Pull does. Moving it sideways along itself changes nothing. A flat face like this can't be turned yet. AlmostCAD says so.
- Pick faces of one body at a time. **Create Copy** is not offered for faces.
- A hole, pocket or boss that runs off the edge of a face, such as a notch cut into the side of a plate, can't move as one piece yet. Pick one flat face of it to push or pull it instead.

## Tips
- Dragging snaps to 1/16 in and to whole degrees. Hold {{key:Shift}} for a free drag.
- Bodies anchored to the ones you move come along. See [Anchor](cmd:anchor). When you move faces, the part stays put, so nothing anchored to it moves.
- To move sketch curves, use [Move/Copy](cmd:sk.move) inside the sketch.
- A grounded component will not move. AlmostCAD says "<name> is grounded: unground it to move it". Right-click it in the browser and pick **Unground**.

## Where it is
{{ui:DESIGN › SOLID › MODIFY}} · key {{key:M}}

{{show:move}}
