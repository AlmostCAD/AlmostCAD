---
id: vec-guide-place
title: Open and place SVG and DXF files
program: jdvector
area: File menu
kind: guide
commands: [file.open, file.place]
keywords: [open svg, open dxf, place, import, units, dxf units, choose the units, layers, warnings, left out, text, image, bring in a drawing]
related: [vec-troubleshoot-dxf-size, vec-troubleshoot-svg-empty, vec-guide-files, vec-guide-dxf]
order: 41
summary: Bring a drawing from another program in as its own drawing or into the one you have open.
---
# Open and place SVG and DXF files

## Open or Place?
- **Open** ({{key:Ctrl+O}}) makes the file a drawing of its own.
- [Place…](cmd:file.place) ({{key:Ctrl+Shift+P}}) puts the file into the drawing you have open, as new objects. They are selected, and it is one undo step named Place.

## DXF files
What comes in: lines, arcs and circles; polylines (arcs inside them stay arcs); splines and ellipses (turned into curves); and blocks (expanded). Pieces that touch are chained into paths. Arcs stay true arcs.

**Units.** A DXF stores plain numbers. If the file says what they mean, AlmostVector uses that. If it does not, a window headed **Choose the units** asks, and shows what each answer makes of your drawing, like "That makes the drawing 12" x 6"". Pick **Inches**, **Millimeters**, **Feet**, **Centimeters** or **Meters**. A file marked metric starts on Millimeters. Your answer is remembered for next time. See [A DXF comes in the wrong size](help:vec-troubleshoot-dxf-size).

**Where it lands.**
- Open: the artboard covers the drawing. If the file's 0, 0 is near the drawing (within 25% of the drawing's size on each side), the artboard reaches back to 0, 0. If not, the artboard is fitted around the drawing in whole inches and a note says the drawing lies far from 0,0.
- Place: the file's 0, 0 goes to the bottom-left corner of the artboard. A file with several layers comes in as one group per layer, named after the layer.

## SVG files
Open: the artboard is the page size in the file. If the file does not give one, the page is sized to fit the drawing. Place: the middle of the drawing goes to the middle of the window. Sizes in px, pt, pc, in, mm, cm and Q are read as real sizes (96 px to the inch).

## The notes after
Anything left out or changed is listed in a window afterward. Common ones:
- "Left out because they cannot be drawn as lines and curves": text, images and the like in an SVG. Turn text into outlines in the program that made it before you bring it in.
- Gradients are replaced by one flat color. Clips, masks and filters are ignored and the shape is drawn whole.
- For a DXF: items on a paper space layout, invisible items and items on a tilted 3-D plane are left out. Only the model space drawing comes in.

If nothing comes in, a message says why, like "This does not look like a DXF file, so nothing was imported".
