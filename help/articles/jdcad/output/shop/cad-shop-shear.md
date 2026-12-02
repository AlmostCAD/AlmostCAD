---
program: jdcad
area: SHOP
kind: command
commands: [shop.shear]
keywords: [square blank, power shear, cut to size, back gauge, trim sheet, guillotine]
related: [cad-ref-shop-machines, cad-shop-machines, cad-shop-simulate]
order: 160
---
# Shear

Shear squares a blank off a sheet on the shear: the back gauge sets the size, the hold-downs clamp, and the raked blade cuts.

## How to use it
1. Make sure a shear is on the floor.
2. Click **Shear**. The SHEAR panel opens.
3. Press **Run**. The back gauge moves, the sheet slides in, the hold-downs clamp and the blade cuts. Then the sheet turns a quarter turn and a second cut squares the other side.
4. What is left on the bed is the blank.

## The panel
| Row | What it shows |
| --- | --- |
| Machine | The shear and its blade length. |
| Blank | The size of the blank and its metal. |
| Sheet | The stock sheet it is cut from. |
| Cuts | Two, with the width of each strip taken off. |
| Back gauge | Where the stops are now. |

The blank is the piece in the bottom bar (its bounding size). With no piece it uses a sample blank. The sheet is the smallest stock sheet that holds the blank with a squaring strip on each cut. The checks tell you whether each cut fits the blade and whether the metal is thicker than the shear cuts.

## Tips
- Enter your blade length and rated thickness in [Shop Machines](cmd:shop.machines), so the checks use your numbers, not a typical shear's.
- The shear is not yet part of any piece's job flow. Play it from here or by double-clicking the shear.
- If the shear is not on the floor, you get a message to add one.

## Where it is
{{ui:SHOP › CUT › SHEAR}}

{{show:shop.shear}}
