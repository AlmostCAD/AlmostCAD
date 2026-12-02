---
program: jdcad
area: SHOP
kind: command
commands: [shop.spot]
keywords: [spot welder, resistance weld, lap seam, spot pitch, electrodes, throat]
related: [cad-shop-weld, cad-ref-shop-machines, cad-shop-machines]
order: 240
---
# Spot Weld

Spot Weld spot welds along a lap seam. The spots go at the pitch, with the electrodes closing on each one.

## How to use it
1. Make sure a spot welder is on the floor.
2. Click **Spot Weld**. The SPOT WELDING panel opens.
3. Press **Run**. The welder stays put and the work moves so each spot comes under the electrodes. The upper electrode closes, the current flows, it holds, and it opens. **Step** goes to the next spot.

## The panel
| Row | What it shows |
| --- | --- |
| Machine | The spot welder and its throat depth. |
| Seam | The seam's length and metal. |
| Spots | How many, and the pitch. |
| Time | The whole run, and the seconds a spot takes. |

The checks tell you whether the seam is within the throat, and how the spots are laid out: at most the shop's spot pitch apart, and kept in from each end.

## Tips
- With no piece, it spot welds a 24" lap seam of two 24 ga strips, 4" wide.
- The spot pitch and end distance are typical numbers. Confirm them against your own spot welder and the job's seam spec.
- Enter the throat depth in [Shop Machines](cmd:shop.machines).
- The spot welder is not yet part of any piece's job flow. Play it from here or by double-clicking it.

## Where it is
{{ui:SHOP › ASSEMBLE › WELD}}

{{show:shop.spot}}
