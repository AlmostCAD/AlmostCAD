---
program: jdcad
area: DESIGN
kind: guide
commands: [mesh.repair, mesh.groups, mesh.remesh, mesh.reduce, mesh.planeCut, mesh.eraseFill, mesh.smooth, mesh.shell, mesh.close, mesh.reverse, mesh.separate, mesh.combine, mesh.convert]
keywords: [mesh tools, stl, scan, broken mesh, mesh workflow, mesh to solid, 3d print prep]
related: [cad-mesh-repair, cad-mesh-groups, cad-mesh-remesh, cad-mesh-reduce, cad-mesh-planecut, cad-mesh-erasefill, cad-mesh-smooth, cad-mesh-shell, cad-mesh-close, cad-mesh-convert, cad-insert-mesh, cad-guide-printing]
order: 21
---
# Mesh tools

A mesh body is made of triangles: what an STL, OBJ or 3MF file holds, or what a scanner gives. The MESH tab has the tools to clean one up, change it and make it a solid. Each tool is a step on the timeline: edit it, suppress it or undo it like any other.

## A file from somewhere else
1. Bring it in with [Insert Mesh](cmd:insert.mesh), File › Open..., or drop it on the window.
2. [Repair](cmd:mesh.repair) it: the dialog says what it found (loose vertices, holes, flipped or crossing triangles, small pieces) and fixes it. The line under Mesh Bodies says whether the mesh is closed.
3. If a big hole is left, [Make Closed Mesh](cmd:mesh.close) fills every hole.

## Lighter or smoother
- [Reduce](cmd:mesh.reduce) takes triangles out where the shape allows: a scan of a million triangles works and prints much faster at a tenth of that.
- [Remesh](cmd:mesh.remesh) makes the triangles even, keeping sharp edges.
- [Smooth](cmd:mesh.smooth) evens out a rough surface without shrinking it.

## Changing it
- [Plane Cut](cmd:mesh.planeCut) trims it or splits it in two with the cut filled, and dowel pin pockets in both halves.
- [Erase and Fill](cmd:mesh.eraseFill) takes faces off and fills the hole flat.
- [Shell](cmd:mesh.shell) makes it hollow with drain holes.
- [Separate](cmd:mesh.separate) and [Combine](cmd:mesh.combine) split it into its loose pieces or join meshes; [Reverse Normal](cmd:mesh.reverse) turns an inside-out file the right way.

## Faces and solids
- [Generate Face Groups](cmd:mesh.groups) splits the mesh into its flat and round areas: each lights and picks as one face.
- [Convert Mesh](cmd:mesh.convert) makes a closed mesh a solid. **Prismatic** fits true flat and round faces to the face groups, so a scanned bracket comes back with round holes you can measure and dimension; **Faceted** keeps a face per triangle where it curves.
- Measure and Section Analysis work on meshes as they are.

## Big meshes
Above 200,000 triangles a tool's dialog starts with **Preview** off, so the dialog stays quick; turn it on to see the result first. A long step shows how far along it is in the dialog.
