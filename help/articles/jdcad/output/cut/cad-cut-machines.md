---
program: jdcad
area: CUT
kind: command
commands: [cut.machines]
keywords: [plasma, laser, feed, feeds, lead in, lead out, post, feed rate]
related: [cad-guide-cut-programs, cad-cut-programs]
order: 60
---
# Cut Machines

Cut Machines sets up the cutting tables a nest is written for: the feed for each material and thickness, and lead-ins and lead-outs.

## How to use it
1. Click {{ui:CUT > PROGRAM > MACHINE > Cut Machines}}.
2. Pick the **Machine**: the plasma table (5' x 10') or the laser table (5' x 20').
3. Turn **Lead-ins / Lead-outs** on or off and set the **Lead-in** (starts at 0.25 in) and **Lead-out** (starts at 0.125 in).
4. Pick a material in **Feeds For** and type a feed for any thickness. A thickness left blank takes a feed between the rows above and below it, the nearest row's past either end, or the machine's own feed when its material has none (150 in/min on the plasma, 300 on the laser).
5. Click **OK**.

## The two tables
- **Plasma table**: writes the plasma dialect its control reads. Lead-ins are off: the torch pierces on a corner of the outline. The control offsets the torch for the kerf, so programs cut the outlines as drawn.
- **Laser table**: not set up. Its post (the controller it writes for) is not chosen yet, so it nests and its programs play in the Toolpath Check, but it writes no program until the shop sets it up.

The feeds that come with AlmostCAD are generic starting points: enter your own. The settings are saved in your settings, not the design.
