---
program: jdcad
area: SHOP
kind: guide
commands: []
keywords: [shop floor, layout, floor plan, place machines, plasma table, laser, press brake, rename machine, floor size, simulate, arrange]
related: [cad-ref-shop-machines, cad-guide-shop-job-flow, cad-guide-shop-machine-settings, cad-shop-add, cad-shop-floorsize, cad-shop-resetlayout]
order: 1
---
# Lay out the shop floor

The SHOP workspace is a floor plan of your shop with your machines on it. It shows what each machine does with the pieces of the open design.

## Set the floor
1. Click the SHOP workspace.
2. Click [Floor Size…](cmd:shop.floorSize) in SHOP › SETTINGS › FLOOR. Type the size like "70 ft x 45 ft". The smallest floor is 10 ft x 10 ft.
3. Click OK.

## Place a machine
1. Click [Add Machine](cmd:shop.add) and pick a type. The 12 types are plasma, laser, shear, press brake, TDC, Pittsburgh, edger, beader, rolls, welding table, spot welder and pin spotter. See [the machines](help:cad-ref-shop-machines).
2. Click the floor to drop it.
3. Drag it to move. It snaps to 6 inches. Hold {{key:Shift}} to move freely.
4. Press {{key:R}} to turn it. {{key:Shift+R}} turns it the other way.
5. Press {{key:Del}} to remove the picked machine.

## Name and tidy
- [Rename Machine…](cmd:shop.rename) gives a machine your own name, like "Plasma 1".
- [Arrange in Rows](cmd:shop.arrange) lines the machines up.
- [Reset Layout…](cmd:shop.resetLayout) puts the floor back to the starting layout, after a question.

## Watch a machine work
1. Pick a machine.
2. Double-click it, or click [Simulate](cmd:shop.simulate). The machine plays what it does to the design's pieces.
3. {{key:Space}} plays and pauses. {{key:Esc}} stops.

## Good to know
- The layout is saved in your preferences, on this PC. It is not saved in the design, so another PC starts with its own floor.
- The shop has its own undo history. {{key:Ctrl+Z}} undoes a layout change, not a design change.
- Machine sizes and limits come from [Preferences > Shop Machines](help:cad-guide-shop-machine-settings).
- Next, follow a design through the shop with the [job flow](help:cad-guide-shop-job-flow).
