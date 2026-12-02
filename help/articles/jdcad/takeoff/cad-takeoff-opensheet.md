---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.openSheet]
keywords: [open pdf, plan underlay, drawing under takeoff, background sheet, import pdf, mechanical plan]
related: [cad-guide-takeoff-open, cad-takeoff-lineup, cad-takeoff-sheetshow]
order: 30
---
# Open Sheet…

Puts the plan the takeoff was read from (a PDF) under the takeoff, so the duct you build stands over the duct that was drawn.

## How to use it
1. Click **Open Sheet…** and pick the PDF.
2. The window **OPEN SHEET** shows the file name.
3. If the PDF has more than one page, pick the page with the plan. Pictures of the pages show. Double-click a page to open it. If the takeoff knows its own page, that page is already picked.
4. If the takeoff does not know the scale, pick one from the **Scale** list. If it does, the **Scale** list starts on the takeoff's own scale. A scale that is not in the list shows as "From the takeoff" with the scale.
5. Click **Open**.

## Options
| Option | What it does |
| --- | --- |
| Page | The page with the plan. Only one page is kept with the design. |
| Scale | 1/16", 3/32", 1/8", 3/16", 1/4", 3/8", 1/2", 3/4", 1", 1 1/2" or 3" = 1'-0". Starts at 1/8" when the takeoff does not say. |

## Tips
- If the sheet does not sit right under the takeoff, use [Line Up the Sheet](cmd:takeoff.lineUp).
- Open the sheet that matches the takeoff. The window already has the takeoff's own page picked, and names the sheet it was read from.
- Hide the sheet when it is in your way with [Sheet](cmd:takeoff.sheetShow).

## Where it is
{{ui:TAKEOFF › SHEETS › SHEET}}

{{show:takeoff.openSheet}}
