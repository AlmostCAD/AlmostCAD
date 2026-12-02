---
program: jdcad
area: SHOP
kind: guide
commands: [shop.toolpath, shop.openProgram]
keywords: [toolpath check, g-code, nc file, check program, cnc, plasma program, verify nc, rapid, lead-in]
related: [cad-shop-toolpath, cad-shop-openprogram, cad-guide-shop-machine-settings]
order: 4
---
# Check a cutting program

The toolpath check reads a cutting program and tells you what is wrong with it before it reaches the table.

## Steps
1. Place a plasma or laser table on the floor.
2. Click [Open Program…](cmd:shop.openProgram) and pick the file. Plasma, CAM post and plain G-code programs are read. File types: .nc, .cnc, .tap, .txt, .gcode, .ngc, .eia.
3. Click [Toolpath Check](cmd:shop.toolpath).
4. Read the results list.
5. Fix the cause in AlmostCAM or your post, and check again.

## What it checks
Reading, on the sheet, torch rapid, holes first, rapid over cut parts, open cuts, double cuts, separation, lead-ins, feed and units.

The sheet size and speeds come from the table's settings in [Preferences > Shop Machines](help:cad-guide-shop-machine-settings).

> Tip: A program that will not read is the first thing to fix. The other checks need it.
