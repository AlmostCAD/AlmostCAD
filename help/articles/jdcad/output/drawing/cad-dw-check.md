---
program: jdcad
area: DRAWING
kind: command
commands: [dw.check, dw.nextProblem]
keywords: [shop drawing check, check the shop drawing, check the sheet, problems on the sheet, open end, no head, missing number, missing size, missing height, labels overlap, crowded label, volume damper, runout damper, branch damper, joint, gauge, lightest gauge, pressure class, ceiling, box cfm, schedule, next problem, qa, submittal, spec]
related: [cad-dw-showdisconnects, cad-takeoff-check, cad-guide-duct-labels, cad-takeoff-standards, cad-guide-fix-duct-on-sheet]
order: 73
---
# Shop Drawing Check

Checks the shop drawing on every sheet and lists what needs a look in the **SHOP DRAWING CHECK** panel over the sheet. A row takes you to its sheet and spot, picks what it is about and offers its fix.

The check reads the design's takeoff: open it in TAKEOFF first. Until then the CHECK buttons are grey.

## How to use it
1. Click **Shop Drawing Check**. The panel opens and the check runs on every sheet.
2. The line over the list gives the count, like "2 problems · 3 to check · 1 note". With nothing wrong it says "The shop drawing checks out".
3. Click a row. The sheet it is on opens, zoomed to the spot, and its duct or air device is picked, so TAKEOFF's PROPERTIES shows it. A label's row picks the label, ready to drag. A row with no spot, like "No gauge schedule yet", only shows its words and fix.
4. Under the list are the row's words and, when it has one, its fix button. Click the fix, or change it yourself.
5. Click the row again to let it go. **Next Problem** steps to the next one, skipping the gray notes while anything else is left. **Previous Problem** is in the CHECK menu.

## What it checks
| Check | What it looks for |
| --- | --- |
| TAKEOFF's checks | Connections, the ceiling and the structure, duct lines crashing, air flow, and boxes and air devices against the schedules, as [Check Now](cmd:takeoff.check) does. Only the checks left on in Takeoff Standards run. |
| Open ends | An end that is open, with no cap. A capped end is labelled HEAD. An end open on purpose, or a riser standing alone open below, is a note. |
| Numbers | A piece no duct plan shows, so it has no number; a plan with its labels off; a number you hid |
| Sizes and heights | A duct piece with no size, or with no top (T=) or bottom (B=) |
| Labels | A label with no clear spot, and two labels on top of each other |
| Runout dampers | A runout with no volume damper, when the drawings' notes or the job's spec ([Read Spec](cmd:dw.readSpec)) call for one in every runout |
| Branch dampers | A duct line tapped off a larger duct with no volume damper in it, when the job's spec calls for one at every branch take-off. A box's inlet line is not listed. |
| Joints | A straight longer than the shop's joint in Takeoff Standards |
| Gauges | A piece thinner than your shop's gauge schedule wants for its pressure class, or than the job's spec allows (its lightest gauge, or its gauge by duct width) |

Errors have the red mark, things to check the yellow, notes the gray. The checks that found nothing are listed last, with the green check.

## The fixes
- **Cap It**: an end cap on the open end.
- **Add a Volume Damper**: a damper in the runout. For a branch, a damper a foot into the branch from its take-off, or in the middle of its first straight when that is shorter than 2 feet.
- **Use the Schedule's ... cfm**: the box takes its schedule's air.
- **Make It ... ga**: the piece is made in the schedule's gauge. Pieces that take their duct line's gauge are one row for the line, and the fix makes the whole line the thickest gauge its pieces need.
- **Turn Labels On** and **Show It**: the plan's labels, or a hidden number, back on.
- **Move It**: the label is picked so you can drag it clear.
- **Set It Up**: opens Takeoff Standards for the gauge schedule.

Each fix but Set It Up is one step in Undo, and the list is checked again after it.

## Gauges and pressure classes
- Each duct's pressure class comes from the sheet's DUCT CONSTRUCTION AND LEAKAGE CLASSES table, its PRESSURE CLASS column. With no table, supply is 2" W.C. upstream of the VAV boxes and 1" W.C. downstream, when the job has boxes. Supply with no boxes, return, exhaust, outside air and transfer air are 1" W.C.
- A duct whose system has no row in the table is not checked.
- Your shop's gauge by duct width for each class is set in [Takeoff Standards…](cmd:takeoff.standards), under **Gauge by duct width (Shop Drawing Check)**. Until it is set, and the job's spec gives no gauge, the list has the note "No gauge schedule yet".
- The job's spec, once read with [Read Spec](cmd:dw.readSpec), can add a lightest gauge for any duct and a gauge by duct width. A piece is held to the heaviest of your schedule and the spec's, and the row says which one wants it.
- Straights, risers, elbows, transitions, offsets, tees and end caps are checked. A duct wider than the last width typed is held to the last gauge.
- A piece with no gauge of its own is the standard 24 ga. Duct of another material than galvanized is not checked.

## Good to know
- While the panel is open, a red ring marks each error and a yellow ring each thing to check on the sheet you are looking at. Notes get no ring. The picked one is heavier. The rings are never printed.
- While the panel is open, the check runs again by itself after an edit. **Check Again** runs it now.
- With more than one sheet, a row ends with its sheet's number.

## Where it is
{{ui:DRAWING › DUCT › CHECK}}

{{show:dw.check}}
