---
program: jdcad
area: DRAWING
kind: command
commands: [dw.legend]
keywords: [label legend, legend, abbreviations, what labels mean, t= b= meaning, tu td, ft cl, head, vd, symbols legend, key to labels]
related: [cad-guide-duct-labels, cad-dw-labelstyle, cad-dw-ctable, cad-dw-piecelist]
order: 261
---
# Label Legend

Puts a legend on the sheet that says what the duct labels' words mean.

## How to use it
1. Open the shop drawing in DRAWING.
2. Open the **TABLES** menu and click **Label Legend**.
3. Click on the sheet where the legend's top-left corner goes.

## What it lists
A row for each kind of label that [Label Style](cmd:dw.labelStyle) shows:
- The piece number in its ring.
- 59": the length, written inside the duct.
- 24x14 and 10ø: the size. ø means round, and 30x12ø is flat oval.
- T= / B=: the top and bottom of the duct above the finished floor.
- TU6 / TD6, FT / FB / CL, 4"R, HEAD, VD / FD / SD and UP / DN.
- B 10"ø 350CFM: an air device's type, neck and airflow.

Turn a kind of label off in Label Style and its row leaves the legend.

## Good to know
- Double-click the legend to change its title.
- It prints in the PDF and goes on the TABLES layer of the sheet DXF.

## Where it is
{{ui:DRAWING › DRAWING › TABLES}}, in the menu.

{{show:dw.legend}}
