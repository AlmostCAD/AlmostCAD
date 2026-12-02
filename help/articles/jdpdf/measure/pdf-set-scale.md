---
program: jdpdf
area: MEASURE
kind: command
commands: [set-scale]
keywords: [page scale, drawing scale, 1/4 equals 1 foot, architectural scale, engineering scale]
related: [pdf-calibrate, pdf-scale-zone, pdf-guide-measuring]
order: 63
---
# Set Scale

Tells AlmostPDF what scale a sheet is drawn at, so measurements come out in real feet and inches.

## How to use it
1. Go to the sheet. Click **Set Scale** in the SCALE group on the MEASURE tab. The scale button in the status bar does the same. So does right-click on empty paper.
2. Pick a **Preset**, or type your own in **Custom** (paper length = real length, like 1/4" = 1'-0").
3. Check **Show lengths in** and **Round to**.
4. In **Apply to**, pick This page, Selected pages, All pages or a list of Pages.
5. Click **Set Scale**.

## Presets
| Group | Scales |
| --- | --- |
| Architectural | 1/16", 3/32", 1/8", 3/16", 1/4", 3/8", 1/2", 3/4", 1", 1 1/2", 3" and 6" = 1'-0" |
| Engineering | 1" = 10', 20', 30', 40', 50', 60' and 100' |
| Metric | 1:1, 1:5, 1:10, 1:20, 1:25, 1:50, 1:100, 1:200, 1:500 |
| Shop | Full size (1:1), Half size (1:2), 1:4, 1:8 |

## Tips
- Under the presets, **Found on this sheet** shows scale notes read from the sheet's own text. Click one to fill the fields.
- For metric, write the paper length as 1 and the real length like 50 (1 = 50).
- Leave **Re-measure the measurements already on these pages** ticked to bring measurements already drawn onto the new scale.
- The status bar shows "Scale 1/4" = 1'-0"", or "No scale - set scale" when there is none.
- If the sheet has several scales, use [Scale Zone](cmd:scale-zone). If the sheet has no scale note, use [Calibrate](cmd:calibrate).

## Where it is
{{ui:MEASURE › SCALE}}

{{show:set-scale}}
