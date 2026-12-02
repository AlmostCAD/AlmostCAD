---
program: jdcad
area: DESIGN
kind: command
commands: [mesh.combine]
keywords: [join meshes, merge meshes]
related: [cad-guide-mesh-tools, cad-mesh-convert, cad-insert-mesh]
order: 217
---
# Combine

Combine makes two or more mesh bodies one mesh body. The first one picked keeps its name.

## How to use it
1. Click **Combine**.
2. Pick two or more mesh bodies.
3. Click **OK**.

## Options
- **Preview**: shows the result while the dialog is open. Off at first for a mesh of more than 200,000 triangles.

## When it refuses
- One body: "Select two or more mesh bodies to combine".

## Tips
- Combine does not join the triangles where the bodies touch: Repair after if they should be one closed piece.

## Where it is
{{ui:DESIGN › MESH › MODIFY}}

{{show:mesh.combine}}
