---
program: jdcad
area: DESIGN
kind: command
commands: [mesh.eraseFill]
keywords: [delete faces, remove triangles, patch, clean up scan]
related: [cad-guide-mesh-tools, cad-mesh-convert, cad-insert-mesh]
order: 211
---
# Erase and Fill

Erase and Fill takes faces off a mesh body and fills the hole they leave flat across: a scanner's stray bump, a logo, a hole you want closed.

## How to use it
1. Click **Erase and Fill**.
2. Click on the mesh where the faces are, once for each place. The first click picks the body.
3. Pick how much each click takes in **Select**, and click **OK**.

## Options
- **Select**: **Face Group** (the face group under each click, or without face groups the area round it out to Edge Angle; the first choice), **Brush** (the triangles within **Radius** of each click) or **Triangle** (the one under each click).
- **Radius** (Brush): the first value is 1/4 in.
- **Edge Angle** (Face Group): the first value is 20 deg.
- **Fill**: the hole is filled. On at first; off leaves it open.
- **Preview**: shows the result while the dialog is open. Off at first for a mesh of more than 200,000 triangles.

## When it refuses
- Picks on a second body: "Pick faces on one mesh body at a time".
- A pick that would take the whole mesh is refused.

## Tips
- Run Generate Face Groups first so a click takes exactly one face.

## Where it is
{{ui:DESIGN › MESH › MODIFY}}

{{show:mesh.eraseFill}}
