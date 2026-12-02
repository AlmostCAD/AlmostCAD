---
program: jdcad
area: GENERATIVE DESIGN
kind: command
commands: [gen.export]
keywords: [export, solid body, mesh body, stl, dxf, sketch, plasma]
related: [cad-guide-generative-design]
order: 180
---
# Export Outcome

Export Outcome brings an outcome into the design or saves it as a file.

## How to use it
1. Click **Export Outcome** (or right-click an outcome in the browser).
2. Pick the **Outcome** and **Export As**:
   - **Solid Body**: a body of the design made from the outcome's smooth shape, its flat faces merged. A timeline step holds it.
   - **Mesh Body**: the outcome's triangles as a mesh body of the design (the browser's Meshes folder); right-click it and choose Convert Mesh… to make it a solid.
   - **STL File**: the shape as an STL (inches).
   - **Sketch Profile** (2-axis cutting outcomes): the cut profile as a sketch on the origin plane square to the cut (lines, arcs, holes as circles), extruded to the plate's thickness where the plate is.
   - **DXF File** (2-axis cutting outcomes): the profile for the cutting table, with true arcs and circles, in inches, on layer CUT.
3. Click **OK**.

## Good to know
- Choices an outcome cannot take are greyed in the list.

## Where it is
{{ui:GENERATIVE DESIGN › EXPLORE › OUTCOME}}

{{show:gen.export}}
