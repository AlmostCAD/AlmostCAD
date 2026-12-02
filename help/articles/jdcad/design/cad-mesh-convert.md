---
program: jdcad
area: DESIGN
kind: command
commands: [mesh.convert]
keywords: [prismatic, true faces, round holes, mesh to solid, stl to solid, convert stl, faceted, mesh to brep, close holes, repair mesh]
related: [cad-insert-mesh, cad-export-3mf, cad-guide-other-cad]
order: 105
---
# Convert Mesh

Convert Mesh makes a closed mesh body a solid you can cut, fillet, drill and draw. With **Method Faceted**, each flat area of the mesh becomes one flat face and, where the mesh curves, each triangle becomes a face. With **Method Prismatic**, each face group becomes a true face: a plane where it is flat, a cylinder where it is round, so holes and bosses come out round.

## How to use it
1. Click **Convert Mesh**, or right-click a mesh body and pick **Convert Mesh...**.
2. Pick the mesh bodies in **Mesh Bodies**. The line under them says how many triangles they have and whether they are closed.
3. Set the options, look at the preview, and click **OK**.

## Options
- **Method**: **Faceted** (the first choice) or **Prismatic**. Prismatic uses the mesh's face groups (Generate Face Groups), or makes them by **Group Angle** when it has none; a group that is neither flat nor round stays faceted, and so does a round group whose edges are not circles square to its axis or lines along it.
- **Group Angle** (Prismatic): where neighboring triangles turn more than this, a new face starts. The first value is 20 deg.
- **Flat Within** (Faceted): triangles that turn less than this between them make one flat face. The first value is 0.5 deg.
- **Close Small Holes** (Faceted only): an open mesh is closed first. Every hole with at most **Largest Hole** edges is filled. Prismatic needs a closed mesh already.
- **Largest Hole** (shown with Close Small Holes): the most edges around a hole it fills. The first value is 24.
- **Keep Mesh**: the mesh body stays beside the new solid. Off, the solid takes its place.

## When it refuses
- Prismatic on an open mesh, or on one it cannot make a closed solid of: "Prismatic could not make a solid of ... try Method Faceted, or Repair the mesh first".
- Only mesh bodies go in. A solid you pick says "Pick a mesh body (the browser's Meshes folder): a solid is already a solid".
- Faceted, an open mesh with Close Small Holes off: "is open (1 hole): only a closed mesh makes a solid. Turn on Close Small Holes, or fix the file".
- A hole bigger than Largest Hole: "hole is bigger than 24 edges ... Raise Largest Hole, or fix the file".
- An edge shared by more than two triangles: the mesh cannot be one solid. Fix it in the program that made it.
- Faceted: a mesh that would make more than 20,000 faces. Convert a coarser mesh.

## Tips
- With Faceted, a mesh drawn inside out still comes out a solid the right way round.
- A part from a scanner has thousands of small faces. It is fine for checking fit, measuring and making a drawing; model the part over it when you need clean faces.

## Where it is
{{ui:DESIGN › MESH › MODIFY}} · right-click a mesh body

{{show:mesh.convert}}
