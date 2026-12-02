---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.layoutHangers, dw.layoutHangers]
keywords: [lay out hangers, layout hangers, hang duct, duct hangers, supports, trapeze, threaded rod, hanger spacing, smacna hangers, place hangers, auto hangers]
related: [cad-takeoff-hangertables, cad-guide-takeoff-hangers, cad-takeoff-addhanger, cad-takeoff-hangersettings, cad-dw-hangersshow, cad-dw-hangerschedule]
order: 276
---
# Lay Out Hangers

Hangs every built duct line at your shop's spacing: a hanger within 2 ft of each elbow and within 4 ft of each branch, the rest evenly. Each one is sized from your hanger tables ([Hanger Tables…](cmd:takeoff.hangerTables)), with its rods up to the structure.

## How to use it
1. Click **Build All**. Only built duct lines get hangers.
2. To hang some lines only, pick a piece of each.
3. Click **Lay Out Hangers**.
4. A message says how many, for example "37 hangers on 8 duct lines". When some are past your tables, it says how many and to see CHECK.

It is one step in Undo.

## What it does
- Each line gets hangers at the spacing in [Hanger Settings…](cmd:takeoff.hangerSettings): 8 ft on rectangular and flat oval duct and 12 ft on round, unless you changed it. A job whose spec gives a tighter spacing ([Read Spec…](cmd:takeoff.readSpec)) is hung at the spec's.
- A hanger goes within 2 ft of each elbow, within 4 ft of each branch (never right across from it) and within 4 ft of a tee at a line's end. A free end has one at most 36 in. from it.
- The ones you placed or moved by hand stay where they are. The others are laid out around them.
- Each hanger is a trapeze (two rods and a strut), a band and a rod on round duct up to 36", or straps, as your settings say. See [Hangers](help:cad-guide-takeoff-hangers).

Laid out on every line, the hangers then keep up with the duct: a line you edit is laid out again by itself, and a new line gets its own.

## Good to know
- With no hanger tables entered, it says to enter them in Hanger Tables… first, and hangs nothing.
- With nothing built the message is "Build the takeoff first (BUILD > Build All)". With no built duct line among the lines picked, it is "No built duct line to hang".
- The **Hangers** check flags what is left to fix: a gap over the spacing, a line with no hangers, a rod through another duct, a hanger past your tables, a hanger no longer on its duct.
- In DRAWING it is in {{ui:DRAWING › DUCT › HANGERS}}. It lays out the takeoff's hangers, for the lines picked on the sheet or every line.

## Where it is
{{ui:TAKEOFF › MODIFY › HANGERS}}

{{show:takeoff.layoutHangers}}
