---
program: jdcad
area: DESIGN
kind: command
commands: [fr.cutlist]
keywords: [bill of materials, bom, stock list, saw list, material list, weldment cut list, sticks, order list]
related: [cad-guide-steel-frames, cad-fr-insert, cad-fr-plate]
order: 90
---
# Cut List

Cut List lists every frame member and plate, grouped by size, length and end angles, and works out the stock to order.

## How to use it
1. Click **Cut List**. The **CUT LIST** window opens. With no members the window does not open. A message says "No frame members yet — place some with Insert Frame on the STEEL tab".
2. Read the table: **Item**, **Qty**, **Description**, **Length**, **End 1**, **End 2**, **Wt ea (lb)**, **Total (lb)**. Square ends show "Square".
3. Click a row to select those members in the model. Hover a row to see their body names.
4. Under **STOCK**, pick the **Stick** length and type the **Kerf** (saw cut width). The stock table shows pieces, total length, sticks, drop and weight for each section. Hover a row to see how the pieces lay on each stick.
5. Click **Export CSV…** or **Print / PDF…**.

## How it groups
Members with the same section, the same length (to the nearest 1/16 in) and the same end angles become one line. Plates group by description and weight.

## Stock settings
Stick lengths in the list start at 20 ft, 24 ft and 40 ft, and the kerf starts at 1/8 in. Choose **Other…** to type any stick length. Both are remembered. They are starting values: set your own.

## Tips
- A piece longer than the stick is flagged "over length".
- The list updates as you change the frame. You can leave the window open.
- The Browser also has a **Cut List** folder with the same items.

## Where it is
{{ui:DESIGN › STEEL › INSPECT}}

{{show:fr.cutlist}}
