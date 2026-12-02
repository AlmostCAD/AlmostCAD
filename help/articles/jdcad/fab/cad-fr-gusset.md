---
program: jdcad
area: DESIGN
kind: command
commands: [fr.gusset]
keywords: [gusset plate, corner brace, knee brace, triangle plate]
related: [cad-guide-steel-frames, cad-fr-insert, cad-fr-cutlist]
order: 30
---
# Gusset

Gusset adds a triangular plate in the inside corner where two members meet, with a clipped corner so the weld can run through.

## How to use it
1. Click **Gusset**.
2. Click the two members of the corner ("Select the two members of the corner").
3. Set the sizes (below).
4. Click OK.

## Options
| Option | What it does |
| --- | --- |
| Leg 1, Leg 2 | The two short sides of the triangle. Start at 4 in. |
| Thickness | Plate thickness. Starts at 3/8 in. |
| Corner Clip | Size of the clipped corner at the weld. Starts at 1/2 in. |
| Offset | Slides the plate sideways, across its thickness, off the middle of the two members. Starts at 0. |

## Tips
- You must pick exactly two members.
- Gussets are listed with the plates in the [Cut List](cmd:fr.cutlist).

## Where it is
{{ui:DESIGN › STEEL › CREATE}}

{{show:fr.gusset}}
