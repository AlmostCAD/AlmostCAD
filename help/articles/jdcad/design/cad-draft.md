---
program: jdcad
area: DESIGN
kind: command
commands: [draft]
keywords: [draft, draft angle, taper faces, mold draft, die draft, tilt faces, pull direction]
related: [cad-presspull, cad-offsetface, cad-guide-edges-threads]
order: 46
---
# Draft

Draft tilts faces by an angle from a fixed plane, so a part pulls out of a mold or a die.

## How to use it
1. Click **Draft** (open the menu under **MODIFY**).
2. Click the **Fixed Plane**: a plane or a flat face. The pull direction is square to it.
3. Click the **Faces** to tilt.
4. Set the **Angle** and the **Draft Side**.
5. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Fixed Plane | Where the faces keep their place: they tilt about the line where they meet it. |
| Faces | The faces to tilt. |
| Flip Direction | Turns the pull direction the other way: the faces tilt the other way. |
| Draft Side | **One Side**: the faces tilt one way. **Two Sides**: the part is split at the fixed plane and each side tilts away from it by its own angle. **Symmetric**: two sides at the same angle. |
| Angle | The tilt. Starts at 3 deg; more than 0 and less than 89. With Two Sides it reads **Angle 1**. |
| Angle 2 | The tilt of the second side, for Two Sides. |

## When it can't be made
"Draft failed: a face cannot take the draft here (does it cross the fixed plane, or run along the pull direction?)": a face that lies square to the pull direction (a top, when the pull is up) cannot be drafted. Pick side faces.

## Where it is
{{ui:DESIGN › SOLID › MODIFY}}

{{show:draft}}
