---
program: jdcad
area: DESIGN
kind: command
commands: [undo]
keywords: [take back, ctrl z, oops, step back, history, revert, backwards]
related: [cad-redo, cad-guide-files]
order: 60
---
# Undo

Undo takes back the last change.

## How to use it
Click the **Undo** arrow in the app bar, or press {{key:Ctrl+Z}}. A short message names what was undone, like "Undo Extrude".

Click or press again to keep going back. The arrow is grayed when there is nothing to undo.

## What it undoes, by place
| Where you are | What Undo does |
| --- | --- |
| DESIGN | The last model change. The model rebuilds if it has to. |
| Inside a sketch | The last sketch step. |
| DRAWING | The last drawing change: a view, a dimension, a move, a new sheet. The model is not touched. |
| RENDER | The last Scene Settings change. |
| SHOP | The last change to the floor layout: a machine added, moved, turned or renamed. Layout has its own history, apart from the design's. |

## With a command open
If a command is open and waiting, Undo cancels the command first instead of undoing. Press it again to undo the change before. Scene Settings and Appearance are the exception: they stay open and {{key:Ctrl+Z}} takes back their last change.

## Tips
- Undo does not touch files you have saved or exported.
- Typing in a box: {{key:Ctrl+Z}} undoes the typing in that box.
- To go forward again, use [Redo](cmd:redo).

## Where it is
The app bar, next to Save · key {{key:Ctrl+Z}}

{{show:undo}}
