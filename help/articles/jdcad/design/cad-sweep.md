---
program: jdcad
area: DESIGN
kind: command
commands: [sweep]
keywords: [pipe, rail, tube along path, follow path, run along path, trim, rail sweep]
related: [cad-extrude, cad-loft, cad-sk-spline]
order: 26
---
# Sweep

Sweep drags a closed shape along a path to make a solid, like a pipe or a rail.

## How to use it
1. Make two sketches: one with the closed shape (the profile), one with the path. Or use body edges as the path.
2. Click **Sweep** (open the menu under **CREATE**).
3. Click the shape in the **Profile** box.
4. Click the path in the **Path** box. It can be sketch curves or body edges.
5. Pick the **Orientation** and the **Operation**, then click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Profile | The shape to drag. |
| Path | The curves or edges it follows. |
| Orientation | **Perpendicular** keeps the shape square to the path. **Parallel** keeps it pointing the same way all along. |
| Operation | **Join**, **Cut**, **Intersect**, **New Body** or **New Component**. |

## Tips
- Draw the profile on a plane square to the start of the path, so the sweep starts clean.
- A [Fit Point Spline](cmd:sk.spline) makes a smooth path.
- For a spring or a threaded rod, use [Coil](cmd:coil).

## Where it is
{{ui:DESIGN › SOLID › CREATE}} (open the menu under the group name)

{{show:sweep}}
