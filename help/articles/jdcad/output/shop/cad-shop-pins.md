---
program: jdcad
area: SHOP
kind: command
commands: [shop.pins]
keywords: [insulation pins, liner pins, pin welder, stud welder, lined duct, pin spotter, weld pins]
related: [cad-ref-shop-machines, cad-guide-shop-job-flow, cad-shop-spot]
order: 250
---
# Pin Spotter

Pin Spotter lays out insulation pins on a lined duct panel and welds them. The head swings to each pin.

## How to use it
1. Make sure a pin spotter is on the floor.
2. Click **Pin Spotter**. The PIN SPOTTER panel opens.
3. Press **Run**. The panel slides onto the table, the head swings over each pin's place, comes down, the current flashes and the pin is welded. **Step** goes to the next pin.

## What it shows
- The panel is the inside of a duct side. A rectangular duct has pins on all four sides, a round duct on its one wrap. The first side is shown and every side is counted.
- The pins follow the shop's pin rule: how far the first pins sit from the edges, and the most they stand apart across and along the panel.
- With no piece, it pins a 48 x 60 panel of 24 ga.

## The panel
Machine, Panel (its size, and which side), Pins (how many, and how far apart), and Time. The checks say whether the layout keeps to the pin rule and whether the arm reaches every pin.

## Tips
- A lined duct gets a Liner pins step in its job flow, on the flat blank before the brake or the rolls.
- The pin spotter's sizes are generic. No sizes can be entered for it in Shop Machines yet.
- The pin rule is a typical one. Confirm it against your own liner spec.

## Where it is
{{ui:SHOP › ASSEMBLE › WELD}}

{{show:shop.pins}}
