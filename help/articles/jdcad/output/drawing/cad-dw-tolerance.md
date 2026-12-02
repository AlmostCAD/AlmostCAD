---
program: jdcad
area: DRAWING
kind: command
commands: [dw.tolerance]
keywords: [tolerance, plus minus, deviation, limits, basic dimension, reference dimension, fits, H7/g6, RC5, limits and fits, precision]
related: [cad-guide-shop-symbols, cad-dw-dim, cad-dw-settings]
order: 164
---
# Tolerance

Tolerance puts a tolerance on the dimensions you pick: plus and minus, limits, a basic or reference dimension, or a hole or shaft fit.

## How to use it
1. Pick one or more dimensions (lengths, diameters, radii, angles, ordinates or arc lengths), or start the command and click one.
2. Open the **DIMENSIONS** menu and click **Tolerance**.
3. Pick the **Tolerance** kind and fill in its values. The dimensions show the change while the dialog is open.
4. Click **OK**.

## Types
| Type | What the dimension shows |
| --- | --- |
| Document | The drawing's default from **Document Settings**. |
| None | No tolerance, even when the drawing has a default. |
| Symmetric | The size, then ± the **Tolerance (±)** value: 6 ±.005. |
| Deviation | The size with its **Upper** and **Lower** stacked after it: +.005 over -.002. |
| Limits | The largest and smallest sizes stacked in place of the size. |
| Basic | The size in a box. |
| Reference | The size in parentheses. |
| Fits | A fit class worked out for the size: see below. |

**Precision** sets the decimal places of the tolerance (.X to .XXXXX). Starts at three.

## Fits
- **Fit** offers the hole-basis and shaft-basis fits (H7/g6, H7/p6, G7/h6 ...) and the inch classes RC1-RC9, LC1-LC11, LT1-LT6, LN1-LN3 and FN1-FN5 (RC9, LC10, LC11 and FN1 by the inch tables' own limits; FN3 starts above .945").
- **Fit Member**: **Hole** for an inside size, **Shaft** for an outside one.
- A class the fits data has not is refused (through AI control too): the letters are c d e f g h js k m n p r s t u x (capitals for a hole), the grades 4 to 13. H7/q6 is refused: there is no q.
- **Fit Shows**: **Class only (H7)**, **Class with deviations** or **Limits with class**.
- The numbers come from the fits data file (ISO 286, up to 500 mm, 19.69 in). An inch class is worked out from the hole and shaft classes it is made of, so it can differ from a printed inch fits table by its rounding: check a critical fit against the table.
- A size outside the table, or a class the table does not have, is refused with the reason.

## Good to know
- **Edit** on a dimension has the same **Tolerance** rows.
- The drawing's default for new and old dimensions is in **Document Settings** (Tolerance).
- The PDF and the DXF carry the tolerance: in the DXF each stacked value is its own line of text.

## Where it is
{{ui:DRAWING › DRAWING › DIMENSIONS}}, in the menu

{{show:dw.tolerance}}
