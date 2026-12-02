---
program: jdpdf
area: MEASURE
kind: guide
keywords: [viewport, detail scale, two scales on one sheet, enlarged plan, named scale, scale box]
related: [pdf-scale-zone, pdf-set-scale, pdf-guide-measuring]
order: 21
---
# Scale zones

A sheet often has more than one scale: the plan at 1/4" = 1'-0" and a detail or enlarged plan at 3/4" = 1'-0". A scale zone is a named box on the sheet with its own scale. Measure inside it and you get the right numbers.

## Make a zone
1. Set the page's own scale first with [Set Scale](cmd:set-scale) (the zone is for the exception).
2. Click **Zone** in the SCALE group on the MEASURE tab.
3. Drag a box round the detail. Take in the part you will measure.
4. In the **Scale Zone** box:
   - Type a **Name**, like "Detail 3" or "Enlarged plan". A zone must have a name.
   - Pick a **Preset**, or type the **Custom** scale, or click a scale AlmostPDF found on the sheet.
   - Set **Show lengths in** and **Round to**.
   - Tick **Re-measure the measurements already in the zone** if you measured it already.
5. Click **Set Scale**.

## What happens when you measure
- The zone shows as a dashed box with its name and scale while a measuring tool, Zone or Calibrate is picked.
- Each measurement uses the scale of the **innermost zone** round its **first point**. Outside every zone, it uses the page's scale.
- The measurement keeps that scale. Select it and Properties shows it under **Measurement**.
- Dimensions drawn with the [Dimension](cmd:dimension) tool follow the zone too.

> Warning: Start a measurement inside the zone. The scale is picked at the first point, so a run that starts outside the box and ends inside it uses the page's scale.

## Change or remove a zone
- With the Zone tool, click inside the zone. The box opens with a **Remove Zone** button.
- Or open the Measure panel (**Totals**). Under **Page scales** each page lists its zones. Click one to go to it and change it.
- Removing a zone does not change the measurements already made. They keep the scale they were measured at.

## Pages with only zones
A page may have no scale of its own, only zones. Then measuring outside a zone reads paper size.

## With other PDF programs
Zones are saved in the PDF as standard viewports, so other PDF programs read them as viewports. A file with several viewports opens here with the full-page one as the page scale and the rest as zones.

## Tips
- Resizing the paper with [Page Size](cmd:page-size) scales the zones with the page.
- Name zones by their sheet detail number so you know which is which in the totals.
