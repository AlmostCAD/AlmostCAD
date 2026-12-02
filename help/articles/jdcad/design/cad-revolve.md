---
program: jdcad
area: DESIGN
kind: command
commands: [revolve]
keywords: [lathe, spin, round part, turn, shaft, axis revolve, revolved boss]
related: [cad-extrude, cad-sweep, cad-sk-line]
order: 21
---
# Revolve

Revolve spins a closed sketch shape around an axis to make a round part, like a shaft, a cone or a ring.

## How to use it
1. Draw the shape on one side of a line. That line, or a body edge, will be the axis.
2. Click **Revolve**.
3. Click the shape in the **Profile** box.
4. Click the axis in the **Axis** box. It can be a sketch line, a body edge or an origin axis.
5. Pick the **Type**, set the angle if it needs one, pick the **Operation**, then click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Profile | The shape to spin. |
| Axis | The line it spins around. |
| Type | **Full** goes all the way around (this is the start). **Angle** goes part way. **Symmetric** turns the Angle both ways from the sketch. **Two Sides** turns two angles, one each way. |
| Angle | How far to turn, for every Type but Full. Starts at 90 deg. |
| Angle 2 | The second angle, for Two Sides. |
| Flip Direction | Turns the other way. Shows for Type Angle. |
| Operation | **Join**, **Cut**, **Intersect**, **New Body** or **New Component**. |

## Tips
- Keep the shape from crossing the axis, or the part will run into itself.
- For a hole with a cone bottom, draw the cone shape and Revolve with **Cut**.
- Values accept fractions and expressions. Each value becomes a parameter.

## Where it is
{{ui:DESIGN › SOLID › CREATE}}

{{show:revolve}}
