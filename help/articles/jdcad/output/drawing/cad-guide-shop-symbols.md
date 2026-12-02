---
program: jdcad
area: DRAWING
kind: guide
commands: [dw.tolerance, dw.fcf, dw.datum, dw.surface, dw.edgeSym, dw.weld, dw.holeNote, dw.chamferNote, dw.holeTable, dv.aux, dv.break, dv.cropView, dv.exploded]
keywords: [shop drawing symbols, tolerances, gd&t, welds, weld symbols, fits, hole callouts, fields, part number, slot length]
related: [cad-dw-tolerance, cad-dw-fcf, cad-dw-datum, cad-dw-surface, cad-dw-edgesym, cad-dw-weld, cad-dw-holenote, cad-dw-chamfernote, cad-dw-holetable, cad-dv-aux, cad-dv-break, cad-dv-cropview, cad-dv-exploded]
order: 159
---
# Shop drawing symbols: tolerances, GD&T and welds

A part's drawing tells the machinist, welder or fitter how close each size must be, how the part is held and checked, how its surfaces are finished and how it is welded. These commands put that on the sheet. Each is one step in Undo, is saved with the design, prints in the PDF and goes out in the DXF.

## Tolerances
| You want | Use |
| --- | --- |
| ±.005 on a size | [Tolerance](cmd:dw.tolerance), Symmetric. |
| +.005 / -.002 | [Tolerance](cmd:dw.tolerance), Deviation. |
| The largest and smallest size | [Tolerance](cmd:dw.tolerance), Limits. |
| A size held by a frame (boxed) | [Tolerance](cmd:dw.tolerance), Basic. |
| A size for information only, in parentheses | [Tolerance](cmd:dw.tolerance), Reference. |
| A bore or a pin to a fit (H7/g6, RC5) | [Tolerance](cmd:dw.tolerance), Fits. |
| The same tolerance on every dimension | **Document Settings**, Tolerance: dimensions with none of their own follow it. |

## GD&T
- [Feature Control Frame](cmd:dw.fcf): the characteristic, its tolerance zone and modifiers and up to three datums, on a leader, under a dimension or free. A composite frame has a lower row.
- [Datum Identifier](cmd:dw.datum): the datum letter on a face's edge, or on a dimension for a hole's or a pin's axis.

## Finish and edges
- [Surface Texture](cmd:dw.surface): the finish symbol with its roughness, production method and lay.
- [Edge Symbol](cmd:dw.edgeSym): a burr allowed, the edge broken, or either.

## Welds
[Weld Symbol](cmd:dw.weld) draws the reference line and arrow with each side's weld: the arrow side's under the line, the other side's over it. Size goes left of the symbol, length-pitch right of it, the groove angle and root opening with a groove weld, the number of welds with a plug or spot weld. Weld all around is a circle and a field weld a flag where the arrow meets the line; the tail carries the process or a spec. On the DXF they are on the WELDS layer.

## Holes and chamfers
- [Hole and Thread Note](cmd:dw.holeNote) writes a hole's callout from the hole itself: Ø.406 THRU, its counterbore or countersink, a tapped hole's drill and thread (3/8-16 UNC-2B ↧.75). Count **Same Size (nX)** puts the number of such holes in front.
- [Hole Table](cmd:dw.holeTable) tags every hole a view shows end on and lists its X and Y from an origin you click, size, depth and thread.
- [Chamfer Note](cmd:dw.chamferNote): 1/8 X 45° or 1/4 X 1/8 from the chamfer's line.
- A slot's overall length: with [Dimension](cmd:dw.dim), click one of its round ends, then the other end, then place it. **Edit** on it switches **Arcs** to center to center or between the arcs.

## Views
- [Auxiliary View](cmd:dv.aux) looks square at a slanted face.
- [Break View](cmd:dv.break) shortens a long part; dimensions across the break keep the true size.
- [Crop View](cmd:dv.cropView) shows part of a view.
- [Exploded View](cmd:dv.exploded) shows the design's Explode on the sheet.

## Fields in text
In **Text** and **Leader** notes, **Field** puts a value that fills itself in: Part Number (the title block's DWG NO, else the active configuration's part number, else the part's name), Part Name, Description, Material, Mass, Designer, Checked By, Date, Project, Revision, Scale, Sheet, Design Name and Configuration (the design's active configuration; nothing when it has none). The note shows the value now, and again after the design or the title block changes. In the text the field reads {PART NUMBER}, {MASS} ...
