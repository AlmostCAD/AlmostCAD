---
program: jdcad
area: SHOP
kind: command
commands: [shop.add]
keywords: [add machine, put machine on floor, new machine, place machine, plasma table, press brake, welder, shear]
related: [cad-guide-shop-floor, cad-shop-arrange, cad-shop-machines, cad-ref-shop-machines]
order: 10
---
# Add Machine

Add Machine puts a machine on the shop floor.

## How to use it
1. Click **Add Machine**. A list of machines opens.
2. Pick one: Plasma table, Laser table, Shear, Press brake, TDC machine, Pittsburgh machine, Edger, Beader, Rolls, Welding table, Spot welder or Pin spotter.
3. The machine appears where there is room and is picked. Drag it where it belongs.

You can add as many of a kind as you have. You can also right-click the Shop floor in the browser and choose **Add Machine**.

## What happens next
- Its size comes from [Shop Machines](cmd:shop.machines) if you have entered that machine. If not, it is a typical generic one, and the MACHINE panel says so.
- A new machine shows up in the job flow at once. A piece that goes through that kind of machine can now play there.
- Add is one undo step. {{key:Ctrl+Z}} in SHOP takes it off again.

## Tips
- Machines never stand on each other or off the floor. If you drop one where it does not fit, it goes back, and the message tells you why.
- The floor grows to fit the machines unless you set its size with [Floor Size…](cmd:shop.floorSize).
- Your layout is saved on this PC with your preferences. It is not part of the design file.

## Where it is
{{ui:SHOP › FLOOR › MACHINES}}

{{show:shop.add}}
