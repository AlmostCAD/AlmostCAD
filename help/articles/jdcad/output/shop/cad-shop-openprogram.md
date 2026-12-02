---
program: jdcad
area: SHOP
kind: command
commands: [shop.openProgram]
keywords: [open nc, open g-code, load program, cnc file, tap file, gcode, check my program, plasma file]
related: [cad-shop-toolpath, cad-guide-shop-toolpath]
order: 140
---
# Open Program…

Open Program… opens a cutting program from a file and checks it on the table.

## How to use it
1. Click **Open Program…**.
2. Pick the file. It can end in .nc, .cnc, .tap, .txt, .gcode, .ngc or .eia.
3. The TOOLPATH CHECK opens on your plasma or laser table with the program on the sheet.
4. Read the checks and press **Run**.

## What it reads
It reads programs from your old CNC package, from AlmostCAM and from CAM posts, in inches or millimeters. The panel names the kind it found: Plasma, CAM post or G-code. Lines it can not read are listed in the checks. A file with no moves at all is an error: "No moves: nothing to cut".

## Tips
- The program stands alone. The piece in the bottom bar is not used.
- If the program is bigger than the table, use **Sheet…** in the panel to set the real sheet size.
- To open another program while the check is open, use **Open Program…** in the panel.
- No plasma or laser table on the floor? You get a message to add one with Add Machine.

## Where it is
{{ui:SHOP › CUT › TOOLPATH}}

{{show:shop.openProgram}}
