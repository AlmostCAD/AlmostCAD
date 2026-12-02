---
program: jdcad
area: DRAWING
kind: command
commands: [dw.pieceList]
keywords: [piece list, piece schedule, list of pieces, cut list, numbered pieces, item list, fabrication list, sheet pieces]
related: [cad-guide-duct-labels, cad-dw-renumber, cad-dw-ctable, cad-dw-legend]
order: 262
---
# Piece List

Puts a list of the sheet's numbered pieces on the sheet, number by number: what each piece is, its size and its length.

## How to use it
1. Open the shop drawing sheet in DRAWING.
2. Open the **TABLES** menu and click **Piece List**.
3. Click on the sheet where the list's top-left corner goes.

A sheet with no numbered pieces says "This sheet has no numbered pieces: it needs a duct plan of the takeoff with its labels on".

## What it lists
| Column | What it shows |
| --- | --- |
| NO. | The piece's number on this sheet, the same one the duct plan rings and AlmostCAM gets. |
| ITEM | STRAIGHT, ELBOW, TRANSITION, OFFSET, TEE, END CAP, TAP, COLLAR, or a damper's word. A fitting's TU / TD, FT / CL or 4"R comes after it. |
| SIZE | The size, or both sizes of a piece that changes size. |
| LENGTH | A straight's or a fitting's length, when it has one. |

A column holds 40 pieces, then the list goes on in another column beside it, with the columns as even as they come. A sheet of 63 pieces gets two columns of 32.

## Good to know
- Double-click the list to change its title or **Rows in a column** (5 to 200).
- The list follows the takeoff. A piece you add in TAKEOFF joins it, and one you delete leaves it.
- Bought dampers, flex, boxes and air devices have no number, so they are not listed.

## Where it is
{{ui:DRAWING › DRAWING › TABLES}}, in the menu.

{{show:dw.pieceList}}
