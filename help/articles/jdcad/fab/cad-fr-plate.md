---
program: jdcad
area: DESIGN
kind: command
commands: [fr.plate]
keywords: [base plate, end plate, cap plate, bolt holes, foot plate, column plate]
related: [cad-guide-steel-frames, cad-fr-insert, cad-fr-cutlist]
order: 20
---
# Base Plate / End Cap

Base Plate / End Cap puts a flat plate on the end of a member, with 0, 1, 2 or 4 bolt holes. Inset it to make an end cap.

## How to use it
1. Click **Base Plate / End Cap**.
2. Click the member near the end that gets the plate ("Pick a member near the end that gets the plate").
3. Set the plate size and the holes (below).
4. Click OK.

## Options
| Option | What it does |
| --- | --- |
| Thickness | Plate thickness. Starts at 1/2 in. |
| Width, Length | Plate size. Start at 8 in each. |
| Rotation | Turns the plate on the member end. |
| Inset (end cap) | Sets the plate back into the member. Use it for an end cap. Starts at 0. |
| Holes | **None**, **1 (center)**, **2** or **4 (corners)**. |
| Hole Diameter | Starts at 13/16 in. Shown when there are holes. |
| Edge Distance | Hole distance from the plate edge. Starts at 1 1/4 in. Shown with 2 or 4 holes. |

## Tips
- Only members made by [Insert Frame](cmd:fr.insert) can take a plate.
- Plates show up in the [Cut List](cmd:fr.cutlist) with their size and weight.

## Where it is
{{ui:DESIGN › STEEL › CREATE}}

{{show:fr.plate}}
