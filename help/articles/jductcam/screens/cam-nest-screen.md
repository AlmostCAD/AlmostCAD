---
program: jductcam
area: Nest
kind: reference
commands: []
keywords: [nest tab, sheets, utilization, separation cut, coil, layout, parts, sheet card, re-nest auto, machine, stock, sheet stats, grid, snap, print map, stale]
related: [cam-nest-tools, cam-nest-manual-layout, cam-nesting, cam-cut-order, cam-piece-label, cam-nest-extras]
order: 40
summary: The Nest tab: the header, the sheet cards, the tool column and the right-hand panel.
---
# The Nest screen

The Nest tab shows how the job's pieces lie on the coil, sheet by sheet.

## The header

| Part | What it shows |
| --- | --- |
| Title | "NEST — 60" COIL · JOB" and your job number. The coil width is the one in Shop Standards. |
| STALE — LAST GOOD RUN | Shows when the engine refused the job. The sheets are from the last run that worked. Fix the item that fails on the Takeoff tab. |
| MACHINE | Which machine the job is cut on. The default is the Shop Standards machine. A machine file can change the program words, the stock, the margins, the part gap, lead-ins and kerf. |
| Stock | Shows when the machine has more than one stock: its coil, a fixed sheet, or sheets cut on a coil line. |
| Zoom | −, the percent (back to full width), + and FIT. {{key:Ctrl}} with the mouse wheel also zooms. |
| SHEET n OF N | Steps through the sheets. {{key:Page Up}} and {{key:Page Down}} do the same on the sheet. |
| UNDO / REDO | Undo or redo a hand change on the layout. |
| CUT ORDER, GRID, SNAP | Show the pierce order and torch travel, show a 1" grid, snap to the grid instead of 1/16". |
| CLEAR DIMS | Shows when you have placed dimensions. It removes them. |
| PRINT MAP | Prints the sheets. |
| RE-NEST AUTO | Shows only when you have changed the layout by hand. It throws your layout away and nests again. |

Under the header a line of sheet chips shows each sheet with its utilization, and a JOB chip for the whole job.

## The sheets

Each sheet card is titled with the sheet number and the program, such as "SHEET 1 — 5001-001.CNC". Parts are outlined with their item id, and L1 or L2 on a two-piece duct. Dashed lines are bends. A red line is the separation cut. A sheet cut from a saved remnant is tagged REM.

## The information line

The line under the header changes with the tool you picked. If the engine reports a problem, such as a piece that does not fit, the line shows it with a warning mark. It also says when items were left out of the nest.

## The right-hand panel

| Section | What it holds |
| --- | --- |
| SELECTION | ROTATE 90°, MIRROR, ALIGN LEFT, ALIGN TOP and SEND TO another sheet. Arrow keys nudge 1/16", Shift+arrow 1", R rotates, Esc clears. |
| SHEET n — STATS | UTILIZATION, SCRAP, PARTS, PIERCES, CUT LENGTH and EST TIME. |
| CUTTING OPTIONS | **Kerf display**, **Common-line cutting** and **Coil-edge (mill edge)**. They show what the sheet could save or draw. They do not rewrite your program. |
| TORCH SIMULATION | SIMULATE or PAUSE, at 1×, 10× or 50×. |
| CUT ORDER | The sheet's parts in order. See [The cut order](help:cam-cut-order). |
| FILLER SUGGESTIONS, OVERSIZE PIECES, FILLER PARTS, REMNANTS | See [Fillers, oversize pieces and remnants](help:cam-nest-extras). |

## Reading the numbers

- The sheet width is the coil width. The length runs left to right.
- Utilization is the area of the parts divided by the area of the coil used, up to the separation cut.
- A new sheet starts when a piece will not fit the coil or the table length. A change of gauge or material also starts a new sheet.

## Tips

- The nest updates as you change the Takeoff tab. See [Nesting on the coil](help:cam-nesting).
- To change a piece, click the **ITEM** tool and click the part. It jumps back to that item.
- With no items the sheets are empty and the tools are off.
