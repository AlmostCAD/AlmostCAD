---
program: jdcad
area: DRAWING
kind: command
commands: [drawing.newShop]
keywords: [new shop drawing, shop drawing from takeoff, duct plan sheets, ductwork shop drawing, 36x48, 42x30, arch e, arch e1, title strip, sheet metal drawing, detailer style, split into sheets, match lines, quarter inch scale]
related: [cad-guide-shop-drawings-takeoff, cad-dv-plan, cad-dw-crop, cad-takeoff-openbacksheet, cad-drawing-titleblock]
order: 205
---
# New Shop Drawing

Turns the takeoff into shop drawing sheets: the duct double-line to scale over the plan's own walls, doors, grids and room names, on 36 x 48 or 42 x 30 paper with a title strip. A job too big for one sheet is cut into as many sheets as it takes, with match lines between them.

## How to use it
1. Build the takeoff in TAKEOFF ({{ui:TAKEOFF › BUILD › ENGINE › Build All}}). Only what is built is drawn.
2. Click **New Shop Drawing**. The NEW SHOP DRAWING window opens.
3. Pick the paper, the scale and the background (below). The two pictures on the right follow your choices: the first sheet with its title strip, and the whole job cut into its sheets, each with its number.
4. Type the job's fields: **Job title** (on several lines: owner, job name, city), **Drawing title**, **Job number**, **Drawing no.** (the first sheet's: the next ones count on, SD-101, SD-102) and **Drawn by**. **Plan label** is the title under the plan.
5. Click **OK**. AlmostCAD opens the drawing in DRAWING. The message says how many sheets it made and at what scale.

The window remembers your last paper, scale, background, drawing title, drawing number and initials.

## The choices
| Row | Choices |
| --- | --- |
| Sheet | **36 x 48 portrait, title strip along the bottom**, **42 x 30 landscape, title strip down the right**, or one of your drawing templates (its paper, title block and notes; it may ask for its own fill-ins). |
| Scale | 1/4" = 1'-0" (first), 1/8", 3/16", 3/8" or 1/2" = 1'-0". |
| Sheets | **As many as the job takes at the scale**, or **One sheet, the whole takeoff**. |
| Background | **The takeoff's sheet (its duct left out)**, **The background sheet** (when TAKEOFF has one), or **None**. |
| Show | Walls, Doors, Windows, Fixtures and furniture, Ceiling and other architecture, Grids, Room names. The background sheet adds Other words and Dimensions. |

## Good to know
- The drawing uses feet and inches (10'-4 1/2") and architectural scales.
- A sheet that shows the whole takeoff follows the takeoff as it grows. When the job is cut into sheets, each sheet keeps its own area.
- If the design has no takeoff, the message says "The design has no takeoff: open one in TAKEOFF (SHEETS > Open Takeoff), build it, then New Shop Drawing".
- If nothing is built yet, it says "Nothing of the takeoff is built yet: build it in TAKEOFF (BUILD > Build All), then New Shop Drawing".
- It is one step in Undo.

## Where it is
{{ui:TAKEOFF › BUILD › SEND}}, the File menu, and {{ui:DRAWING › DRAWING › SHEET}} (in the group's menu).

{{show:drawing.newShop}}
