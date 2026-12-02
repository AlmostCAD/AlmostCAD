---
program: jdcad
area: DRAWING
kind: command
commands: [dw.exportPdf]
keywords: [print, print drawing, pdf, plot, 17x11, send drawing, tabloid]
related: [cad-guide-drawing-export, cad-dw-exportdxf, cad-drawing-titleblock]
order: 240
---
# Export PDF…

Export PDF… saves every sheet of the drawing as one PDF, one page per sheet, ready to print or send.

## How to use it
1. Open the drawing you want.
2. Click **Export PDF…**. "Preparing the PDF…" shows for a moment.
3. Choose where to save it. The file name starts as the drawing's name.
4. When it is done, a message shows "Drawing PDF saved:" and the path.

Each page is the size of the drawing's paper (from 11 x 8.5 inches for ANSI A up to 48 x 36 for ARCH E; 17 x 11 for ANSI B), with no margin, so it prints at full size.

## Tips
- To print on paper, open the PDF and print it from your PDF viewer at 100 percent.
- To send one sheet, use [Export Sheet DXF…](cmd:dw.exportDxf) for the drawing file, or print only that page from the PDF viewer.
- If it fails you see "PDF export failed" with the reason.
- In the web version, a print window opens instead of a save box. Allow pop-ups if it does not.

## Where it is
{{ui:DRAWING › DRAWING › EXPORT}}

{{show:dw.exportPdf}}
