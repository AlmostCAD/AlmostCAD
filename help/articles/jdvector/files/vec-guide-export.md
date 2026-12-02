---
id: vec-guide-export
title: Export SVG, DXF, PDF and PNG
program: jdvector
area: File menu
kind: guide
commands: [file.exportSvg, file.exportDxf, file.exportPdf, file.exportPng]
keywords: [export, svg, dxf, pdf, png, artboard, resolution, pixels per inch, background, transparent, send to table, hand off]
related: [vec-guide-dxf, vec-guide-files, vec-troubleshoot-plasma-gaps]
order: 42
summary: Write the drawing as an SVG, DXF, PDF or PNG file, and what each one asks.
---
# Export SVG, DXF, PDF and PNG

Export is in {{ui:File › Export}}. An export is not a Save: the drawing stays as it was, still the same file. When it is done a toast says "(kind) saved: " and the path, for example "DXF drawing saved: C:\Jobs\bracket.dxf". If it fails it says "Export failed: " and the reason.

Hidden layers and hidden objects are never exported. With more than one artboard each export asks **Artboard** and writes only the objects that touch it. Its bottom-left corner is where the drawing starts (0, 0). A second artboard's name is added to the file name.

## Export SVG…
[Export SVG…](cmd:file.exportSvg). With one artboard it goes straight to the Save box.

## Export DXF…
[Export DXF…](cmd:file.exportDxf). The file for the plasma table. See [DXF files for the plasma table](help:vec-guide-dxf) for the file types and accuracy. A short **DXF REPORT** shows what was written.

## Export PDF…
[Export PDF…](cmd:file.exportPdf). One page, the size of the artboard, in points (72 to the inch). A PDF is a picture of the drawing. PDF has no arcs, so each arc is cut into short curves (the error is far under a thousandth). For the machine, use the DXF. A page over 200 inches on a side is written anyway, and a message says some PDF readers cannot show pages that large.

## Export PNG…
[Export PNG…](cmd:file.exportPng). **EXPORT PNG** asks:
- **Resolution:** 72 pixels per inch (screen), 150 (draft print), 300 (print) or **Custom** (1 to 2,400). It starts on the largest of the three that can be made for your artboard, and says how many pixels the picture will have.
- **Background:** **Transparent** or **White**.

A picture can be at most 16,384 pixels on a side and 100 million pixels in all. If yours would be bigger, the window says so and asks for a lower resolution.

> Tip: Your choices in the DXF and PNG windows are remembered for next time.
