---
program: jdcad
area: DESIGN
kind: command
commands: [insert.mesh]
keywords: [stl, obj, 3mf, mesh, scan, scanner, 3d print file, triangles, import mesh, mesh body]
related: [cad-mesh-convert, cad-export-3mf, cad-insert-cad, cad-guide-other-cad]
order: 104
---
# Insert Mesh

Insert Mesh brings a mesh into the design as a mesh body: an STL (binary or text), an OBJ or a 3MF file. Meshes come from scanners, 3D print sites and modelling programs.

## How to use it
1. Click **Insert Mesh...**.
2. Pick the file. The **INSERT MESH** dialog opens.
3. The line under **Choose File...** says how many meshes and triangles there are, whether each is closed or open, and the size in the unit picked.
4. Set the options, look at the preview, and click **OK**.

## Options
- **Units**: STL and OBJ files carry no unit. Pick what the file's numbers are in: **Millimeter** (the first time), **Centimeter**, **Meter**, **Inch** or **Foot**. The unit you pick is kept for the next mesh. A 3MF file names its own unit: **From File** comes first.
- **Up Axis**: **Z Up**, or **Y Up** for a file whose Y axis points up (many modelling programs write OBJ files that way).
- **POSITION**: **X**, **Y** and **Z** move the mesh. They take numbers, expressions and parameters.
- **Center on Origin**: the middle of the mesh's footprint goes on the origin and its bottom on the ground, then X, Y and Z move it from there.

## What you get
- Each mesh is a mesh body in the browser's **Meshes** folder. A 3MF file's objects and an OBJ file's groups each make a body with its own name.
- You can hide it, pick it, move it with [Move/Copy](cmd:move), measure it, cut it with [Section Analysis](cmd:section) and project it into a sketch.
- An open mesh (holes or loose edges) turns the step yellow and says so.
- The mesh is kept inside your .ac3d file.
- Drawing views do not draw mesh bodies. A view of meshes only says so in red where it sits; a view with solids too draws the solids and notes how many mesh bodies it leaves out.
- [Convert Mesh](cmd:mesh.convert) makes a closed mesh a solid.

## Where it is
{{ui:DESIGN › MESH › INSERT}} · {{ui:DESIGN › SOLID › INSERT}} (open the menu under the group name) · {{ui:DESIGN › UTILITIES › IMPORT}} · File menu › Insert

{{show:insert.mesh}}
