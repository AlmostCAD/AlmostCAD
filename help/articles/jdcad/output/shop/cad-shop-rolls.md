---
program: jdcad
area: SHOP
kind: command
commands: [shop.rolls]
keywords: [roll round, round duct, three roll, slip roll, back roll, roll a blank, pipe, spiral]
related: [cad-ref-shop-machines, cad-guide-shop-job-flow, cad-shop-machines]
order: 220
---
# Roll a Round

Roll a Round rolls a blank into a round duct on the three-roll: the back roll sets the radius.

## How to use it
1. Make sure the rolls are on the floor.
2. Click **Roll a Round**. The ROLLS panel opens.
3. Press **Run**. The operator sets the back roll for the diameter, then the blank feeds through the pinch and curls round the back roll, from the first inch to the closed round.

## The panel
| Row | What it shows |
| --- | --- |
| Round | The diameter, length and gauge. |
| Blank | Around the round x along the rolls. The distance around is pi x (diameter + thickness). |
| Back roll | Where the back roll is set for this diameter. |
| Feed, Time | The feed speed and how long the run takes. |

A SIDE VIEW shows the curl so far. The checks cover the length against the rolls, the gauge, the smallest diameter the rolls make and the seam. The seam has no allowance yet.

## Tips
- A straight round duct in the bar gives its own size. Otherwise a sample 12" round, 48" long, 26 ga.
- If the duct is longer than the rolls, the panel says to roll it in two pieces.
- Enter your roll length, thickest sheet and feed in [Shop Machines](cmd:shop.machines). The roll sizes are typical and should be confirmed on your rolls.

## Where it is
{{ui:SHOP › FORM › ROLLS}}

{{show:shop.rolls}}
