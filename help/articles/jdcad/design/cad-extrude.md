---
program: jdcad
area: DESIGN
kind: command
commands: [extrude]
keywords: [pad, boss, push pull, cut extrude, extrude cut, pocket, thicken, E key, depth]
related: [cad-sketch-create, cad-revolve, cad-fillet, cad-presspull, cad-guide-solids]
order: 20
---
# Extrude

Extrude pulls a closed sketch shape or a flat face out into a solid. It can add material, cut a pocket or make a new body.

## How to use it
1. Click **Extrude** or press {{key:E}}. You can pick the shape first, or after you open the dialog.
2. Click the shape to extrude in the **Profiles** box. Click inside a closed shape in the sketch. You can click several.
3. Set the **Distance**. Drag the arrow in the canvas, or type the number in the box beside it. The preview updates as you go.
4. Pick the **Operation**.
5. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Profiles | The closed shapes to extrude. |
| Start | **Profile Plane** starts at the sketch. **Offset** starts a set distance away from it, and shows an **Offset** box. |
| Extent Type | **Distance** goes a set distance. **To Object** stops at a face, plane or point you pick in the **Object** box. **All** goes through everything. |
| Distance | How far. Starts at 1 in. Type a number or an expression. |
| Taper Angle | Leans the sides in or out. |
| Direction | **One Side**, **Two Sides**, or **Symmetric**. Symmetric goes both ways from the sketch. Turn on **Whole Length** to make the Distance the total length instead of each side. Two Sides adds a SIDE TWO group with its own Extent Type, Distance and Taper Angle. |
| Operation | **Join**, **Cut**, **Intersect**, **New Body** or **New Component**. |

## The arrow
- When the extent is **Distance**, an arrow stands on the middle of the face or shape you picked, pointing the way the extrude goes. With several picked, it sits on the first one.
- Drag the arrow to set the Distance. It lands on 1/16 in steps; hold {{key:Shift}} to drag free.
- Point at the arrow or drag it and a box shows beside it with the Distance; it stays until the command ends. Type a number in it and press {{key:Enter}} to set it, or {{key:Esc}} to put the old number back. The box and the **Distance** row in the dialog always show the same number.
- With **Two Sides**, a second arrow points the other way from the same spot and sets the Distance of SIDE TWO, while SIDE TWO's **Extent Type** is **Distance**.
- Drag the arrow back through the face to a negative Distance, and an Operation of **Join** turns to **Cut**, just as typing a negative number does (not when you picked the Operation yourself).

## Tips
- With no bodies yet, the Operation starts as New Body. Once a body exists it starts as Join.
- A negative Distance cuts instead of joining, if you did not pick the Operation yourself.
- The sketch you used is hidden afterward. You can turn that off in Preferences with **Auto hide sketch on feature creation**.
- Type fractions, like 1 1/2, or a name from [Change Parameters](cmd:parameters). Each value you set becomes a parameter you can change later.
- Press {{key:Esc}} or click **Cancel** to back out with no change.

## Where it is
{{ui:DESIGN › SOLID › CREATE}} · key {{key:E}}

{{show:extrude}}
