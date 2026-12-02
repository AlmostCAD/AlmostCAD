---
program: jdcad
area: DRAWING
kind: guide
commands: []
keywords: [print, print drawing, pdf, dxf, export drawing, send drawing, plot, email drawing, 17x11 print, tabloid, 36x48 print, plotter, full size, duct plan layers]
related: [cad-dw-exportpdf, cad-dw-exportdxf, cad-ref-file-formats, cad-guide-shop-drawings]
order: 6
---
# Print and export a drawing

You can get a drawing out as a PDF to print or send, or as a DXF to open in another CAD program.

## Before you export
1. Look over every sheet in the sheet strip.
2. Check the [title block](help:cad-guide-drawing-title-block): project, title, date, drawn by, revision.
3. Check for warnings in the browser (a view with an error, or an orphaned dimension). See [what follows a design change](help:cad-guide-drawing-design-change).

## Export a PDF (all sheets)
1. Click [Export PDF…](cmd:dw.exportPdf).
2. Wait for "Preparing the PDF…".
3. Choose a folder and a name. The name starts as the drawing's name.
4. Click Save. A message shows "Drawing PDF saved:" and the path.

Every sheet is a page, at the drawing's paper size with no margins. For ANSI B that is a 17 x 11 inch page. A shop drawing from [New Shop Drawing](cmd:drawing.newShop) prints at full size: 36 x 48 standing, or 42 x 30 lying.

## Print on paper
1. Open the PDF in your PDF viewer.
2. Print it on paper of its size (17 x 11, or 36 x 48 on the plotter) at 100 percent (Actual size), not "Fit". Scaling to fit would change the scale of the views.
3. For letter-size paper, you can scale to fit, but the scale printed on the drawing is then wrong. Mark it "NOT TO SCALE".

In the web version, Export PDF opens a print window instead. Allow pop-ups if nothing opens.

## Export one sheet as a DXF
1. Open the sheet you want.
2. Click [Export Sheet DXF…](cmd:dw.exportDxf).
3. Choose where to save it. The name starts as "Drawing - Sheet.dxf".
4. A message shows "Drawing DXF saved:". If lines were cleaned up, it says how many.

The DXF is in paper inches. Lines are on layers (VISIBLE, HIDDEN, DIM and so on) and hatching is real lines. A duct plan's lines have layers of their own: the duct's walls on VISIBLE and HIDDEN, its joints and fitting ends on DUCT-FITTING, caps on DUCT-CAP, riser marks on DUCT-MARKS and DUCT-MARKS-DN, air devices on DEVICES, flex on FLEX, the background on BACKGROUND, BACKGROUND-GRID and BACKGROUND-TEXT (grey), and match lines on MATCHLINE. Stacked fractions become one-line text (10 11/16) and the logo image is left out. Do one export per sheet.

## Which to use
| You want | Use |
| --- | --- |
| To print or email the whole drawing | PDF |
| To hand a sheet to a shop that uses another CAD | DXF |
| A flat blank to cut | The flat pattern DXF from the sheet metal tools, not the drawing's DXF. See [exporting](help:cad-guide-files-insert-export) |
| A cutting program | AlmostCAM, not the drawing |

## If it fails
You get "PDF export failed" or "DXF export failed" with the reason. Try again. If a view shows an error, fix that first.
