---
program: jdcad
area: DESIGN
kind: command
commands: [export.stl]
keywords: [3d print, mesh, stl file, printer file, save as stl, refinement, binary stl, ascii stl]
related: [cad-export-3mf, cad-export-obj, cad-export-step]
order: 103
---
# Export STL

Export STL saves bodies as a mesh .stl file for 3D printing.

## How to use it
1. Click **Export STL...** (open the menu under **EXPORT**). The **EXPORT STL** dialog opens.
2. Pick the bodies in **Bodies**, or pick none to send every body you can see.
3. Set the options. The line at the bottom says how many bodies and triangles the file will hold, and their size in inches.
4. Click **Save...**, pick a name and folder. AlmostCAD says "STL saved:" and the path.

## Options
- **Format**: **Binary** (smaller) or **ASCII** (text).
- **Units**: the unit the file's numbers are in. **Millimeter** at first, the unit [Insert Mesh](cmd:insert.mesh), 3D printers and slicers read an STL in, so a part comes back the size it went out; the dialog keeps what you used last.
- **Refinement**: how finely round faces are cut into triangles. **Coarse**, **Medium** or **Fine**, or **Custom** to set them yourself:
  - **Surface Deviation**: the most a triangle may stand off the true surface.
  - **Normal Deviation**: the most two triangles side by side may turn.
- Mesh bodies are written as they are.

## Tips
- An STL is a mesh of small triangles, so it has no true curves. Use [Export STEP](cmd:export.step) when you want exact shapes.
- A closed solid always makes a closed STL.
- [Export 3MF](cmd:export.3mf) also keeps the unit and each body's name.

## Where it is
{{ui:DESIGN › SOLID › EXPORT}} (open the menu under the group name) · {{ui:DESIGN › MESH › EXPORT}} · {{ui:DESIGN › UTILITIES › EXPORT}} · File menu › Export

{{show:export.stl}}
