---
program: jdcad
area: DESIGN
kind: command
commands: [joint.origin]
keywords: [joint origin, snap point, coordinate system, reusable joint point, mounting point, pivot point]
related: [cad-joint, cad-joint-asbuilt, cad-guide-moving-parts, cad-guide-joints]
order: 66
---
# Joint Origin

Joint Origin puts a joint origin on a part as an item of its own: a point with its own X, Y and Z that moves with its component. Joint and As-Built Joint snap to it, so a spot you use again and again (a pivot hole, a mounting pad) is picked once.

## How to use it
1. Click **Joint Origin** (open the menu under **ASSEMBLE**).
2. Point at a face, an edge or a corner. A red, green and blue mark shows the snap a click would take: the center of a face, the center of a round edge, the middle or an end of an edge.
3. Click to take it. Turn it with **Angle**, move it with **Offset X**, **Offset Y** and **Offset Z**, and tick **Flip** to turn its Z the other way. The mark shows where it will be.
4. Click **OK**. It is named JointOrigin1, JointOrigin2 and so on, and it shows in the timeline and in the browser under **Relationships › Joint Origins**.

## Using it in a joint
- In **Joint** or **As-Built Joint**, with a **Snap** box active, click the joint origin's mark in the canvas, or click its row in the browser.
- The box then reads "Joint origin JointOrigin1" with its component.
- A joint origin on the top level cannot be Component 1's snap: put it on a part that is in a component.

## Options
| Option | What it does |
| --- | --- |
| Snap | Where it goes: a face, an edge or a corner of a part. |
| Angle | Turns it about its own Z. |
| Offset X, Offset Y, Offset Z | Moves it along its own axes (after the turn). |
| Flip | Turns its Z the other way. |

## Good to know
- It belongs to the component of the part it is on and moves with it: a Move/Copy, a joint or a drag takes it along.
- The eye on its browser row hides its mark.
- Every distance and angle takes a parameter or a formula.

## Where it is
{{ui:DESIGN › SOLID › ASSEMBLE}}

{{show:joint.origin}}
