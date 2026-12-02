---
program: jdcad
area: DESIGN
kind: command
commands: [mesh.separate]
keywords: [split pieces, shells, loose parts]
related: [cad-guide-mesh-tools, cad-mesh-convert, cad-insert-mesh]
order: 216
---
# Separate

Separate makes each loose piece of a mesh body a mesh body of its own, biggest first. The first piece keeps the body's name.

## How to use it
1. Click **Separate**.
2. Pick the mesh bodies.
3. Click **OK**.

## Options
- **Preview**: shows the result while the dialog is open. Off at first for a mesh of more than 200,000 triangles.

## When it refuses
- A body that is one piece already: "Each mesh body picked is one piece already".

## Where it is
{{ui:DESIGN › MESH › MODIFY}}

{{show:mesh.separate}}
