---
program: jdcad
area: PRINT
kind: command
commands: [print.orient]
keywords: [orient, lay flat, rotate part, automatic orientation, least support]
related: [cad-guide-printing, cad-print-slice, cad-print-settings]
order: 30
---
# Orientation

Orientation turns the parts for printing. Automatic tries each part on its big flat faces and on the sides and corners of its box, and picks the way with the least support (or the lowest, or a balance of support, overhang, height and how much sits on the bed). Manual turns them about X, Y and Z.

## How to use it
1. Click **Orientation**, or right-click a part on the plate and pick **Orientation…**.
2. Pick **Automatic** or **Manual**. The parts turn on the bed while the dialog is open; Automatic says the support (in in³), the overhang (in in²) and the height (in inches, with mm beside it) of the best way, and the support of the next ones.
3. Click **OK** (one undo step). A turned part keeps its place, moved the least that keeps it inside the bed's edge margin; if it then overlaps another part, the plate is arranged, the parts kept as they are turned.

## Options
- **Type**: **Automatic** (the first choice) or **Manual**.
- **Optimize For** (Automatic): **Least Support**, **Lowest Height** or **Balanced**.
- **Turn X**, **Turn Y**, **Turn Z** (Manual): degrees, X then Y then Z, from the part as it is in the design; it then stands on the bed.

## When it refuses
- No parts on the plate: "No parts on this plate: Add Parts first".

## Where it is
{{ui:PRINT › SETUP › ORIENT}}

{{show:print.orient}}
