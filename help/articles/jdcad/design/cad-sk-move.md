---
program: jdcad
area: DESIGN
kind: command
commands: [sk.move]
keywords: [move sketch, copy sketch, rotate sketch, turn sketch, translate, shift curves, duplicate curves, sketch objects, move handle, set pivot]
related: [cad-move, cad-sk-patternrect]
order: 135
---
# Move/Copy (sketch)

In a sketch, Move/Copy moves, turns or copies the sketch curves and points you pick. It uses the same handle and dialog as [Move/Copy](cmd:move) on bodies.

## How to use it
1. In a sketch, pick the curves or points to move.
2. Press {{key:M}}, or open the menu under **MODIFY** and click **Move/Copy**. The **MOVE/COPY** dialog opens with **Move Object** set to **Sketch Objects**. What you picked is already in the **Sketch Objects** box. Click more curves to add them, or click a picked one to drop it.
3. Choose a **Move Type**:
   - **Free Move**: drag the handle. The red and green arrows move along X and Y, the flat square moves both at once, and the turn dot turns the curves about the handle. The **X Distance**, **Y Distance** and **Angle** boxes follow, and you can type in them too.
   - **Translate**: type the **X Distance** and **Y Distance**, or drag the arrows.
   - **Rotate**: click the **Center Point** to turn about, then type the **Angle** or drag the turn dot.
   - **Point to Point**: click the **Origin Point**, then the **Target Point**. The curves move so the first point lands on the second.
   - **Point to Position**: click the **Origin Point**, then type its new **X Position** and **Y Position**. The boxes start at where the point is now.
4. Tick **Create Copy** to leave the originals where they are and move a copy.
5. Press **OK**.

## The handle
- A drag lands lengths on 1/16" and angles on whole degrees. Hold {{key:Shift}} while you drag to move freely.
- While you drag, a box beside the handle shows the value. Type in it and press {{key:Enter}}.
- In **Free Move**, **Set Pivot** moves the handle without moving the curves. Click a point, or drag the handle, then click the check mark.

## Constraints still hold
The sketch's constraints and dimensions still apply while you move. A corner fixed to the origin stays on it. A horizontal or vertical line can't be turned. A dimension to geometry that isn't moving keeps its value. When something is held like this, the dialog says so. Delete those constraints to move it freely.

## Tips
- {{key:Esc}} or **Cancel** puts everything back.
- Each **OK** is one step that {{key:Ctrl+Z}} undoes.
- Lines that share a corner keep sharing it in a copy.
- To move a solid part, use [Move/Copy](cmd:move) in the SOLID tab.

## Where it is
{{ui:DESIGN › SKETCH › MODIFY}} (open the menu under the group name), or {{key:M}} in a sketch

{{show:sk.move}}
