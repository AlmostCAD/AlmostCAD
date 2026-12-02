---
program: jdcad
area: SHOP
kind: command
commands: [shop.machines]
keywords: [preferences machines, enter my machines, tonnage, V die, cutting area, press brake size, shop numbers, speeds, machine settings]
related: [cad-guide-shop-machine-settings, cad-guide-shop-floor, cad-ref-shop-machines]
order: 260
---
# Shop Machines…

Shop Machines… opens Preferences on the Shop Machines page, where you enter your machines' sizes, tonnage, dies and speeds. The floor and every simulation use them.

## How to use it
1. Click **Shop Machines…**. You can also open Preferences from the File menu and pick **Shop Machines**, or use the button in a MACHINE panel.
2. Fill in the machines you have.
3. Click OK.

Leave a machine blank if you don't have it. Its checks are skipped, and the SHOP workspace shows a generic one.

## What you can enter
| Machine | Fields |
| --- | --- |
| Plasma table, Laser table, Turret punch | Cutting area (Sheet size for the punch) length and width, In use. The plasma and laser also have Rapid speed (in/min) and Pierce time (seconds). |
| Press brake | Bending length, Tonnage (US tons), V die openings |
| Shear | Blade length, Rated thickness (mild steel) |
| TDC, Pittsburgh, Edger, Beader | Roll stations, Thickest sheet, Feed speed (ft/min) |
| Rolls | Roll length, Thickest sheet, Feed speed (ft/min) |
| Welding table | Welding speed (in/min) |
| Spot welder | Throat depth |

Type sizes the usual way (10 ft, 1/4, 3/8 in).

## Tips
- The first cutting machine marked **In use** is the shop's main one. The job flow cuts on it.
- Until you enter the V dies, the die for each thickness is estimated at 8 x thickness (10 x over 1/2").
- Shears are rated in mild steel. Stainless is checked at about 60 percent of the rating.
- See [the Shop Machines guide](help:cad-guide-shop-machine-settings).

## Where it is
{{ui:SHOP › SETTINGS › MACHINES}}

{{show:shop.machines}}
