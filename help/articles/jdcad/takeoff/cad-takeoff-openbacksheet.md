---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.openBackSheet, takeoff.lineUpBack, takeoff.backSheetShow, takeoff.removeBackSheet]
keywords: [background sheet, architect's plan, reflected ceiling plan, rcp, architectural background, ceiling grid, xref, underlay, second sheet, line up background]
related: [cad-guide-shop-drawings-takeoff, cad-drawing-newshop, cad-takeoff-lineup, cad-takeoff-opensheet]
order: 41
---
# Open Background Sheet

Puts a second sheet under the takeoff, most often the architect's reflected ceiling plan of the same area. A shop drawing's duct plan can then be drawn over it instead of over the engineer's plan: its walls, ceiling grid, lights, room names and ceiling heights.

## How to use it
1. Open a takeoff. Click **Open Background Sheet…** in the SHEET menu.
2. Pick the PDF. The OPEN BACKGROUND SHEET window opens.
3. Pick its page (a set shows them as pictures) and its scale. The scale starts at the takeoff's sheet's scale.
4. Click **Open**. One page is kept with the design.

The sheet lies over the takeoff's sheet, a little blue and seen through, so you can see both.
- When the two pages are the same paper size and scale, it lies where the takeoff's sheet does. A set's sheets most often share their layout, so it is usually right. The message says so.
- Otherwise its middle lies under the takeoff's middle. Line it up next.

## Line it up
1. Click **Line Up the Background Sheet**.
2. Click a point on the background sheet. Grid line crossings and wall corners are best.
3. Click where that point belongs, on the takeoff's sheet or the takeoff.
4. Click a second point on the background sheet, far from the first.
5. Click where the second point belongs.
6. The message says "The background sheet is lined up", with its scale.

If the result turns the sheet more than 15 degrees, a window asks "Line it up anyway?". Press {{key:Esc}} to stop. Lining up is one step in Undo.

## Show, hide or take it out
- **Background Sheet** in the DISPLAY menu (and the eye in the browser) shows or hides it.
- **Remove Background Sheet** takes it out of the design. A duct plan drawn over it goes back to the takeoff's sheet. Undo brings it back.
- The browser lists it under Sheets with "background" beside it. Its right-click menu has Line Up the Background Sheet, Hide, Open Background Sheet… and Remove Background Sheet.

## Use it on a drawing
In [New Shop Drawing](cmd:drawing.newShop), or in Edit View for a duct plan, set **Background** to **The background sheet**. Its heavy lines are read as walls, its other lines as ceiling and other architecture, and its words are kept. Dimensions are a group of their own you can turn off. The title block's words are left out.

## Where it is
{{ui:TAKEOFF › SHEETS › SHEET}} (in the group's menu)

{{show:takeoff.openBackSheet}}
