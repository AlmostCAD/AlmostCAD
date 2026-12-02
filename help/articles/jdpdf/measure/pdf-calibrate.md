---
program: jdpdf
area: MEASURE
kind: command
commands: [calibrate]
keywords: [set scale from known distance, known dimension, scale a scan, unknown scale, calibrate scale]
related: [pdf-set-scale, pdf-guide-measuring, pdf-snap]
order: 61
---
# Calibrate

Sets the page's scale from one distance you know, like a dimension string or a grid spacing.

## How to use it
1. Pick **Calibrate** in the SCALE group on the MEASURE tab.
2. Click the two ends of a distance you know the real length of. Bring the line close to level or plumb and it turns red (level) or green (plumb), a dashed line of that color runs on to the edge of the page in sight, and a Horizontal or Vertical symbol shows beside it. Click and it is exact. The length on paper ("0.000 in on paper") shows on a dimension beside the line, and the angle on an arc. Hold {{key:Shift}} to lock 45-degree steps (the guide shows at 0, 90, 180 and 270). Hold {{key:Alt}} to turn snapping and the pull to level or plumb off for the pick.
3. The **Calibrate** box says "The two points you picked are ... apart on paper. How long is that distance in real life?".
4. Type the **Real distance**, like 20'-0" or 6100mm.
5. Choose the units to show lengths in, and **Round to**.
6. In **Apply to**, pick This page, Selected pages, All pages or a list of Pages.
7. Click **Set Scale**.

## Tips
- Use it on scans and on sheets with no scale note, or when the printed scale is wrong.
- Pick the longest known dimension you can. A long distance gives a more exact scale.
- Leave **Re-measure the measurements already on these pages** ticked to fix measurements made before.
- Snap helps pick exact line ends. See [Snap to Drawing](cmd:snap).

## Where it is
{{ui:MEASURE › SCALE}}

{{show:calibrate}}
