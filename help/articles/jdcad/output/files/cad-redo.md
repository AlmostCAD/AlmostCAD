---
program: jdcad
area: DESIGN
kind: command
commands: [redo]
keywords: [put back, ctrl y, forward, undo the undo, step forward]
related: [cad-undo]
order: 70
---
# Redo

Redo puts back what Undo took away.

## How to use it
Click the **Redo** arrow in the app bar, or press {{key:Ctrl+Y}} ({{key:Ctrl+Shift+Z}} works too). A short message names what came back, like "Redo Extrude".

The arrow is grayed when there is nothing to redo.

## Tips
- Redo only works until you make a new change. A new change clears what was waiting to be redone.
- It works where Undo works: in DESIGN, in a sketch, in DRAWING, in RENDER's Scene Settings and in SHOP's floor layout, which has its own history.
- If you undid a step too far, press Redo until you are back where you were.

## Where it is
The app bar, next to Undo · key {{key:Ctrl+Y}}

{{show:redo}}
