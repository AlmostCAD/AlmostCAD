---
program: jdcad
area: DESIGN
kind: command
commands: [mesh.repair]
keywords: [fix mesh, broken stl, stitch, holes, flipped normals, self intersection, non manifold, small pieces]
related: [cad-guide-mesh-tools, cad-mesh-convert, cad-insert-mesh]
order: 200
---
# Repair

Repair finds what is wrong with a mesh body and fixes it in one step: loose vertices stitched, triangles of no area and doubled triangles taken out, triangles that pass through others taken out, small loose pieces taken out, holes filled and flipped triangles turned so they all face out. The dialog says what it found.

## How to use it
1. Click **Repair**, or right-click a mesh body and pick **Repair...**.
2. Pick the mesh bodies in **Mesh Bodies**. The line under them says how many triangles they have and whether they are closed.
3. Read what Repair found in the message at the bottom of the dialog, then click **OK**.

## Options
- **Stitch**: vertices closer than **Stitch Tolerance** are made one, so loose triangles join. On at first.
- **Stitch Tolerance** (shown with Stitch): how close two vertices are to be made one. 0 (the first value) means a millionth of the mesh's size.
- **Remove Crossing Triangles**: triangles that pass through other triangles are taken out and their holes filled. On at first.
- **Remove Small Pieces**: loose bits smaller than **Small Piece Size** are taken out. On at first.
- **Small Piece Size**: percent of the biggest piece's area. The first value is 1.
- **Fill Holes**: holes are filled flat across. On at first.
- **Largest Hole**: the most edges round a hole it fills. 0 (the first value) fills every hole.
- **Fix Normals**: triangles turned to agree with their neighbors, and each closed piece turned to face out. On at first.
- **Preview**: shows the result while the dialog is open. Off at first for a mesh of more than 200,000 triangles.

## When it refuses
- Only mesh bodies go in: a solid says "Only mesh bodies take the MESH tools".
- If a hole is left (bigger than Largest Hole, or edges on more than two triangles), the step warns "is still open after Repair": raise Largest Hole or use Make Closed Mesh.
- If everything would be taken out, Repair refuses: turn off Remove Small Pieces or Remove Crossing Triangles.

## Tips
- Repair before Convert Mesh, Shell or printing: they need a closed mesh.
- A mesh of a few hundred thousand triangles takes a while; the dialog shows how far along it is.

## Where it is
{{ui:DESIGN › MESH › PREPARE}}

{{show:mesh.repair}}
