---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.csv]
keywords: [excel, spreadsheet, bill of materials, material list, totals, takeoff list csv, export list, quantities, hanger list, threaded rod, trapeze count]
related: [cad-guide-takeoff-send, cad-takeoff-all]
order: 110
---
# Export Takeoff List…

Saves what is built as a list for Excel (.csv): every item first, then the totals.

## How to use it
1. Click **Build All**. Only what is built goes in the list.
2. Click **Export Takeoff List…**.
3. Pick where to save. The file name starts as "<takeoff name> takeoff list.csv".
4. A message says "Takeoff list saved" with the path.

## What is in it
The first part has one row per item, in the order it was read:

| Column | What it holds |
| --- | --- |
| Item, What | The name (a duct line, a box, a diffuser) and what it is. |
| System | The line's system. |
| Size, Length, CFM | The size, the length of a duct line, and the air for a box or device. |
| Problems | How many problems the checks found on it, marked as an error or a warning. |
| Drawing, Floor, Change order, User 1, User 2 | The scope tags. |

Under it come the totals, in groups: Duct, Fittings, Accessories, Flex and runouts, Air devices, VAV boxes, Units and, once hangers are laid out, Hangers. Each row has a size, a quantity and a unit (ft or ea).

The Hangers group counts the trapezes by member and length, the hanger bands, the hanger straps and the threaded rod in feet by size, one upper attachment a rod, and the flex supports. Under the totals comes a row for each hanger, for the crew:

| Column | What it holds |
| --- | --- |
| Hanger, Line, Along the line | Its number (H-1), its duct line and how far along it from its start |
| Duct, Hanger | The duct's size, and Trapeze, Band or Straps |
| Rod, Rod lengths | The rod's size and each rod's length |
| Trapeze or strap | The strut or angle and its length, or the straps |
| Load (lb), Note | The duct it carries, and why it is past your hanger tables when it is |

## Tips
- Excel reads the sizes (× and Ø) correctly.
- "Nothing built yet" means you need Build All first.

## Where it is
{{ui:TAKEOFF › BUILD › SEND}}

{{show:takeoff.csv}}
