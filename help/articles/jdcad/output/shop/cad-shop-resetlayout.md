---
program: jdcad
area: SHOP
kind: command
commands: [shop.resetLayout]
keywords: [start over, default layout, generic shop, restore floor, clear layout]
related: [cad-shop-arrange, cad-guide-shop-floor, cad-shop-remove]
order: 80
---
# Reset Layout…

Reset Layout… puts the generic shop back: one of every machine, arranged in rows.

## How to use it
1. Click **Reset Layout…**.
2. A box asks: "Put the generic shop back: every machine, arranged in rows? (Undo brings your layout back.)" Click **Reset Layout** to go on or **Cancel** to stop.

## What it changes
- Your machines are replaced by one of each of the twelve kinds.
- The floor goes back to sizing itself.
- The machine names you gave are lost. Your Shop Machines sizes are not touched: the new machines use them.

## Tips
- {{key:Ctrl+Z}} brings your layout back.
- To tidy without losing anything, use [Arrange in Rows](cmd:shop.arrange) instead.

## Where it is
{{ui:SHOP › FLOOR › LAYOUT}} (in the group's menu) · also in SHOP › SETTINGS › FLOOR

{{show:shop.resetLayout}}
