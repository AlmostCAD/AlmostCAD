---
program: jdcad
area: BUILDING
kind: command
commands: [building.openSheet]
keywords: [architect pdf, underlay, trace, open pdf, drawing under plan]
related: [cad-guide-building-sheet, cad-building-lineup]
order: 205
---
# Open Sheet…

Puts a page of the architect's drawings (a PDF) under this level's plan, so the walls you draw stand over the walls drawn.

## How to use it
1. Click the level in the browser's **Levels** folder, so its plan is on screen.
2. Click {{ui:BUILDING › DRAW › SHEET}} › **Open Sheet…** and pick the PDF.
3. In the window **OPEN SHEET**, pick the page with the plan if the PDF has more than one (double-click opens it), and pick the **Scale** (1/8" = 1'-0" to start).
4. Click **Open**.

One page is kept with the design, for each level. Opening another page on a level replaces its sheet. If the page does not sit right under your walls, use [Line Up the Sheet](cmd:building.lineUp). See [Trace over a sheet](help:cad-guide-building-sheet).

## Where it is
{{ui:BUILDING › DRAW › SHEET}}

{{show:building.openSheet}}
