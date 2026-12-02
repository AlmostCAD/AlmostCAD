---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.hangerTables, dw.hangerTables]
keywords: [hanger tables, enter hanger tables, import hanger tables, export hanger tables, rod loads, strap loads, trapeze members, struts, gauge weights, hanger tables missing, hangers do nothing, hanger-tables.json]
related: [cad-guide-takeoff-hangers, cad-takeoff-hangersettings, cad-takeoff-layouthangers, cad-dw-hangerschedule]
order: 279
---
# Hanger Tables…

Opens the window where your shop types in the tables its hangers are sized from. AlmostCAD carries none of them. They come from your own hanger tables, in your SMACNA book. Until they are entered, the hanger tools say so and do nothing.

## How to use it
1. Click **Hanger Tables…**. The **HANGER TABLES** window opens.
2. Go through the tabs and type your tables in (see below). Or click **Import…** and pick a hanger tables file.
3. Click **Save**. A message says "Hanger tables saved". If something does not check, the window says what and where, and stays open.
4. Click [Lay Out Hangers](cmd:takeoff.layoutHangers) to hang the duct.

Your tables are kept in AlmostCAD's settings folder, so they stay across sessions and jobs.

## The tabs
| Tab | What you type |
| --- | --- |
| Rectangular | The hanger spacings across the top, a row for each half perimeter, and in each cell what hangs it, written strap / support: "1x22 / 3/8" (a strap, then a rod), "- / 1/2" (no strap) or "1x22 / w10" (a wire). |
| Round | One hanger spacing, and a row for each largest diameter: how many rods and their size, how many straps and their size, and a wire if you use one. |
| Loads | What each rod, wire and strap size may carry, in pounds. |
| Trapeze | The members a trapeze is made of (a key, a name, a height), and for each span the load each member carries. |
| Struts | The strut channels: a name, a height, and the member keys each stands in for. |
| Gauges and limits | The weight of sheet by gauge, and the limits your tables' notes give. The sheet weight and the insulation weight are needed. |

Rows you leave blank are ignored. A rod can be typed as 3/8, 3/8" or 0.375.

## The buttons
- **Save** checks the tables and keeps them. The hanger tools use them at once.
- **Import…** reads a hanger tables file into the window. Click Save to keep it.
- **Export…** writes what is typed to a hanger tables file, to share with another PC or keep as a backup.
- **Clear** puts the saved tables away (click twice). The hanger tools stop until new ones are saved.

## When the tables are missing
- [Lay Out Hangers](cmd:takeoff.layoutHangers) and [Add Hanger](cmd:takeoff.addHanger) say "Enter your shop's hanger tables…" and hang nothing.
- The [Hanger Schedule](cmd:dw.hangerSchedule) says the same.
- A takeoff that already has hangers keeps them, but their sizes are not worked out, and CHECK lists a warning until the tables are in.

## Where it is
{{ui:TAKEOFF › MODIFY › HANGERS}}, in the menu. In DRAWING, {{ui:DRAWING › DUCT › HANGERS}}, in the menu.

{{show:takeoff.hangerTables}}
