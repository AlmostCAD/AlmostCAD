---
program: jdcad
area: TAKEOFF
kind: guide
commands: []
keywords: [wrong system, return called exhaust, supply return mix, branch takes main system, change system, join two lines, system by hand, cross system cap]
related: [cad-guide-takeoff-properties, cad-guide-takeoff-connectors, cad-guide-takeoff-corrections, cad-takeoff-duct]
order: 130
---
# Two systems joining

A duct line has one system: Supply, Return, Exhaust, Outside air or Transfer. When you connect two lines of different systems, AlmostCAD makes them one system. The branch takes the main's system.

## What happens
1. Draw or drag a line's end onto a line of another system. See [Connectors](help:cad-guide-takeoff-connectors).
2. The line you connected, and everything that hangs on it, takes the system of the line it connects to.
3. A message tells you, for example "R-2 and the 1 line on it are return now, as R-1 (they were supply)".

The system of the line you connected onto never changes.

## Why
When the engine reads a drawing, a branch can be read as a different system from the main it comes off. A return branch off a return main may be read as exhaust. Joining the two lines in AlmostCAD fixes it, and the fix is kept in your corrections. See [Engine corrections](help:cad-guide-takeoff-corrections).

## Change a system by hand
1. Pick the duct line. {{key:Tab}} picks the whole line.
2. In PROPERTIES, open the **System** box and pick Supply, Return, Exhaust, Outside air or Transfer.
3. Press {{key:Enter}}.

You can also type the shop's own name for the system. AlmostCAM gets that name. The air system stays as it was.

Pick several lines first to change them all together. The box shows "varies" when they differ.

## Tips
- A VAV box still takes supply only.
- To keep a line as its own system, [Disconnect](cmd:takeoff.disconnect) it first. Then draw the connection to something of its own system.
