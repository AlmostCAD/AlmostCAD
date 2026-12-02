---
id: vec-guide-dxf
title: DXF files for the plasma table
program: jdvector
area: File menu
kind: guide
commands: [file.exportDxf]
keywords: [dxf, plasma, cnc, true arc, circle, arc, R12, R2000, lwpolyline, polyline, bulge, lines and arcs, curve tolerance, close gaps, layers, units, insunits, inches]
related: [vec-guide-export, vec-troubleshoot-plasma-gaps, vec-troubleshoot-dxf-size, vec-guide-layers, vec-guide-pathfinder]
order: 43
summary: What the DXF contains, the three file types, the accuracy settings, and why holes stay circles.
---
# DXF files for the plasma table

AlmostVector keeps arcs as **true arcs** from the drawing to the DXF. A hole goes out as **one CIRCLE** and a rounded corner as **one ARC**. Your plasma table's software turns those into real arcs on the cut and not strings of short lines.

## What goes in the file
- Inches ($INSUNITS 1).
- Each AlmostVector layer is one DXF layer with the same name. The two R12 types change spaces and other odd characters in a name to an underscore (_) and keep at most 31 characters.
- Hidden layers and hidden objects are left out.
- Fills, colors and line looks are not written.
- A curve that is not an arc is cut into lines and arcs within the **Curve tolerance**. A closed outline of arcs that share one center and radius becomes one CIRCLE.
- The drawing is measured from the artboard's bottom-left corner. The ruler origin does not change this.

## File type
{{ui:File › Export › Export DXF…}} asks for the type:

| Type | What it writes |
| --- | --- |
| **Lines and arcs (CNC, R12)** | Every straight piece is a LINE, every round piece an ARC and every whole circle a CIRCLE. This is the default and the one most plasma tables want. |
| **Polylines with bulges (R12)** | Each outline is one POLYLINE with its arcs kept inside as bulges. Whole circles (holes) stay CIRCLE. |
| **Light polylines with bulges (R2000)** | The same in the newer DXF 2000 format, as one LWPOLYLINE per outline. Choose it only if your cutting software asks for it. |

## Accuracy
- **Curve tolerance:** how far a curve may stray from the drawing when it is cut into lines and arcs. Default 0.001".
- **Close gaps under:** an open outline whose two ends are closer than this is closed. Default 0.01". Zero leaves every outline as drawn.

## The report
After the file is written, **DXF REPORT** lists what is in it: Circles, Arcs, Lines, Polylines or Light polylines, **Closed outlines**, **Open outlines**, **Gaps closed**, and, if any curves were fitted, how many and the largest deviation.

If any outline is open it adds a note: "n outlines are open: lines, not closed parts. Most cutting programs will not cut an open outline as a part. Close them with Object > Path > Close, or raise Close gaps under and export again." See [A plasma table reads my drawing with gaps](help:vec-troubleshoot-plasma-gaps).

> Tip: Look at the report before you take the file to the table. Four LINEs and one CIRCLE for a plate with a hole is what you want to see.
