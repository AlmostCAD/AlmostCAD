---
program: jdcad
area: DESIGN
kind: command
commands: [mesh.close]
keywords: [watertight, close holes, fill holes]
related: [cad-guide-mesh-tools, cad-mesh-convert, cad-insert-mesh]
order: 214
---
# Make Closed Mesh

Make Closed Mesh fills every hole of a mesh body, whatever its size, and turns its triangles to face out. A closed mesh can be converted to a solid, shelled and printed.

## How to use it
1. Click **Make Closed Mesh**.
2. Pick the mesh bodies.
3. Click **OK**. The message says how many holes were filled.

## Options
- **Preview**: shows the result while the dialog is open. Off at first for a mesh of more than 200,000 triangles.

## When it refuses
- A mesh with edges on more than two triangles stays open: the step says so. Repair first.

## Where it is
{{ui:DESIGN › MESH › MODIFY}}

{{show:mesh.close}}
