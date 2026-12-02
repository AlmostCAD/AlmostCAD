---
program: jdcad
area: DESIGN
kind: command
commands: [surf.flat]
keywords: [unroll, develop, stretchout, flat pattern, transition pattern, layout, cross, strip, dxf]
related: [cad-guide-surfaces, cad-surf-revolve, cad-sm-convert]
order: 417
---

# Flat Development

Flat Development rolls a surface made of flat, cylindrical and conical faces out flat, exactly, as a new flat surface body beside the model. Use it for duct pieces, transitions and trays: a cylinder rolls out to its circumference, a cone piece to its arc, an open tray to the cross you cut.

## How to use it
1. Click **Flat Development** under **CREATE** in the SURFACE tab (or right-click a surface body and pick **Flat Development…**).
2. Click the surface, or a body.
3. Optional: click a **Plane** to lay it on, and type an **X Offset** and **Y Offset**.
4. Pick the **Layout**: **Cross** or **Strip**.
5. Click **OK**. To cut it, right-click the flat piece and pick **Export DXF…**: the outline goes on layer CUT and the lines where faces met on layer BEND (dashed).

## Options
- **Surface**: a surface or a body of flat, cylindrical and conical faces joined edge to edge.
- **Plane**: optional: where it is laid. Left empty, it lies on the XY plane, 2 in to the right of the model.
- **X Offset / Y Offset**: moves it along the plane.
- **Layout**: how the faces hang together flat.
  - **Cross** (the default): every face folds up from the largest face (a flat one first). An open tray's sides hang off its bottom and its corners are cut: a 4 x 3 x 2 tray lays out 8 x 7.
  - **Strip**: the faces roll round the corners in one band, with one seam: the same tray lays out 14 x 5, its bottom off a long side (the side it shares its longest edge with), whichever way the tray was drawn.

## The DXF
- Straight edges are LINE entities; the arcs and circles of a cone or cylinder piece are true ARC and CIRCLE entities (a full circle, such as a round cut, is one CIRCLE), so the cutting table follows them without facets.
- The AI's flat DXF export writes the same file when its body is a Flat Development.

## Tips
- Flat, cylindrical and conical faces roll out without stretching, so their pattern is exact. Spheres, tori and freeform faces (a lofted square to round) cannot be laid flat exactly and are refused, naming their kind.
- A full tube opens along its seam.
- A Flat Development made before Layout was added keeps the layout it had.
- For a part with a thickness and bends, [Thicken](cmd:thicken) the surface and use [Convert to Sheet Metal](cmd:sm.convert): its flat pattern then counts the bend allowance.

## Where it is
{{ui:DESIGN › SURFACE › CREATE}} (open the menu under the group name)

{{show:surf.flat}}
