---
program: jdcad
area: DRAWING
kind: command
commands: [dw.hangerSchedule]
keywords: [hanger schedule, hanger table, support schedule, hanger sizes, rod sizes, trapeze sizes, smacna hanger notes, hanger spacing table]
related: [cad-guide-takeoff-hangers, cad-dw-hangersshow, cad-dw-ctable, cad-dw-piecelist, cad-takeoff-layouthangers]
order: 265
---
# Hanger Schedule

Puts the takeoff's hangers on the sheet as a table, titled HANGER SCHEDULE: a row for each kind of hanger (its rod, its strut, band or strap, and its spacing) with the duct sizes it holds, and the rules as the note under it.

## How to use it
1. Lay out the hangers first: [Lay Out Hangers](cmd:dw.layoutHangers), here or in TAKEOFF.
2. Open the **TABLES** menu and click **Hanger Schedule**. It is also in the {{ui:DRAWING › DUCT › HANGERS}} menu.
3. Click on the sheet where the table's top-left corner goes.

A sheet that already has the schedule keeps it: the table is picked instead, and a message says it follows the hangers. With no hangers laid out, the message is "Lay out the hangers first: TAKEOFF > MODIFY > Lay Out Hangers (or DUCT > HANGERS here)".

## What it shows
| Column | What it shows |
| --- | --- |
| DUCT | The duct sizes the row holds, from the smallest to the biggest: rectangular and flat oval by the long side, like RECTANGULAR 10" TO 16" (LONG SIDE), round by the diameter, like ROUND 8" TO 10" DIA |
| HANGER | TRAPEZE, BAND or STRAP |
| ROD | The rod, like (2) 1/4" ROD |
| TRAPEZE, BAND OR STRAP | The strut or angle, the band, or the straps |
| SPACING | The most the hangers are apart, like 8'-0" MAX |
| QTY | How many |

The note under it says the hangers are per SMACNA's HVAC Duct Construction Standards, 4th edition (2020): within 2'-0" of each elbow and 4'-0" of each branch, sized by your hanger tables, the rods' stand-off and flex duct supported every 4'-0". When the job's spec spacing is tighter than the shop's, the note adds "HANGER SPACING PER SPECIFICATION SECTION" and the spec's section. A row past your hanger tables has a star, and the note says it is sized by special analysis.

The table follows the hangers. Lay them out again, or change the spacing, and the table changes with them.

## Good to know
- The table needs the design's takeoff. Until then the command is grey.
- Placing the table is one step in Undo.
- Double-click the table to change its title in the **HANGER SCHEDULE** window.
- The table prints in the PDF and goes out in the DXF like the other tables.

## Where it is
{{ui:DRAWING › DRAWING › TABLES}}, in the menu, and {{ui:DRAWING › DUCT › HANGERS}}, in the menu.

{{show:dw.hangerSchedule}}
