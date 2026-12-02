---
program: jdcad
area: DESIGN
kind: guide
commands: [pattern.rect, pattern.circ, pattern.path, mirror, pipe, sphere, torus, rib, web, emboss, thicken]
keywords: [patterns, copies, suppress copies, pipe, tube, round bar, rib, gusset, emboss, construction points]
related: [cad-pattern-rect, cad-pattern-circ, cad-pattern-path, cad-mirror, cad-pipe, cad-rib, cad-web, cad-emboss, cad-thicken, cad-point-vertex, cad-guide-solids]
order: 7
---
# Patterns, pipes and construction

This guide covers the ways to copy what you modeled, the shapes for bar and tube, ribs and lettering, and the construction you build them on.

## Copying: what you can pattern
[Rectangular Pattern](cmd:pattern.rect), [Circular Pattern](cmd:pattern.circ), [Pattern on Path](cmd:pattern.path) and [Mirror](cmd:mirror) all start with an **Object Type**:

- **Bodies**: whole bodies, copied as they are.
- **Features**: steps on the timeline (an extrude, a hole, a pipe...) made again at each copy. Click the steps on the timeline, or a face one of them made. **Compute** decides how: **Identical** copies the shape the step made; **Adjust** makes the step again where its copy lands, so a cut that runs to a face stops at the face under that copy.
- **Faces**: every face of a boss, pocket or hole. Each copy is joined where the faces closed off metal, and cut where they closed off a hole.
- **Components**: each copy is a component of its own with copies of the bodies in it.

## Leaving copies out
In a pattern, tick **Suppress Copies**. A dot shows on every copy; click one to leave it out (it turns red), click again to put it back. The copies left out are listed under the box and kept when you edit the pattern.

## Copies that land off the part
A copy of a feature that would hang off the part (a rib past the end of a bracket) or cut nothing (a hole past the edge of a plate) is not made. The step gets a yellow bar under it and its tip says how many copies were left out, which ones and why: "2 of the 3 copies of Rib1 could not be made (copies 3, 4): they fall off the part (nothing there to join to)". Shorten the spacing or lower the quantity, or leave those copies out with **Suppress Copies**.

## Pattern on Path
Pick a path (sketch curves or body edges), a **Quantity** and a **Distance**. **Extent** spreads the copies over the distance; **Spacing** sets the gap between them. **Start Point** (0 to 1) is how far along the path the objects sit. **Path Direction** turns each copy as the path turns.

## Bar and tube: Pipe
[Pipe](cmd:pipe) runs a round, square or triangular section along a path. Tick **Hollow** and set the **Section Thickness** for tube or conduit. **Distance** (0 to 1) runs it along part of the path.

## Round shapes
[Sphere](cmd:sphere) and [Torus](cmd:torus) sit on a plane, centered at its origin or at a point you click.

## Ribs, webs, lettering and skins
- [Rib](cmd:rib): one open curve becomes a wall that fills out to the faces it meets (a gusset).
- [Web](cmd:web): several open curves, crossing or not, become thin walls down to the faces under them.
- [Emboss](cmd:emboss): closed profiles raised from or sunk into a flat or round face, projected onto it or wrapped round it.
- [Thicken](cmd:thicken): faces grown into a solid of a thickness.

## Construction
Under {{ui:DESIGN › SOLID › CONSTRUCT}}:
- Planes: [Tangent Plane](cmd:plane.tangent) (touching a round face), [Plane Along Path](cmd:plane.path) and [Plane Through Two Edges](cmd:plane.2edges), with the planes from before.
- Axes: [Axis Perpendicular at Point](cmd:axis.perpPoint), square to a face through a point.
- Points: [Point at Vertex](cmd:point.vertex), [Point Through Two Edges](cmd:point.2edges), [Point at Center of Circle/Sphere/Torus](cmd:point.center) and [Point at Edge and Plane](cmd:point.edgePlane).

Construction points show as orange dots and sit in the browser's **Construction** folder. Sketches can project them, and Sphere, Torus, Axis Perpendicular at Point, Plane Through Three Points and Move/Copy's Point to Point take them. Every plane, axis and point follows what it was made from when the part changes.

## AI control
Every one of these is a step the AI can add and edit with the same inputs as the dialogs: what to copy by name, the copies left out by number (the original is 1), construction points by their names (Point1).
