---
program: jdcad
area: CUT
kind: command
commands: [cut.nest]
keywords: [nesting, true shape, utilization, sheet layout, part gap, edge margin, rotation step, parts in holes, common line]
related: [cad-guide-cut-nesting, cad-cut-renest, cad-cut-stock, cad-cut-addparts]
order: 30
---
# Nest

Nest lays the parts on sheets by their true shape: one nest for each material and thickness, every part a part gap from the next and an edge margin from the sheet's edge.

## How to use it
1. Click {{ui:CUT > NEST > NEST > Nest}}.
2. Set the options. A quick preview of every nest is drawn while the dialog is open, and drawn again when you change an option.
3. Click **OK**. It nests for the full time limit and keeps the best of its tries. The toast says how many nests and sheets, and how many parts were left over.

## Options
| Option | What it does |
| --- | --- |
| Machine | The table the nest is cut on: the plasma table (5' x 10') or the laser table (5' x 20', not set up yet). Only sheets its table holds are used. |
| Sheets | Every size in the stock library, or one size only. |
| Remnants First | Use the remnants of the material and thickness before new stock. On at the start. Off: new stock only. The remnants are used only when the Stock Library has no sheet or coil of that material and thickness. |
| Part Gap | The space between parts, 1/16 in to 4 in. Starts at 0.25 in. |
| Edge Margin | The space between a part and the sheet's edge. Starts at 0.125 in. |
| Rotation Step | How far a part with Rotation **Free** may turn: 90°, 45°, 30° or 15°. Starts at 90°. |
| Parts in Holes | Small parts may go inside the holes of bigger ones. On at the start. |
| Time Limit (s) | How long it tries, 1 to 120 seconds. Starts at 4. |
| Tries | How many orders of the parts it tries, 1 to 100. Starts at 12. |

Parts never share a cut line: common-line cutting is off.

## What you see
- The nest picture: a row for each material and thickness, its sheets side by side, each sheet named with its utilization.
- The **NEST** panel: the machine, the sheets, the parts placed and left over, the utilization, and each sheet's row (click one to bring it into view).
- The browser: **Nests**, each with its sheets.

A nest is kept with the design; the settings are kept too. A part whose outline cannot be worked out is left out and said in the panel.
