---
program: jdcad
area: SHOP
kind: command
commands: [shop.toolpath]
keywords: [toolpath check, g-code check, nc check, program proof, cut simulation, plasma simulation, laser simulation, verify program, nesting check]
related: [cad-guide-shop-toolpath, cad-shop-openprogram, cad-shop-cutpiece, cad-shop-machines]
order: 130
---
# Toolpath Check

Toolpath Check plays a cutting program on the plasma or laser table and checks it for mistakes before it goes near a real sheet.

## How to use it
1. Make sure a plasma or laser table is on the floor.
2. Click **Toolpath Check**. The table opens with a sheet on it, and the TOOLPATH CHECK panel opens.
3. Read the **CHECKS**. Click any line to see where it happens on the sheet.
4. Press **Run** to watch the torch cut the program. Speeds are 1x, 4x and 16x.

## What it plays
- The piece in the bottom bar, when it is cut on the table: its flat pattern, or its AlmostCAM blanks, nested on the sheet and written like a cut program.
- A program you open with **Open Program…** in the panel, or with [Open Program…](cmd:shop.openProgram) in the ribbon.
- A sample sheet of generic duct pieces, when there is nothing else. **Sample Sheet** brings it back.

## The panel
It shows the file, the machine, the sheet, the number of parts and pierces, the cut length, the rapid travel and the time. **Sheet…** sets the sheet size (like 48 x 120). It plays on the plasma or laser table you picked, or else on the shop's main cutting table.

## The checks
Does everything stay on the sheet, are there rapids with the torch on, are holes cut before outlines, does the head travel over parts that are already cut free, do the cuts close, is any line cut twice, are there lead-ins, is there a feed, and what units. Each shows Passed, a note, a warning or an error. Click one and the player jumps to the spot with a pin.

## Tips
- The times use your rapid speed and pierce time from [Shop Machines](cmd:shop.machines). Without them, generic speeds are used and the panel says so.
- This is a check on the program, not a program writer. Your real programs come from AlmostCAM.

## Where it is
{{ui:SHOP › CUT › TOOLPATH}}

{{show:shop.toolpath}}
