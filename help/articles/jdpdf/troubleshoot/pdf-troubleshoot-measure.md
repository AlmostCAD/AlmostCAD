---
program: jdpdf
area: MEASURE
kind: troubleshoot
keywords: [wrong length, wrong scale, measurement off, no scale, paper size, snap not working, cannot snap]
related: [pdf-guide-measuring, pdf-set-scale, pdf-calibrate, pdf-scale-zone]
order: 91
---
# Measurements look wrong

## The numbers are tiny, or read like paper inches
The page has no scale. The status bar at the bottom says "No scale - set scale". Click it, or click **Set Scale** on the MEASURE tab, and pick the sheet's scale. Tick **Re-measure the measurements already on these pages**.

## The numbers are the wrong size
1. Check the status bar for the page's scale against the sheet's own scale note.
2. If the sheet was printed to PDF at a different size from the original (shrunk to fit), the scale note is wrong. Use [Calibrate](cmd:calibrate) on a dimension you know.
3. If the sheet has a detail at a different scale, make a [scale zone](help:pdf-guide-scale-zones) round it.

## A measurement inside a detail is wrong
The measurement takes the scale of the zone round its **first point**. Start it inside the zone. To fix an existing one, select it and click **Use page scale** or set a zone and re-measure.

## One page is right and the next is wrong
Scales are set per page. Set the scale again with **Apply to** All pages or Pages…

## Snap does not catch the drawing
- Make sure **Snap** (MEASURE › SCALE) is on.
- Snap reads the lines in the PDF. A scanned sheet or a picture has none. Calibrate and pick points by eye.
- You may be holding {{key:Alt}}, which turns snapping off.

## Totals do not add up as expected
Totals group by markup kind and **Subject**. Two measurements with different subjects are on different lines. Select them and give them the same Subject in Properties.
Dimensions made with the Dimension tool are not in the totals.

## Find Text, Select Text or Highlight Text do nothing
Those need real text in the PDF. A scanned sheet is a picture. Use the Highlighter or a rectangle instead.
