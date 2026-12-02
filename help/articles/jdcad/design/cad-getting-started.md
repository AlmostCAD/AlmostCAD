---
program: jdcad
area: DESIGN
kind: start
commands: []
keywords: [jdcad, start, first time, learn, new user, basics, tutorial, intro, ac3d, window layout, ribbon, browser, timeline, viewcube, toolbox, marking menu, mouse]
related: [cad-guide-navigating, cad-guide-selecting, cad-guide-sketching, cad-guide-solids, cad-guide-timeline, suite-getting-started, suite-hub, suite-shortcuts, suite-preferences]
order: 1
---
# Getting started with AlmostCAD

AlmostCAD (formerly JDcad) is a 3D CAD program tuned for a sheet metal and duct shop. You sketch, pull the sketch into a solid, and the program keeps a timeline of every step so you can go back and change it.

## The window
| Part | What it does |
| --- | --- |
| App bar (top) | Recent designs, the **File** menu, **Save**, **Undo**, **Redo**, the document tab, the preferences gear and Help. |
| Workspace switch | **DESIGN**, **RENDER**, **SIMULATION**, **DRAWING**, **SHOP** and **TAKEOFF**. This help covers DESIGN, where you model. |
| Ribbon | Tabs and groups of buttons. In DESIGN the tabs are SOLID, SHEET METAL, STEEL, DUCT and UTILITIES. A SKETCH tab appears while you are in a sketch. |
| BROWSER | The tree of your design: components, bodies, sketches, planes, named views and selection sets. |
| TIMELINE | Every feature in the order you made it. |
| Nav bar | Orbit, Look At, Pan, Zoom, Fit, Display Settings and Grid and Snaps. |
| ViewCube | The cube in the corner. Click it to look from a side. |

A group name on the ribbon that has a small caret opens a menu with more commands. Some commands are only in that menu. For example, Sweep and Loft are in the menu under **CREATE**.

## Your first steps
1. Open AlmostCAD. Click **New Design** in the **File** menu ({{key:Ctrl+Shift+N}}, or the **+** after the tabs) if one is not open already.
2. Make something. The quickest way is the walkthrough called **Your first part**: a sketch, a rectangle, a dimension, an extrude and a fillet. See [Create Sketch](cmd:sketch.create) to begin.
3. Save with {{key:Ctrl+S}}. New designs save as .ac3d files. Older designs saved as .jdcad still open, and they save back to the same file. A "Saved" message shows.

## The mouse
AlmostCAD starts with the **Standard** mouse setup:
- **Shift + middle button drag** orbits.
- **Middle button drag** pans.
- **Wheel** zooms toward the cursor.
- **Double-click the wheel** or press {{key:F6}} to fit everything on screen.

You can choose another mouse scheme from the list in {{ui:DESIGN › UTILITIES › PREFERENCES}} on the **General** page. See [the navigating guide](help:cad-guide-navigating).

## The S toolbox
Press {{key:S}} and a small panel opens at the cursor. It has buttons for **Create Sketch**, **Extrude**, **Fillet**, **Press Pull**, **Hole** and **Measure**, and a **Search commands...** box. Type part of a command name and press {{key:Enter}} to run the first match. In a sketch, the buttons change to the sketch tools.

## The right-click marking menu
Right-click in the canvas. What is under the cursor is picked, and a ring of commands opens. Out of a sketch the ring has Repeat, Delete, Press Pull, Undo, Redo, Move/Copy, Hole and Create Sketch, plus a list with Extrude, Fillet, Chamfer, Shell, Combine, Measure, Section Analysis, Change Parameters and Toggle Visibility. In a sketch the ring has Finish Sketch, Line, Sketch Dimension, Center Diameter Circle, Trim, 2-Point Rectangle, Offset and Repeat.

## Handy keys
- {{key:Space}} or {{key:Enter}} repeats the last command.
- {{key:Esc}} cancels the command you are in.
- {{key:Ctrl+Z}} undoes and {{key:Ctrl+Y}} redoes.
- {{key:Ctrl+K}} opens the command search in the hub. See [the command search](help:suite-ctrl-k).
- Every shortcut is in [the shortcuts list](help:suite-shortcuts).

## Where to go next
- [Navigating and viewing](help:cad-guide-navigating)
- [Selecting](help:cad-guide-selecting)
- [Sketching](help:cad-guide-sketching)
- [Making solids](help:cad-guide-solids)
- [The timeline](help:cad-guide-timeline)

> Tip: If a button is grey, the command cannot run right now. For example, sketch tools only run inside a sketch.
