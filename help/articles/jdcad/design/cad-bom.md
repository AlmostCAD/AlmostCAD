---
program: jdcad
area: DESIGN
kind: command
commands: [bom]
keywords: [bill of materials, parts list, material list, hardware count, weights, quantities, csv, bill of material]
related: [cad-fab-check, cad-fab-package, cad-material, cad-guide-fab-bom]
order: 85
---
# Bill of Materials

Bill of Materials lists every part of the design with its quantity and weight: framing, duct, sheet metal, hardware and other bodies.

## How to use it
1. Click **Bill of Materials**. The BILL OF MATERIALS window opens.
2. Read the list. Click a row to select those bodies in the model.
3. Click **Export CSV...** to save it for a spreadsheet, or **Print / PDF...** to print it.
4. Click **Close** when you are done.

If there is nothing to list, AlmostCAD says "Nothing to list yet - model some parts, frames, duct or hardware first".

## The columns
| Column | What it shows |
| --- | --- |
| Item | The line number. |
| Qty | How many. |
| Description | What the part is. |
| Detail | Size and other facts. |
| Material | From the body's [Physical Material](cmd:material). |
| Wt ea (lb) | Weight of one. |
| Total (lb) | Weight of all of them. |

## Identical bodies on one line
Every body keeps a name of its own, so the second lug you copy is "LIFTING LUG (2)". The list still counts them together:
- Bodies whose names differ only by the " (2)", " (3)" after them, and that are the same shape (the same volume, surface area and size, the same hand: a mirror-image part is not the same) and the same material, are one line under the name without the number.
- A look-alike that is not the same shape (a longer lug, a left-hand one) keeps a line of its own under its own name.
- Bodies with the same **Part Number** (right-click a body › **Properties**) and material are one line, whatever their names and shapes. The Detail column says "P/N" and the number, and the CSV has a **Part number** column.

## Tips
- The list is grouped: framing, duct, sheet metal, hardware, and other bodies.
- Parts from [Insert McMaster-Carr Part](cmd:mcm.insert) are counted here too.
- Set a Physical Material on each body so the weights and materials are right.

## Where it is
{{ui:DESIGN › SOLID › INSPECT}}

{{show:bom}}
