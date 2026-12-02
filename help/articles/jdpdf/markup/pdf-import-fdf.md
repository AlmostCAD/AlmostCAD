---
program: jdpdf
area: MARKUP
kind: command
commands: [import-fdf]
keywords: [receive markups, bring in comments]
related: [pdf-export-fdf, pdf-guide-fdf-exchange]
order: 69
---
# Import Markups (FDF)

Brings the markups from an FDF file onto the pages of the file you are in.

## How to use it
1. Open the drawings the markups belong to.
2. Click **Import FDF** in the EXCHANGE group on the MARKUP tab.
3. Pick the .fdf file.
4. The imported markups are selected. A message says "Imported N markups from <file>". If some were left out, it adds "(S skipped)".

## Tips
- Markups land on the page numbers the FDF names. Make sure it is the same set, in the same page order.
- AlmostPDF's own markups come back exactly as they were. Markups from other PDF programs are turned into the nearest AlmostPDF markup: lines, polylines, polygons, clouds, rectangles, ellipses, pen strokes, highlights, strikeouts, text boxes, callouts, notes and measurements.
- Annotations with no match, such as another program's stamps, are skipped and counted.
- The whole import is one step. {{key:Ctrl+Z}} takes it all back.
- A file that is not an FDF is refused with "Not an FDF file".

## Where it is
{{ui:MARKUP › EXCHANGE}}
On the ribbon the button is labeled **Import FDF**.

{{show:import-fdf}}
