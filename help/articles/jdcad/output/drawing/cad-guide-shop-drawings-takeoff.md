---
program: jdcad
area: DRAWING
kind: guide
commands: [drawing.newShop, dv.plan, dw.crop, takeoff.openBackSheet]
keywords: [shop drawing from takeoff, duct section, section cut, duct shop drawing, sheet metal shop drawing, detailed drawing, ductwork plan, duct plan sheet, 36x48, 42x30, arch e, title strip, key plan, match line, background, architectural background, reflected ceiling plan, rcp, submittal, coordination drawing, construction table, leakage table, legend, piece list, issue, revision, revision cloud, resubmit, ai control, claude]
related: [suite-ai-control, cad-dw-ductsection, cad-guide-fix-duct-on-sheet, cad-guide-duct-labels, cad-dw-ctable, cad-dw-legend, cad-dw-piecelist, cad-dw-issueset, cad-dw-cloudchanges, cad-dw-revcloud, cad-drawing-newshop, cad-dv-plan, cad-dw-crop, cad-takeoff-openbacksheet, cad-drawing-titleblock, cad-drawing-titleblocklayout, cad-guide-drawing-export, cad-guide-takeoff-build]
order: 2
---
# Shop drawings from the takeoff

A duct shop drawing comes straight from the takeoff you built in TAKEOFF. You do not trace the plan again. AlmostCAD draws every piece double-line to scale, over the walls, doors, grids and room names of the sheet you took off. When you change the takeoff, the sheets change with it.

## What a sheet has
- The duct as the shop builds it: both walls of every piece to scale, the joints across it, radius elbows as arcs, square elbows with their miter, transitions, offsets, taps and spin-ins, end caps and dampers.
- Duct passing under another duct drawn dashed where it is covered.
- Risers and drops by their section: an X for supply, one diagonal for return and exhaust, dashed going down.
- VAV boxes with their controls box, diffusers and grilles by their faces, flex as a wave, units by their cabinets.
- The background, in light grey: the plan's own walls, doors, windows, fixtures, ceiling lines, grids and room names. The engineer's duct, tags and notes are left out.
- Labels from the takeoff: each piece's number and length, each run's size with T= and B=, TU / TD and FT / CL on transitions and offsets, HEAD on end caps, VD and FD on dampers, and each air device's type, neck and CFM. See [Duct labels](help:cad-guide-duct-labels).
- A title strip with the record of trade coordination, drawing notes, revisions (written by [Issue Set](cmd:dw.issueSet)), the key plan, your disclaimer, your logo and the job's fields.
- Tables you add from the TABLES menu: the duct construction and leakage table ([Construction Table](cmd:dw.ctable)), a [Label Legend](cmd:dw.legend) and the sheet's [Piece List](cmd:dw.pieceList). [Read Spec](cmd:dw.readSpec) reads the job's spec for the construction table's classes and tests, and for the gauge, flex and damper rules the Shop Drawing Check uses.

## Make the drawing
1. Build the takeoff in TAKEOFF. Only what is built is drawn.
2. If you want the architect's ceiling plan behind the duct instead of the engineer's plan, open it with [Open Background Sheet…](help:cad-takeoff-openbacksheet) and line it up.
3. Click [New Shop Drawing](cmd:drawing.newShop). It is in {{ui:TAKEOFF › BUILD › SEND}}, in the File menu, and in DRAWING's SHEET menu.
4. Pick the sheet, the scale and the background. The pictures on the right show the first sheet and how the job is cut into sheets.
5. Type the job title, drawing title, job number, drawing number and your initials. Click **OK**.

AlmostCAD opens the new drawing in DRAWING. The first time, it takes a few seconds to read the sheet's architecture. The duct shows at once and the background follows.

## Big jobs on several sheets
With **As many as the job takes at the scale**, a job too big for one sheet is cut into equal areas, one a sheet. An area with no duct in it gets no sheet. Each sheet has:
- a **match line** along each edge where the plan goes on, with "MATCH LINE - SEE" and the drawing number of the sheet beside it
- its own drawing number, counting on from the first (SD-101, SD-102, SD-103)
- the key plan with every sheet's area outlined and its own hatched

