---
program: jdcad
area: DRAWING
kind: command
commands: [dw.revCloud]
keywords: [revision cloud, cloud, revcloud, delta, markup, revise, revision]
related: [cad-dw-cloudchanges, cad-dw-issueset]
order: 272
---
# Revision Cloud

Draws a revision cloud by hand: drag a box round anything on the sheet, and it gets a cloud with the next revision in its delta.

## How to use it
1. Click **Revision Cloud** in the **REVISIONS** group.
2. Drag a box round what changed.
3. Drag more boxes for more clouds, or press Esc when you are done.

## Good to know
- A cloud drawn on a duct plan moves with the plan. One drawn anywhere else stays where it is on the sheet.
- The delta gets the next revision: one up from the last issue.
- Double-click a cloud to change its revision or turn its delta off. Drag it by its outline to move it, or click it and press Delete.
- [Cloud Changes](cmd:dw.cloudChanges) never takes a cloud you drew off the sheet.
- Clouds print in the PDF and go on the REVISIONS layer of the sheet DXF.

## Where it is
{{ui:DRAWING › DRAWING › REVISIONS}}

{{show:dw.revCloud}}
