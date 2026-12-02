---
program: jdcad
area: DESIGN
kind: command
commands: [form.edit]
keywords: [edit form, move vertices, push pull, sculpt, soft modification, falloff]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Edit Form

Edit Form moves, turns and scales the vertices, edges and faces you pick.

## How to use it
1. Pick vertices, edges or faces in the canvas (Shift or Ctrl adds), or pick them in the dialog's **Entities** box.
2. Click **Edit Form** (under **MODIFY**).
3. Drag the handle: an arrow moves along its axis, a square in its plane, a dot turns about its axis, the ball moves in the screen's plane. Or type the values.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Entities | Vertices, edges and faces to move. |
| X Distance, Y Distance, Z Distance | The move. A drag lands on 1/16"; hold Shift for no steps. |
| X Angle, Y Angle, Z Angle | Turns about the middle of what is picked, in that order. |
| Scale | About the middle of what is picked. 1 is no change. |
| Soft Modification | The vertices round what is picked follow, less the farther they are. |
| Falloff Distance | How far soft modification reaches. 1 in to start. |
| Falloff Type | **Smooth** or **Linear**. |

## Pulling out new faces
Hold **Alt** as you start to drag: the picked faces (or open edges) are pulled out first, with new faces round them, and the drag moves the new ones. Frozen vertices never move. With symmetry on, the other side follows.

## Where it is
{{ui:DESIGN › FORM › MODIFY}}

{{show:form.edit}}