If you change a sheet's drawing number in [Title Block](help:cad-drawing-titleblock), the match lines on the other sheets say the new number.

## Change a sheet
- Double-click the duct plan where there is no duct, or use [Edit](cmd:drawing.editItem), to change its scale, its background, what of the background shows, its labels and its title.
- Click a piece of duct to pick it and change it right on the sheet: see [Fix duct on the sheet](help:cad-guide-fix-duct-on-sheet).
- Drag a duct label to move it, double-click it to retype it, press Delete to hide it. [Renumber Pieces](cmd:dw.renumber) numbers a sheet in order again. [Label Style](cmd:dw.labelStyle) sets their size and which show. See [Duct labels](help:cad-guide-duct-labels).
- [Crop Duct Plan](help:cad-dw-crop) shows only part of the job on a sheet.
- [Show Hangers](cmd:dw.hangersShow) draws the takeoff's hangers on the plan, with their rod lengths if you want, and [Hanger Schedule](cmd:dw.hangerSchedule) puts the hanger schedule on the sheet. Lay them out first with [Lay Out Hangers](cmd:dw.layoutHangers). See [Hangers](help:cad-guide-takeoff-hangers).
- [Section View](cmd:dv.section) on a duct plan cuts the takeoff along a line you draw: the duct it cuts, each straight one with its size and bottom, what stands behind it, and the ceiling and the structure with their heights. See [Duct sections](help:cad-dw-ductsection).
- [Duct Plan View](help:cad-dv-plan) puts the takeoff on any sheet.
- [Title Block](help:cad-drawing-titleblock) fills in the strip: the job title on several lines, drawing notes and revisions.
- [Title Block Layout](help:cad-drawing-titleblocklayout) changes the strip: your trades, your disclaimer, your cells.

## The takeoff changed
Go back to DRAWING after you change the takeoff. Every duct plan is drawn again from the takeoff as it is now, and its labels say what the takeoff says now. Piece numbers stay with their pieces; a new piece takes the next number on its sheet. A sheet that shows the whole takeoff grows with it. A cropped sheet keeps its area: new duct shows on the sheet whose area it falls in, and duct beyond every sheet's area is on none of them (crop a sheet bigger, or make the drawing again).

## Issue it, and revise it
1. When the sheets are ready, click [Issue Set](cmd:dw.issueSet) in the REVISIONS group. Each sheet gets revision 1 in its DRAWING REVISIONS block, and the sheets are saved as one PDF bookmarked by sheet.
2. When the job changes, change the takeoff in TAKEOFF.
3. Click [Cloud Changes](cmd:dw.cloudChanges) in the REVISIONS menu. Every piece that changed, came or went since the last issue gets a cloud with a delta for revision 2. Move a cloud, take one off or draw your own with [Revision Cloud](cmd:dw.revCloud).
4. Click [Issue Set](cmd:dw.issueSet) again. The sheets that changed are checked, and each gets its revision 2 line.

## Print it
[Export PDF…](cmd:dw.exportPdf) prints every sheet at full size: 36 x 48 standing or 42 x 30 lying, each page bookmarked by sheet in the desktop app. [Export Sheet DXF…](cmd:dw.exportDxf) gives the open sheet in inches, the duct, the background, the labels and the clouds on their own layers. See [printing and exporting](help:cad-guide-drawing-export).

## With AI control
Claude, or another AI app connected through AI control, can do this work too. It can make the shop drawing from the takeoff, crop the plans, cut sections, add the tables, renumber the pieces, run the Shop Drawing Check, tag, add spot elevations, dimensions, notes, drafting and revision clouds, and export. Each change is one step on the undo list.

Some things stay yours. It does not issue a set on its own: it shows what an issue would change, and issues only when you tell it to, with your revision, date, description and initials. It leaves the approvals and signatures in the title block to you, does not delete a sheet that has anything on it, and fills in leakage classes and test pressure only with values you give it from the specification, or that it read in the spec PDF with Read Spec. See [AI control: Claude driving AlmostCAD](help:suite-ai-control).

> Note: Everything here works without the internet. Nothing is sent anywhere, so you can use it on controlled drawings.
