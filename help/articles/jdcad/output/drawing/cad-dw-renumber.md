---
program: jdcad
area: DRAWING
kind: command
commands: [dw.renumber]
keywords: [renumber pieces, piece numbers, item numbers, number in order, air flow order, restart numbers, sheet numbers]
related: [cad-guide-duct-labels, cad-dw-labelstyle, cad-guide-shop-drawings-takeoff]
order: 28
---
# Renumber Pieces

Numbers a duct plan's pieces again from 1, in the order the air goes.

## How to use it
1. Open the shop drawing in DRAWING.
2. Click **Renumber Pieces**. Or right-click a duct plan and choose **Renumber Pieces**.
3. In **Pieces on**, pick **This sheet** or **Every sheet**.
4. Click **OK**.

Each sheet starts again at 1. Each main is numbered from where its air comes, then its branches in the order they leave it.

## Good to know
- Without Renumber Pieces, numbers stay with their pieces. A piece you add in TAKEOFF takes the next number on its sheet.
- Pieces already sent to AlmostCAM keep their old numbers there until you send the takeoff again.
- To give one piece another number, double-click its number on the sheet.
- A design with no takeoff says "The design has no takeoff to number: open one in TAKEOFF".
- Renumbering is one step in Undo.

## Where it is
{{ui:DRAWING › DRAWING › LABELS}}, and a duct plan's right-click menu.

{{show:dw.renumber}}
