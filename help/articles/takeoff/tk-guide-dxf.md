---
program: takeoff
area: READ
kind: guide
commands: [open, get-oda]
keywords: [dxf, autocad, dwg, open dwg, read dwg, dwg reader, autocad 2018, dwg converter, oda file converter, libredwg, autocad mep, cad file, open dxf, layouts, paper space, model space, viewport, xref, outside reference, lineweight, plot, ctb, layers, binary dxf, ascii dxf]
related: [tk-open, tk-guide-reading, tk-guide-layers, tk-to-jdcad, tk-troubleshoot-reading]
order: 13
---
# A DXF or DWG drawing

AlmostTakeoff opens an AutoCAD drawing, as a DXF (.dxf) or a DWG (.dwg). It plots the drawing's sheets the way an office plots them, then reads them like any PDF set. The text comes straight from the drawing, so it is exact.

## Open it
1. Click **Open Drawing Set…** (or drop the .dxf or .dwg on the page) and pick the file.
2. The box says "Plotting the DXF drawing's sheets…", then reads the sheets.
3. The sheets show on the left as they do for a PDF set. Review them the same way.

## What makes the sheets
- Each layout (paper space tab) is a sheet, in the drawing's order. The Model tab is not a sheet.
- Each viewport shows the model at the viewport's own scale, cut off at its edge or at its outline when it has one.
- Layers that are off, frozen, or set not to plot are left out. So is a layer frozen in that viewport. Defpoints never shows.
- A drawing with no layouts is one sheet of its model space, at 1/8" = 1'-0".

## How it is plotted
- Every color plots black, white too. Light enough grays (colors 8, 9 and 251 to 254, and gray true colors) plot as their gray.
- Architecture layers (walls, doors, windows and the like, A- layers) plot screened gray, the way a mechanical sheet shows its background.
- Lines keep the drawing's own lineweights. When the drawing has one weight or none, AlmostTakeoff picks pens by layer: duct heavy, air devices and equipment a step finer, notes, leaders and the architecture fine. The message after opening says when it did.
- Text keeps its height and place. Its letters are a plain font (Helvetica), and multi-line text wraps at its own width. A diameter mark reads as Ø, so 12"Ø reads as a round size.

## What the drawing adds
- A sheet with no sheet number of its own (its title block is in another drawing) takes its layout's name.
- A sheet with no scale written under its views reads each viewport as a view at the viewport's exact scale.
- A sheet whose kind is not clear, but whose views show duct layers, is read as a plan.
- The drawing's layer names tell [Show as layers](help:tk-guide-layers) what the lines are first.

## Good to know
- A drawing that points at other drawings (outside references, xrefs) does not hold what they draw. Often that is the plan itself, the architecture or the title block. The message after opening names them. Bind them in AutoCAD before saving the DXF, or open those drawings as DXF too.
- A binary DXF does not open. In AutoCAD's Save As window, use **Tools › Options… › DXF Options** and pick ASCII.
- [To AlmostCAD](cmd:takeoff:to-jdcad) sends the takeoff with a PDF of the drawing's sheets, named like "Mech Plans (from DXF).pdf", saved beside the takeoff file. TAKEOFF shows the sheet under the takeoff from it. A PDF of the drawing's own with another name is never written over.
- Compare and Read Again work the same as for a PDF set.

## A DWG drawing
AlmostTakeoff reads a DWG itself: no converter is needed. The box says "Reading the DWG drawing…", then "Plotting the DWG drawing's sheets…", and the sheets are read the same way as a DXF's.

- Its own DWG reader reads drawings saved by AutoCAD R13 (1994) up to the 2018 format, which AutoCAD 2018 and every version since still save.
- The message after opening says it read it and in which format, for example "Read from DWG (AutoCAD 2018 format) by AlmostTakeoff's own DWG reader." The top of the sheets list says it too: "(DWG, AutoCAD 2018 format, read by AlmostTakeoff)".
- When the ODA File Converter is on this PC, AlmostTakeoff lets it convert every DWG to DXF first, the box saying "Converting … to DXF…". It reads every DWG version exactly. If it cannot convert one, AlmostTakeoff reads it itself and the message says so.
- An older DWG (AutoCAD R11 or R12), or one its own reader cannot read, is converted by LibreDWG, a free converter that comes with AlmostCAD. The message says why. Very old drawings can come out with pieces missing; the ODA File Converter reads those exactly.
- A drawing made in another program on top of the plain DXF or DWG format (a duct add-on's duct, for example) can hold that program's own objects. AlmostTakeoff does not draw them, and the message after opening names them and how many. Save the drawing from that program as a plain DXF or DWG (look for an export to plain DXF or DWG) and open that.
- A takeoff sent to AlmostCAD TAKEOFF takes the plotted sheets along as "… (from DWG).pdf".
- The web version reads DWG drawings too (AutoCAD R13 on). An older one opens in the AlmostCAD desktop app.

## Get the ODA File Converter
1. Click {{ui:READ › ODA Converter}} ([Get the ODA File Converter…](cmd:get-oda)).
2. AlmostTakeoff downloads its installer from the Open Design Alliance and starts it. Follow it to install. You accept the Open Design Alliance's license there. It is free.
3. Open the DWG again. AlmostTakeoff lets the ODA converter convert DWG drawings from then on.

If the download does not work, the Open Design Alliance's download page opens in your browser instead. Install it from there. When it is already on this PC, the command says so.
