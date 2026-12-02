---
program: jdcad
area: DESIGN
kind: command
commands: [motion.build]
keywords: [assembly steps, build instructions, work instructions, step by step assembly, assembly sequence, instruction sheets]
related: [cad-motion-explode, cad-motion-buildpdf, cad-motion-buildpage, cad-guide-motion]
order: 154
---
# Build Steps

Build Steps shows or hides the Build Steps panel. It plays how the design goes together, one step at a time, made from the exploded view.

## How to use it
1. If you like, pull the design apart first with [Explode](cmd:motion.explode) and move the pieces the way you want. If you skip this, Make Steps pulls the design apart for you.
2. Click **Build Steps**. The panel opens. Click it again to close it.
3. Click **Make Steps** to make the steps from the exploded view. If steps already exist, AlmostCAD asks before it remakes them.
4. Use the player buttons: **Overview**, **Back**, **Play**, **Next**, **Last**.
5. Change the steps with the step menu (below).

AlmostCAD says "Build steps made from the exploded view - open Build Steps to change them (Undo takes them out)" when the steps are made.

## The step menu
| Item | What it does |
| --- | --- |
| Rename | Changes the step name. |
| Add/Edit Note... | Adds a note that shows on the step. |
| Move Up, Move Down | Changes the order. |
| Merge with Previous | Joins the step to the one before it. |
| Move Selected Here | Moves the bodies you picked into this step. |
| Delete Step | Removes the step. |

## Tips
- Print the steps as 11 x 17 sheets with **Build Sheets...** or save a web page with **Build Web Page...**.
- See [Export Build Sheets](cmd:motion.buildPdf) and [Export Build Web Page](cmd:motion.buildPage).

## Where it is
{{ui:DESIGN › SOLID › MOTION}}

{{show:motion.build}}
