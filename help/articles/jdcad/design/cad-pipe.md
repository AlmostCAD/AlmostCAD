---
program: jdcad
area: DESIGN
kind: command
commands: [pipe]
keywords: [tube, rod, round bar, conduit, square tube, hollow tube, wire, sweep circle, bent bar]
related: [cad-sweep, cad-coil, cad-pattern-path, cad-guide-patterns-pipes-construction]
order: 31
---
# Pipe

Pipe runs a round, square or triangular section along a path, solid or hollow. Use it for rod, round bar, conduit and tube.

## How to use it
1. Click **Pipe** (open the menu under **CREATE**).
2. Click the **Path**: sketch lines and arcs, or body edges, that meet end to end.
3. Pick the **Section** and type the **Section Size**.
4. Tick **Hollow** for a tube and type the **Section Thickness** (the wall).
5. Pick the **Operation** and click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Path | What the pipe follows. The section starts square to the path at its start. |
| Distance | How much of the path the pipe runs: 1 (starts here) is the whole path, 0.5 half of it. |
| Section | **Circular** (starts here), **Square** or **Triangular**. |
| Section Size | The diameter, the square's side or the triangle's side. Starts at 1 in. |
| Hollow | Makes a tube. Off at first. |
| Section Thickness | The wall of a hollow pipe. Starts at 1/8 in. Shown only with Hollow ticked. |
| Operation | **Join**, **Cut**, **Intersect**, **New Body** or **New Component**. Starts at **Join** once the design has a body, else **New Body**. |

## Tips
- Sharp corners in the path are rounded off.
- Section Thickness must be less than half the Section Size, and Distance must be more than 0 and no more than 1, or OK stays off.
- A Distance short of the whole path needs lines and arcs where it stops.

## Where it is
{{ui:DESIGN › SOLID › CREATE}} (open the menu under the group name)

{{show:pipe}}
