---
program: jdcad
area: DRAWING
kind: command
commands: [dw.changesTable]
keywords: [changes table, changes from the contract drawings, deviation table, deviations, submittal, rfi, table of changes, revisions from contract]
related: [cad-dw-changes, cad-dw-ctable, cad-dw-legend, cad-dw-piecelist]
order: 263
---
# Changes Table

Puts the changes from the contract drawings on the sheet as a table, titled CHANGES FROM THE CONTRACT DRAWINGS. Its rows are the changes [Changes from Contract](cmd:dw.changes) lists, numbered the same way, with the reasons typed there.

## How to use it
1. Open the shop drawing sheet in DRAWING.
2. Open the **TABLES** menu and click **Changes Table**. You can also click **Place Table** in the Changes from Contract panel.
3. Click on the sheet where the table's top-left corner goes.

A sheet that already has the table keeps it: the table is picked instead, and a note says it follows the list.

## What it shows
| Column | What it shows |
| --- | --- |
| NO. | The change's number, the same as in the list |
| ITEM | The duct line, box or air device |
| CHANGE | What changed, like "Resized from 16x12 to 20x12" |
| REASON | The reason typed in the list, when there is one |

The table follows the list. A reason typed, or a row marked a change or not, shows in the table at once. Reading fixes are left out. With no changes, the table has one row: "None". With no reading of the contract drawings kept with the takeoff, its one row says "No reading of the contract drawings is kept with this takeoff".

## Good to know
- The table needs the design's takeoff: open it in TAKEOFF first. Until then the command is grey.
- Placing the table is one step in Undo.
- Double-click the table to change its title in the **CHANGES TABLE** window. **Open the List** there opens Changes from Contract.
- The table prints in the PDF and goes out in the DXF like the other tables.

## Where it is
{{ui:DRAWING › DRAWING › TABLES}}, in the menu, and {{ui:DRAWING › DUCT › CHECK}}, in the menu.

{{show:dw.changesTable}}
