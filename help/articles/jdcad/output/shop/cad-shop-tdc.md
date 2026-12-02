---
program: jdcad
area: SHOP
kind: command
commands: [shop.tdc]
keywords: [TDC flange, TDF, roll former, duct flange, flange former, transverse duct connector, tdc machine]
related: [cad-ref-shop-machines, cad-shop-pittsburgh, cad-guide-shop-job-flow]
order: 180
---
# TDC Flange

TDC Flange runs a duct panel through the TDC machine and shows the flange forming station by station.

## How to use it
1. Make sure a TDC machine is on the floor.
2. Click **TDC Flange**. The ROLL FORMING panel opens.
3. Press **Run**. The panel lies on the entry table and feeds through the stations. At each station the edge bends a little further. **Step** goes to the next station.

## The panel
| Row | What it shows |
| --- | --- |
| Machine | The TDC machine. |
| Edge | The profile this machine forms. |
| Panel | The panel's size and how wide the blank is cut: the body plus the allowance the flange takes. |
| Stations | How many, and whether from Shop Machines or generic. |
| Feed | The feed speed. |
| Time | How long the run takes. |

An EDGE SECTION drawing shows the shape at the station you are looking at. The checks cover the gauge, the allowance, the length of the panel against the stations, and the width.

## Tips
- With a duct piece in the bar that has TDC or TDF ends, the panel is one of its sides. Otherwise it runs a 20" x 48" sample panel of 24 ga galvanized.
- Enter your stations, thickest sheet and feed in [Shop Machines](cmd:shop.machines). The profile numbers are typical and should be confirmed on your own machine.
- The TDC step comes in the job flow after the lock steps and before the brake.

## Where it is
{{ui:SHOP › FORM › FORMERS}}

{{show:shop.tdc}}
