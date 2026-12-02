---
program: jdcad
area: DESIGN
kind: command
commands: [plane.path]
keywords: [plane normal to curve, section plane on path, plane at point on line]
related: [cad-plane-offset, cad-pipe, cad-pattern-path]
order: 72
---
# Plane Along Path

Plane Along Path makes a plane square to a path at a point along it.

## How to use it
1. Click **Plane Along Path**.
2. Click the **Path**: sketch curves or body edges that meet end to end.
3. Pick the **Distance Type** and type the **Distance**. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Path | The curves the plane sits on. |
| Distance Type | **Proportional** (starts here): 0 at the start of the path, 1 at its end (starts at 0.5). **Physical**: a length from the start (starts at 6 in). |
| Distance | Where along the path the plane is. |

## Tips
- Sketch a section on it and sweep it, or use it as the plane for [Point at Edge and Plane](cmd:point.edgePlane).

## Where it is
{{ui:DESIGN › SOLID › CONSTRUCT}} (open the menu under the group name)

{{show:plane.path}}
