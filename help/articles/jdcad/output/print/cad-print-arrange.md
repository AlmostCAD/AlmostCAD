---
program: jdcad
area: PRINT
kind: command
commands: [print.arrange]
keywords: [pack, nest parts, plates, spacing, auto arrange]
related: [cad-guide-printing, cad-print-slice, cad-print-settings]
order: 50
---
# Arrange

Arrange packs the parts on the bed by their footprints (the outline of each part seen from above), a spacing apart and an edge margin from the bed's edge, turned in steps, on as many plates as they need.

## How to use it
1. Click **Arrange**. The parts move on the bed while the dialog is open, and the dialog says how many plates they take.
2. Click **OK**.

## Options
- **Spacing**: between parts, in inches (0.236 in, 6 mm).
- **Edge Margin**: from the bed's edge, in inches (0.197 in, 5 mm). Parts are never put nearer the edge than the brim or skirt reaches (Print Settings' ADHESION): with a 6 mm brim, the margin used is a little over 6 mm, and the status line says so.
- **Rotation Step**: **90°**, **45°** or **None**.
- **Arrange**: **Every Plate** or **This Plate**.

## When it refuses
- Spacing or Edge Margin outside 0 to 3.94 in (100 mm), or an edge margin that leaves no room on the bed, is refused.
- A part bigger than the bed is named in the dialog and stays on the plate shown, in the bed's middle, so Check and Slice say so: use Split for Bed.

## Where it is
{{ui:PRINT › SETUP › ARRANGE}}

{{show:print.arrange}}
