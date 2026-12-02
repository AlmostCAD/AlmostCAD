---
program: jdcad
area: DRAWING
kind: command
commands: [dw.balloon]
keywords: [item number, part number bubble, callout number, bubble, part call out, mark number]
related: [cad-dw-autoballoon, cad-dw-table, cad-guide-drawing-parts-list]
order: 180
---
# Balloon

Balloon points at a part in a view with a circled item number from the parts list.

## How to use it
1. Click **Balloon** or press {{key:B}}.
2. Click the part in a view. The view lights up as you move over it.
3. Click where the balloon goes. A line runs from the part to the balloon.
4. Click another part to keep going. Press {{key:Esc}} to finish.

The number is the part's item number in the sheet's parts list. You do not need a parts list on the sheet for this to work. If the number shows as "?" the part is not in the list.

## Tips
- To change the number shown, select the balloon and use [Edit](cmd:drawing.editItem). Type the item number in **Override**, or clear it to go back to the list's number.
- To balloon every part in a view at once use [Auto Balloon](cmd:dw.autoBalloon).
- Balloons belong to their view and move with it. Detail, flat pattern and duct flat pattern views can not be ballooned.

## Where it is
{{ui:DRAWING › DRAWING › TABLES}} · key {{key:B}}

{{show:dw.balloon}}
