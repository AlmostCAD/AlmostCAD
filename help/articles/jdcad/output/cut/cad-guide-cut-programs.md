---
program: jdcad
area: CUT
kind: guide
commands: [cut.machines, cut.programs, cut.toolpath, cut.exportDxf, cut.report, cut.labels]
keywords: [g-code, gcode, cnc, post, plasma program, separation cut, lead in, pierce]
related: [cad-cut-programs, cad-cut-machines, cad-cut-toolpath, cad-cut-exportdxf, cad-cut-report, cad-guide-cut-nesting]
order: 6
---
# Cutting programs for the plasma

Once the parts are nested, CUT writes a program for each sheet in the dialect the shop's plasma table reads, and gives you the nest's DXF, a sheet report and part labels.

## Steps
1. Set up the table in [Cut Machines](cmd:cut.machines): the feeds for your materials and thicknesses.
2. Play a sheet in the [Toolpath Check](cmd:cut.toolpath) to see it cut.
3. [Write Programs](cmd:cut.programs) into a folder.
4. Print the [Sheet Report](cmd:cut.report) and the [Part Labels](cmd:cut.labels), and [Export Nest DXF](cmd:cut.exportDxf) if you need the drawing.

## What the plasma's program holds
- **G90** and **G70** (absolute, inches) and one feed for the whole program, the feed for the nest's material and thickness.
- X and Y on every move, three decimals, no spaces.
- Each cut starts with **M03** on a corner of the outline (no lead-in) and ends with **M05**.
- Arcs as **G02** (clockwise) or **G03** (counter-clockwise) with **I** and **J** measured from the arc's start to its center. A round hole is one block with I and J and no end point.
- Holes counter-clockwise, outlines clockwise. A part's holes are cut before its outline, and a part sitting in another part's hole is cut before that hole (inside out). Otherwise the parts are cut from the far end of the sheet toward the start.
- No kerf compensation: the table's control offsets the torch, so the outlines are cut as drawn.
- On coil, a separation cut across the coil a little past the farthest part, last.
- Park at X120 Y0, then **M30**.

## Lead-ins
The plasma needs none, so they are off. Turn them on in Cut Machines to start each cut a lead-in's length off the outline, in the scrap (outside an outline, inside a hole), and to run a lead-out past the end. A lead never leaves the sheet: where a part sits close to the sheet's edge, its lead is shortened to end at the edge.

## The laser table
The 5' x 20' laser table is listed but not set up: its post is not chosen. It nests and its path plays in the Toolpath Check, but Write Programs refuses it until it is set up.
