---
program: jdcad
area: DESIGN
kind: command
commands: [plane.tangent]
keywords: [plane touching cylinder, plane on pipe, tangent to round face]
related: [cad-plane-offset, cad-plane-angle, cad-emboss]
order: 71
---
# Tangent Plane

Tangent Plane makes a plane that touches a round (cylindrical or conical) face along its length, at an angle round it.

## How to use it
1. Click **Tangent Plane**.
2. Click the round **Face**.
3. Type the **Angle**. It starts at 0 deg.
4. Click a **Reference Plane** if you want the angle measured from it, and click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Face | A cylindrical or conical face. |
| Angle | How far round the face the plane touches. |
| Reference Plane | Optional. At 0 deg the plane faces the way this plane faces. With none, 0 deg faces along a model axis square to the face's axis. |

## Tips
- Use it to sketch a label or a flat on the side of a pipe.

## Where it is
{{ui:DESIGN › SOLID › CONSTRUCT}} (open the menu under the group name)

{{show:plane.tangent}}
