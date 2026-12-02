---
program: jdcad
area: DESIGN
kind: command
commands: [mesh.reverse]
keywords: [flip normals, inside out, invert]
related: [cad-guide-mesh-tools, cad-mesh-convert, cad-insert-mesh]
order: 215
---
# Reverse Normal

Reverse Normal turns every triangle of a mesh body round, for a file written inside out.

## How to use it
1. Click **Reverse Normal**.
2. Pick the mesh bodies.
3. Click **OK**.

## Options
- **Preview**: shows the result while the dialog is open. Off at first for a mesh of more than 200,000 triangles.

## When it refuses
- Only mesh bodies go in.

## Tips
- Repair's Fix Normals turns a closed piece to face out by itself.

## Where it is
{{ui:DESIGN › MESH › MODIFY}}

{{show:mesh.reverse}}
