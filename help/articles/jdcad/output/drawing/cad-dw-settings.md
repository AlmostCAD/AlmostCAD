---
program: jdcad
area: DRAWING
kind: command
commands: [dw.settings]
keywords: [drawing settings, precision, units, third angle, first angle, sheet size, ANSI B, scale form, fraction, feet and inches, portrait, landscape, orientation, arch d, arch e, arch e1, 36x48, 42x30, key plan, key plan single line, key plan double line]
related: [cad-guide-drawing-dimensions, cad-dw-dim, cad-dv-projected]
order: 230
---
# Document Settings

Document Settings sets the rules for the whole drawing: how dimensions read, how precise they are, which projection angle you use, and the paper size.

## How to use it
1. Click the **SHEET** label under the ribbon buttons (it has a small arrow) and choose **Document Settings**. Or double-click Document Settings in the browser.
2. Change what you need in the DOCUMENT SETTINGS box and click **OK**.

## Options
| Option | Choices |
| --- | --- |
| Dimension text | Bare numbers (structural), in suffix (sheet metal), Inch mark ", or Feet and inches (10'-4 1/2": inches below a foot). |
| Linear Precision | 1/2, 1/4, 1/8, 1/16, 1/32, 1/64 or 1/128. |
| Angular Precision | 0 up to 8 decimal places. |
| Scale form | Ratio (1:12) or Architectural (3/4" = 1'-0"). |
| Projection | Third angle (ANSI) or First angle. |
| Parts list lengths | 1/16, 1/32, 1/64 or 1/128 (as modelled). |
| Sheet size | ANSI A (11 x 8.5), B (17 x 11), C (22 x 17), D (34 x 22) or E (44 x 34), ARCH D (36 x 24), ARCH E1 (42 x 30) or ARCH E (48 x 36). |
| Orientation | Landscape, or Portrait (the sheet standing on end: ARCH E portrait is 36 x 48). |
| Key plan | Single line (the duct's center lines; boxes, units and risers keep their outlines) or Double line (the duct's outlines): how the title block's key plan draws the job's duct. It starts single line. |

## Tips
- Shop standard is ANSI B, third angle, 1/16.
- A dimension that has its own precision (set with [Edit](cmd:drawing.editItem)) keeps it. Right-click it and choose **Restore** to use the document's again.
- New drawings start from Preferences > Drawing: **Linear Dimension Precision** and **Angular Dimension Precision**.
- A new paper size or orientation refits the view to the sheet. Check your layout after you change it.
- A shop drawing made with [New Shop Drawing](cmd:drawing.newShop) starts with feet and inches and architectural scales.
- Switching to first angle renames the projected views to match. Titles you typed stay.

## Where it is
{{ui:DRAWING › DRAWING › SHEET}} (in the group's menu)

{{show:dw.settings}}
