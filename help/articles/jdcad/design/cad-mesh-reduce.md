---
program: jdcad
area: DESIGN
kind: command
commands: [mesh.reduce]
keywords: [decimate, simplify, fewer triangles, polygon count, lighter mesh]
related: [cad-guide-mesh-tools, cad-mesh-convert, cad-insert-mesh]
order: 203
---
# Reduce

Reduce takes triangles out where the shape allows, joining edges by the least change they make to the surface. A big scan becomes light to work with and quick to print.

## How to use it
1. Click **Reduce**, or right-click a mesh body and pick **Reduce...**.
2. Pick the mesh bodies.
3. Pick the **Type** and its value, and click **OK**. The message says how many triangles are left.

## Options
- **Type**: **Proportion** (keep a percent of the triangles; the first choice), **Triangle Count** (down to a number) or **Max Deviation** (as many go as can while the surface moves at most this far).
- **Proportion**: the percent kept. The first value is 50.
- **Triangle Count**: the first value is 1000.
- **Max Deviation**: the first value is 0.01 in.
- **Keep Open Edges**: the edges of holes stay where they are. On at first.
- **Keep Face Group Edges**: off at first.
- **Preview**: shows the result while the dialog is open. Off at first for a mesh of more than 200,000 triangles.

## When it refuses
- Proportion: a percent between 0 and 100. Triangle Count: 4 or more. Max Deviation: more than 0.

## Tips
- Max Deviation keeps detail where the surface turns and takes flat areas down to a few triangles.

## Where it is
{{ui:DESIGN › MESH › PREPARE}}

{{show:mesh.reduce}}
