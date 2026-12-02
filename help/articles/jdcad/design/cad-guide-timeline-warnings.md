---
program: jdcad
area: DESIGN
kind: troubleshoot
commands: [computeAll]
keywords: [warning, error, yellow step, red step, missing, lost edge, lost face, gone, broken reference, review warning, reselect, repick, fix timeline, ctrl b, regenerate, picks follow, edit earlier step]
related: [cad-guide-timeline, cad-computeall, cad-sketch-redefine, cad-fillet, cad-guide-parameters]
order: 7
---
# When a step turns yellow or red

Each step in the timeline remembers the faces and edges you picked by what made them, like "Extrude1, side of line 3" or "Hole1, wall of the hole at point 7". When you change an earlier step, the later steps find their faces and edges again by those names. A fillet stays on its edge when the plate gets taller or longer, or when its hole moves.

A step is marked in the timeline when something it used is gone, or something else is off:
- **Yellow** is a warning. The step was made, but something is off: a pick that is gone was left out, or a flange was shortened to clear metal already there ("Flange shortened by ... in to clear existing material"), for example.
- **Red** is an error. The step could not be made.

## Read the message
- Point at the marked step in the timeline. Its name and message show.
- Or right-click it and pick **Review Warning**. The message shows in the lower right of the window, and the step is picked in the timeline.

The message says what is gone in plain words, and why when AlmostCAD can tell:

> Note: "Fillet1: 1 of 3 edges is gone: the edge of Extrude1 between the end and the side of circle 15 (circle 15 was deleted from Sketch1). 2 edges were filleted."

## What a step does when a pick is gone
- **Fillet**, **Chamfer**, **Flange**, **Hem** and **Rip** leave out the edge that is gone, do the rest, and turn yellow. When every edge is gone, the step turns red and says so, like "Nothing was filleted."
- A step that works from one face or edge turns red: **Shell** (the face it opens), a sketch on a face, an extrude **To** a face, **Press Pull**, **Corner Closure**, **Bend**, **Unfold**, a construction plane or axis made from a face or edge, and the like. The message says which pick: "Shell1: the face it opens is gone: Extrude1, end."
- When a cut splits a face you picked, the step follows the piece closest to where you picked it. If two pieces are just as close, it takes one and turns yellow. The message ends "Check it, or edit the step and pick the one you mean."

## Fix it
1. Double-click the step, or right-click it and pick **Edit Feature**.
2. In the dialogs of Fillet, Chamfer, Shell, Press Pull, Extrude (its To face), Revolve (its axis), Sweep (its path), Loft, Mirror, Rectangular Pattern, Circular Pattern, Coil, Machine Axis, Move/Copy, Flange, Hem, Corner Closure, Bend, Rip, Convert to Sheet Metal, Unfold, Offset Plane, Plane at Angle, Midplane, Axis Through Edge and Axis Through Cylinder/Cone, what is gone shows in red under its box, like "(missing) the edge of Extrude1 between the end and the side of circle 15". The picks that are still there stay picked.
3. Point at the box to see what each pick is, like "Face made by Extrude1, end" or "Edge of Extrude1 between the end and the side of line 4".
4. Pick another face or edge if you want one, and click **OK**. The missing picks are left out, and the mark goes away when the rest builds.

Or change the earlier step back, so the face or edge is there again.

### A sketch whose face is gone
1. Right-click the sketch in the timeline or the browser, and pick **Redefine Sketch Plane**.
2. The face it was on shows in red under the **Plane** box, like "(missing) the face Extrude2, end".
3. Click another plane or planar face, and click **OK**. The sketch keeps its curves, on the new plane, and the steps after it are made again there.

See [Redefine Sketch Plane](cmd:sketch.redefine).

## Check the whole design
[Compute All](cmd:computeAll) ({{key:Ctrl+B}}) works out every step again from the first and says how many are marked, like "Compute All: 1 warning". The first marked step is picked in the timeline. Run it before you save.

You can save a design with yellow or red steps. The marks stay in the timeline until you fix them.

## Good to know
- A design saved by an earlier version opens and builds as it did. AlmostCAD learns the names of its picks the first time it builds it, without marking the design changed, and saves them with it the next time you save.
- Faces made by Sweep, Loft, Coil or Contour Flange, and the faces of an imported part, are found by their shape and place, as before. Two that look alike and sit just as close turn the step yellow.
- A step still cannot move before a step it uses. The timeline says "X uses Y, so it cannot move before it".

## With AI control
An AI app connected through AI control can run Compute All and is told each marked step's message, with the picks that are gone in words. See [AI control](help:suite-ai-control).
