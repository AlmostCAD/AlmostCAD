---
program: jdcad
area: BUILDING
kind: guide
commands: [building.openSheet, building.lineUp, building.sheetShow, building.sheetSettings, building.removeSheet]
keywords: [trace over a sheet, architect's pdf, underlay, trace walls, plan under the walls, background drawing, open sheet, line up, sheet settings, opacity, sheet line snap, snap to the sheet, pdf under plan, trace an architect drawing, scale the sheet]
related: [cad-guide-building-draw, cad-building-opensheet, cad-building-lineup, cad-building-sheetshow, cad-building-sheetsettings, cad-building-removesheet, cad-guide-takeoff-lineup]
order: 171.6
---
# Trace over a sheet

When the architect gave you a PDF and no model, put the page with a level's plan under the plan and draw the walls over it. The walls you draw stand over the walls on the page.

## Put a page under a level's plan
1. Click the level in the browser's **Levels** folder, so its plan is on screen.
2. Click {{ui:BUILDING › DRAW › SHEET}} › **Open Sheet…** and pick the PDF.
3. The window **OPEN SHEET** shows the **File**. If the PDF has more than one page, pictures of the pages show: pick the page with this level's plan (double-click opens it).
4. Pick the **Scale** the page was drawn at, for example 1/8" = 1'-0". It starts at 1/8". If this level has a sheet already, it starts on that sheet's scale.
5. Click **Open**.

The page lies under the plan of that level only, and each level can have its own page. One page is kept inside the design, so the design opens with it when the PDF has moved. Opening another page of the same size on a level keeps where the first one was lined up. A PDF that cannot be read says "<file> could not be read as a PDF".

## Line it up
The page lies at the scale you picked, in the middle of the plan. It will not sit exactly on your walls yet, so click {{ui:BUILDING › DRAW › SHEET}} › **Line Up the Sheet** and show it two places that match.
1. Click a point on the sheet, for example a wall corner or the crossing of two grid lines. The hint says "Click a point on the sheet: a wall corner, a grid line crossing".
2. Click where that point belongs on the plan. A wall end, a wall face, a grid line or a grid crossing you drew snaps, else the point snaps to the design's grid step. The points on the sheet snap to the ends of its lines. Draw a grid line or two first, so there are points to click.
3. Click a second point on the sheet, away from the first.
4. Click where the second point belongs.

The sheet moves, turns and scales onto the two places. The message says "The sheet is lined up", with the new scale. Pick points far apart: the farther apart, the better the fit. If the result changes the scale a lot (about one and a half times or more) or turns the sheet more than 15 degrees, a window asks "Line it up anyway?". That is usually a mis-click: click **Cancel**. Esc stops with "Line up cancelled". One step in Undo.

## Draw over it
Draw with the walls tool as always ([Draw a building](help:cad-guide-building-draw)). While the sheet shows, the pointer also snaps to the sheet. This is the **sheet line snap**:
- Inside a wall drawn on the page (two parallel lines a few inches apart), it snaps to the middle of that wall.
- At the end of a drawn wall, it snaps to the end of the wall's middle line, and where two drawn walls meet, to their corner.
- Anywhere else it snaps to a line of the page, its end first.

The hint says "on the sheet's line", and the page's lines it took the point from show in orange. The sheet's snap comes after the wall ends, wall faces and grid lines, and before the grid step. Hold {{key:Alt}} to turn it off. The snap reads the lines drawn in the PDF.

## Show, fade and remove
- {{ui:BUILDING › DRAW › SHEET}} › **Show**: puts the sheet away and brings it back. It is a view setting: it comes back on when the design is opened. The browser's **Sheets** folder, under Levels, has a row for each level's sheet ("Level 1: <page>") with an eye, and a right-click menu.
- **Sheet Settings…** opens **SHEET**: the **Page** with a **Change** button (it opens the page picker), **Show**, and **Opacity**, from 10 to 100 percent, 60 to start. Drag the slider or type a number. **OK** keeps it as one step in Undo, **Cancel** puts it back.
- **Remove Sheet** takes the sheet out from under this level. Undo brings it back.

Line Up the Sheet, Show, Sheet Settings… and Remove Sheet are grayed out until this level has a sheet. The sheet shows in the plan only, not in 3D.

> Tip: when the page is lined up, draw the outside walls first along the outer lines on the page, then the partitions.

{{show:building.openSheet}}
