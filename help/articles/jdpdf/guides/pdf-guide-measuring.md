---
program: jdpdf
area: MEASURE
kind: guide
keywords: [takeoff, measure, scale, calibrate, quantity, length, area, count, snap]
related: [pdf-set-scale, pdf-calibrate, pdf-scale-zone, pdf-measure-list, pdf-guide-scale-zones, pdf-troubleshoot-measure]
order: 20
---
# Measuring to scale

AlmostPDF measures on the sheet in real feet and inches. You tell it the sheet's scale, then measure lengths, runs, areas and counts. The MEASURE tab holds the tools.

## 1. Set the scale
Do this first. A page with no scale measures paper inches, and the status bar warns about it.

**If the sheet has a scale note**
1. Click **Set Scale** (MEASURE › SCALE).
2. Under **Found on this sheet** click the note AlmostPDF read from the sheet. Or pick a **Preset** (for example 1/4" = 1'-0"). Or type a **Custom** scale.
3. In **Apply to**, pick This page, Selected pages or All pages.
4. Click **Set Scale**.

**If you know one dimension**
1. Click **Calibrate**.
2. Click the two ends of a known distance. A dimension string works well.
3. Type the **Real distance**, like 20'-0".
4. Click **Set Scale**.

The status bar shows the page's scale. Click it to change it. If a sheet has details at other scales, use [scale zones](help:pdf-guide-scale-zones).

## 2. Check Snap
Snap is on until you turn it off. The **Snap** button looks pressed while it is on. Points then jump to the ends and lines of the drawing, if it is a line drawing. Click **Snap** to turn it off or on again. Hold {{key:Alt}} to pick freely. See [Snap to Drawing](cmd:snap).

## 3. Measure
| Tool | Key | Use it for |
| --- | --- | --- |
| [Length](cmd:m-length) | M | A straight distance. Click two points. |
| [Polylength](cmd:m-polylength) | Shift+M | A run that bends. Click each point, double-click or Enter to end. |
| [Area](cmd:m-area) | Shift+A | A closed shape. Gives area and perimeter. |
| [Count](cmd:m-count) | K | Items. Click each one, Enter or Esc to end. |

Hold {{key:Shift}} for 45-degree steps, and watch for the red (level) and green (plumb) guide. The value shows beside the pointer as you go.

## 4. Name what you measure
Select a measurement and type a **Subject** in the Properties panel, for example "24x12 SA" or "VAV-1". Or use a Subject-ready tool from the [Tool Sets](help:pdf-guide-tool-chest). Totals add up by subject, so give each size or item its own.

To change the units shown for one measurement, use **Units** and **Rounding** in Properties.

## 5. Read the totals
1. Click **Totals** ([Measurements](cmd:measure-list)). The Measure panel opens.
2. Pick **All pages** or **This page**, and the units (ft-in, ft, in, m, mm).
3. Each line is one subject with its total: a length, an area with its perimeter, or a count ("12 ea"). Click a line to list its measurements. Click one to go to it.

## 6. Send them out
- **CSV** ([Export Markups (CSV)](cmd:export-csv)): every markup as a spreadsheet.
- **Takeoff** ([Export Takeoff (JSON)](cmd:export-takeoff)): your measurements and the totals, in inches.

## If you change the scale later
When you set a new scale on a page, tick **Re-measure the measurements already on these pages** and the old measurements are recalculated. A measurement made inside a scale zone keeps the zone's scale.

## Tips
- Dimensions ([Dimension](cmd:dimension)) show a length on the sheet but are not in the totals.
- Resizing the paper ([Page Size](cmd:page-size)) changes the page scale for you, so measuring stays right.
- Wrong numbers? See [Measurements look wrong](help:pdf-troubleshoot-measure).
