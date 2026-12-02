---
program: jdcad
area: SHOP
kind: command
commands: [shop.arrange]
keywords: [auto layout, tidy, line up, rows, layout, organize floor, workflow layout]
related: [cad-guide-shop-floor, cad-shop-resetlayout, cad-shop-floorsize]
order: 50
---
# Arrange in Rows

Arrange in Rows lines the machines up in rows: cutting at the back, forming in the middle, welding at the front. It is a quick way to clean up a floor.

## How to use it
1. Click **Arrange in Rows**.
2. Every machine goes to its place in its row, with aisles between. Their sizes decide how much room each takes.

The back row is cutting (laser, plasma, shear). The middle row is forming (TDC, Pittsburgh, edger, beader, rolls, press brake). The front row is joining (pin spotter, spot welder, welding table).

## What it keeps
- All the machines you have. Extra machines of a kind are placed in their kind's row.
- Your names and the hidden ones.
- It sets every machine back to facing the same way, and it lets the floor size itself to fit the machines again.

## Tips
- If a machine from your Shop Machines list has grown into another, a message tells you which and suggests this command.
- {{key:Ctrl+Z}} brings your old layout back.
- To drag a machine to an exact place instead, drag it on the floor. It snaps to 6 inches. Hold {{key:Shift}} to place it freely.

## Where it is
{{ui:SHOP › FLOOR › LAYOUT}}

{{show:shop.arrange}}
