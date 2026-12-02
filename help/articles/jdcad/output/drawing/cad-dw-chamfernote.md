---
program: jdcad
area: DRAWING
kind: command
commands: [dw.chamferNote]
keywords: [chamfer note, chamfer callout, 45 degree, bevel note, distance x angle]
related: [cad-guide-shop-symbols]
order: 171
---
# Chamfer Note

Chamfer Note writes a chamfer's size on a leader: distance x angle (1/8 X 45°) or distance x distance (1/4 X 1/8).

## How to use it
1. Open the **TEXT** menu and click **Chamfer Note**.
2. Click the chamfer's own line in a view (the chamfer seen edge on, between the two edges it cuts across).
3. Click where the note goes.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Note | **Distance x Angle** or **Distance x Distance**. |
| Units | **Fraction** (the drawing's dimension text) or **Decimal**. |
| Precision | Decimal places, for Decimal. |

## Good to know
- The sizes are measured from the view: the corner the chamfer cut is where its two edges would meet.
- The note follows the part when the chamfer's ends are corners of the part.

## Where it is
{{ui:DRAWING › DRAWING › TEXT}}, in the menu

{{show:dw.chamferNote}}
