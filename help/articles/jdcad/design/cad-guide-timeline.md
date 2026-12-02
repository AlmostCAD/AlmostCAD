---
program: jdcad
area: DESIGN
kind: guide
commands: [delete]
keywords: [history, feature tree, rollback, roll back, edit feature, suppress, reorder, history marker, undo history, change earlier step, parametric, broken reference, errors, warnings, yellow, red, review warning, missing]
related: [cad-getting-started, cad-guide-solids, cad-delete, cad-guide-parameters, cad-guide-timeline-warnings, cad-computeall, cad-sketch-redefine]
order: 7
---
# The timeline

The timeline at the bottom of the window lists every feature in the order you made it: sketches, extrudes, fillets and the rest. You can go back and change any step, and the model rebuilds.

## Edit a step
1. Double-click the step in the timeline. Or right-click it and pick **Edit Feature**. For a sketch the menu says **Edit Sketch**.
2. Change what you want in the dialog or the sketch.
3. Click **OK**, or finish the sketch. Every step after it rebuilds.

A feature built from a sketch can also be changed through the sketch. Right-click it and pick **Edit Profile Sketch**.

## The right-click menu
| Item | What it does |
| --- | --- |
| Edit Feature | Opens the step to change it. |
| Edit Profile Sketch | Opens the sketch the step was built from. |
| Redefine Sketch Plane | On a sketch: puts it on another plane or planar face. See [Redefine Sketch Plane](cmd:sketch.redefine). |
| Review Warning | On a step marked yellow or red: shows its message in the lower right. |
| Rename | Gives the step a name you will recognize. |
| Suppress Features, Unsuppress Features | Turns steps off without deleting them, and back on. |
| Roll History Marker Here | Rolls the model back to this step. |
| Delete | Removes the step. |

## Roll back
The marker at the end of the timeline marks where the model stands.
1. Drag the marker back to an earlier step. The model shows how it was then.
2. Use the control buttons to step: **Move to beginning**, **Move to previous step**, **Move to next step** and **Move to end**.
3. Drag the marker to the end, or press the end button, to see the whole model again.

Steps after the marker are shown dimmed (rolled back) until you move the marker forward.

## Reorder
1. Drag a step to a new place in the timeline.
2. If a step uses another, it cannot move before it. AlmostCAD says "X uses Y, so it cannot move before it". Going the other way it says "Y uses X, so X cannot move after it". The step stays where it was.

## Deleting a step
Delete a step with {{key:Delete}} or the right-click menu. If other steps depend on it, AlmostCAD asks "... depend on the selection and will show errors. Delete anyway?" Pick **Delete** to go ahead or **Cancel** to keep the step.

## What breaks things
Steps remember the faces and edges you picked by what made them, like "Extrude1, end". When you change an earlier step, the later steps find them again, so a fillet stays on its edge when the plate gets taller.

A step that needs a look is marked:
- **Yellow**: it was made, but something is off. For example, a pick that is gone was left out (a fillet of 3 edges with 1 gone rounds the other 2), or a flange was shortened to clear metal already there ("Flange shortened by ... in to clear existing material").
- **Red**: it could not be made, like a shell whose open face is gone.

Point at the step to read why, or right-click it and pick **Review Warning**. To fix a pick that is gone, double-click the step. In Fillet, Chamfer, Shell and the other dialogs listed in [When a step turns yellow or red](help:cad-guide-timeline-warnings), what is gone shows in red as **(missing)**. Pick again and click **OK**, or change the earlier step back. For a sketch whose face is gone, right-click it and pick [Redefine Sketch Plane](cmd:sketch.redefine). See [When a step turns yellow or red](help:cad-guide-timeline-warnings).

- Deleting a step that others use breaks them.
- Deleting a sketch line that made a face takes away that face and its edges.
- [Compute All](cmd:computeAll) ({{key:Ctrl+B}}) works out every step again and says how many are marked.

> Shop tip: Name the important steps. "Base plate" is easier to find at the end of a long timeline than "Extrude 12".

> Note: The timeline's gear menu has Delete Timeline and Capture Design History. Both are turned off in this version.
