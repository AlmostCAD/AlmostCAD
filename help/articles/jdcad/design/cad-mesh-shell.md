---
program: jdcad
area: DESIGN
kind: command
commands: [mesh.shell]
keywords: [hollow, wall thickness, drain hole, save material]
related: [cad-guide-mesh-tools, cad-mesh-convert, cad-insert-mesh]
order: 213
---
# Shell

Shell makes a mesh body hollow with a wall of a thickness, inside its surface or round it, and drain holes through the wall.

## How to use it
1. Click **Shell**.
2. Pick the mesh body.
3. Set **Thickness**. To add drain holes, click **Drain Holes** and click on the mesh where each goes.
4. Click **OK**.

## Options
- **Thickness**: the first value is 0.08 in.
- **Direction**: **Inside** (the first choice) or **Outside**.
- **Drain Holes**: spots on the mesh (optional).
- **Hole Diameter** (with drain holes): the first value is 1/4 in. Each hole is round at that diameter however large the triangles there are (the mesh is made finer round the spot first).
- **Preview**: shows the result while the dialog is open. Off at first for a mesh of more than 200,000 triangles.

## When it refuses
- An open mesh: "Shell needs a closed mesh": Repair or Make Closed Mesh first.
- Where the part is thinner than twice the wall, the new wall crosses itself: the step warns with the count. Use a thinner wall. Near a sharp edge the new wall is kept the wall's thickness from both faces, so a square part's wall does not cross itself.

## Where it is
{{ui:DESIGN › MESH › MODIFY}}

{{show:mesh.shell}}
