---
program: jdcad
area: DESIGN
kind: guide
commands: [form.create, form.finish, form.edit, form.box, form.crease, form.mirrorInternal, form.accuracy]
keywords: [freeform, form, smooth body, organic shape, sculpt, cage, control frame, subdivision, crease, symmetry]
related: [cad-form-create, cad-form-finish, cad-form-edit, cad-form-box, cad-form-crease, cad-form-thicken, cad-form-accuracy]
order: 6
---
# Freeform modeling

A form is a smooth body shaped by a cage of faces round it. You push and pull the cage's vertices, edges and faces; the smooth surface follows. Use it for shapes a sketch and an extrude cannot make well: handles, hoods, fairings, guards, sculpted covers.

## Open a form
1. Click [Create Form](cmd:form.create) (SOLID › CREATE). The ribbon shows only the FORM tab.
2. Start from a shape: [Box](cmd:form.box), [Plane](cmd:form.plane), [Cylinder](cmd:form.cylinder), [Sphere](cmd:form.sphere), [Torus](cmd:form.torus), [Quadball](cmd:form.quadball), or faces you click with [Face](cmd:form.face). [Extrude](cmd:form.extrude), [Revolve](cmd:form.revolve), [Sweep](cmd:form.sweep) and [Loft](cmd:form.loft) make faces from sketch curves.
3. Sizes are the smooth surface's. A few faces give a soft shape; more faces give more control.

## Shape it
- Pick vertices, edges or faces with a click (Shift or Ctrl adds). Double-click an edge for its loop. Drag a box from empty canvas to pick vertices.
- [Edit Form](cmd:form.edit) puts a handle on what is picked: drag an arrow, a square, a turn dot or the ball, or type distances, angles and a scale. **Soft Modification** brings the vertices round it along. Hold **Alt** as you start a drag to pull new faces out of the picked faces or open edges.
- Add detail where you need it: [Insert Edge](cmd:form.insertEdge) (a loop beside an edge), [Insert Point](cmd:form.insertPoint), [Subdivide](cmd:form.subdivide).
- Sharpen: [Crease](cmd:form.crease) makes edges sharp, [Uncrease](cmd:form.uncrease) smooth again, [Bevel Edge](cmd:form.bevel) firms an edge with a strip of faces.
- Join and close: [Bridge](cmd:form.bridge), [Fill Hole](cmd:form.fillHole), [Weld Vertices](cmd:form.weld), [Unweld Edges](cmd:form.unweld).
- Fit to other things: [Pull](cmd:form.pull) onto a body, [Flatten](cmd:form.flatten), [Match](cmd:form.match) an open edge to a curve, [Interpolate](cmd:form.interpolate) to put the surface through the points.
- [Freeze](cmd:form.freeze) vertices that must not move; [Thicken](cmd:form.thicken) an open form.
- Ctrl+Z and Ctrl+Y undo and redo each tool inside the form.

## Symmetry
A box can be made mirrored, and round shapes circular, right in their dialogs. Later, [Mirror - Internal](cmd:form.mirrorInternal) and [Circular - Internal](cmd:form.circularInternal) set symmetry on a form that already is symmetric; [Mirror - Duplicate](cmd:form.mirrorDuplicate) and [Circular - Duplicate](cmd:form.circularDuplicate) copy it and join the copies. A change on one side is then made on the others. [Clear Symmetry](cmd:form.clearSym) takes it off.

## Seeing it
[Display Mode](cmd:form.display): Box Display (Alt+1), Control Frame Display (Alt+2), Smooth Display (Alt+3). Frozen vertices show orange, creased edges dark and thick.

## Finish
[Finish Form](cmd:form.finish) makes the form a body: one step in the timeline. A note says how long it took and how close the body is to the smooth surface. Where the cage's vertices all have four edges the body is the smooth surface exactly; round a vertex with three, five or more edges it is very close, and [Convert Accuracy](cmd:form.accuracy) makes it closer. A form with open edges becomes a surface body; close it or thicken it first when you want a solid. Double-click the step in the timeline to open the form again.

## Repair
[Repair Body](cmd:form.repair) welds doubled vertices and turns faces one way; [Make Quads](cmd:form.makeQuads) joins three-sided faces in pairs; [Make Uniform](cmd:form.makeUniform) evens out the vertices.
