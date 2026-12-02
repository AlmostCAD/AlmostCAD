---
program: jdcad
area: DESIGN
kind: command
commands: [mesh.groups]
keywords: [face groups, segment, regions, faces of a mesh]
related: [cad-guide-mesh-tools, cad-mesh-convert, cad-insert-mesh]
order: 201
---
# Generate Face Groups

Generate Face Groups splits a mesh body into face groups: each flat area is one group and each smoothly curving area (a cylinder's side, a fillet) is one group. A group then lights and picks as one face, Erase and Fill takes a whole group, and Convert Mesh's Prismatic method fits a true face to each group.

## How to use it
1. Click **Generate Face Groups**.
2. Pick the mesh bodies.
3. Set the options and click **OK**. The message says how many groups each body got.

## Options
- **Edge Angle**: where neighboring triangles turn more than this, a new group starts. The first value is 20 deg.
- **Smallest Group**: a curving group with fewer triangles joins its biggest neighbor. Flat groups always stay. The first value is 3.
- **Preview**: shows the result while the dialog is open. Off at first for a mesh of more than 200,000 triangles.

## When it refuses
- Only mesh bodies go in.

## Tips
- A lower Edge Angle splits gentle curves into more groups; a higher one joins them.
- Repair, Remesh and Smooth keep the groups they are given.

## Where it is
{{ui:DESIGN › MESH › PREPARE}}

{{show:mesh.groups}}
