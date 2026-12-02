---
program: takeoff
area: READ
kind: command
commands: [plan]
keywords: [read a duct plan, duct plan, no plan view read, nothing found, mark the plan, set the scale, calibrate, scale not read, text drawn as lines, shx, ocr, one sheet, combined sheet, plan schedules and details, viewport, box the plan]
related: [tk-reread, tk-guide-reading, tk-guide-ocr, tk-troubleshoot-reading]
order: 25
---
# Read a Duct Plan

Reads a plan that AlmostTakeoff did not read on its own. You drag a box around the plan on the sheet and pick its scale. What is inside the box is then read as one duct plan at that scale.

Use it when **Found on the plans** says "no plan view read", or when a plan was read at the wrong scale.

## How to use it
1. Open the drawing set.
2. Click **Duct Plan** in the READ group. You can also right-click a sheet in the sheet list and pick **Read a Duct Plan…**, or right-click on the sheet and pick **Read a Duct Plan Here…**. When nothing was read on the plans, the **Read a Duct Plan…** button under **Found on the plans** does the same thing.
3. Drag a box around the plan's drawing. Leave out the title block, the schedules and the details.
4. In the box that opens, type a **Name** for the plan and pick its **Scale**.
5. Click **Read It**. The set is read again. The plan's air devices, duct runs, VAV boxes and rooms show under **Found on the plans**.

## The box
| Field | What it holds |
| --- | --- |
| Name | What the takeoff calls this plan. It starts at the title of a plan read inside the box, or at the sheet's title. |
| Scale | The scale the plan is drawn at, from 1/16" = 1'-0" to 1/2" = 1'-0". It starts at the scale read inside the box, or 1/8" = 1'-0". |

## Change it or take it off
- Right-click inside the box on the sheet and pick **Change "…"…** to give it another name or scale. Click **Read It Again**.
- Pick **Stop Reading "…"** to take it off. The sheet is then read the way AlmostTakeoff reads it on its own.
- A sheet's right-click menu in the sheet list has **Stop Reading "…"** too.

## Good to know
- The plan you mark is kept with your review of the set. Read Again and the next time you open the set read it the same way.
- A plan AlmostTakeoff read inside your box is replaced by yours, so the same plan is never counted twice.
- The box shows on the sheet as a dashed outline with the plan's name and scale over it.
- If the duct sizes written on the plan say it is drawn at another scale, the plan is read at that scale and a note says so. Check the scale against a dimension you know.
- The sheet's row in the sheet list says why a plan was not read, when you point at it.
- Press **Esc**, or right-click, to stop drawing the box.

## Where it is
{{ui:READ › Duct Plan}}, a sheet's right-click menu in the sheet list, and the right-click menu on the sheet

{{show:plan}}
