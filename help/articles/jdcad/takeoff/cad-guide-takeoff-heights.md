---
program: jdcad
area: TAKEOFF
kind: guide
commands: [takeoff.heights]
keywords: [elevation, z, bottom of duct, top of duct, set by hand, AlmostCAD sets heights, ceiling, joists, crossing, drop under, offsets, coordination, hang height, runout under main, stays down, one offset, offset on a tap, offset off the branch, tap low on main, branch drops, riser on a corner, lined duct height]
related: [cad-takeoff-heights, cad-guide-takeoff-properties, cad-guide-takeoff-standards, cad-takeoff-disconnect]
order: 50
---
# Heights

Heights are not on most plans. AlmostCAD works them out: each duct line runs tight under the structure, and where two lines cross, the smaller one drops under the bigger one with a pair of offsets, unless the drawing shows which is on top. A line that ends at an air device, such as a runout to a diffuser or a return branch from its grille, stays down past the crossing to its device, with one offset instead of two. You can change this at any time.

## Who sets a height
A duct line's **Heights** row in PROPERTIES says one of two things:
- **AlmostCAD sets them**: AlmostCAD works the height out again after every edit.
- **set by hand**: you set it, and AlmostCAD leaves it alone.

## Work out all the heights
1. Click **Heights…**. The **HEIGHTS** window opens.
2. Type the **Ceiling** (above the floor). With the building's rooms in the takeoff ([Use Rooms in Takeoff](help:cad-building-totakeoff)), a **Building** row offers the ceiling most of its rooms have: tick it and the number goes into the Ceiling box; clear it and what you had typed comes back.
3. Type the **Structure**: the bottom of the joists or beams. It has to be more than 6" over the ceiling.
   No ceiling in the space (a plant room, a garage, a pump station)? Tick **No ceiling**: the duct is in sight, nothing is kept over a ceiling, and registers on a duct sit on the duct.
4. Leave **Keep** ticked to hold the heights set by hand. Clear it to work every line out again.
5. Click **Work Out Heights**.
6. The message says how many drops went in, and how many crossings have no room under or over. Those show in CHECK.

Heights are worked out with this one ceiling number. The ceiling check is finer: it goes by the ceiling of the room each duct is in, and by the job's ceiling where the room has none.

The window also tells you the room kept under the structure, between lines that cross, and over the ceiling. Change them in [Takeoff Standards](help:cad-guide-takeoff-standards).

## Set one height by hand
1. Pick the whole duct line ({{key:Tab}} steps up to it).
2. In PROPERTIES, type **Bottom** or **Top**: the height of the bottom or top of the duct above the floor.
3. Press {{key:Enter}}. The Heights row now says "set by hand".

Boxes have the same rows. Picking several pieces together shows Bottom and Top when they are all ducts or boxes.

## Hand the height back
1. Pick the whole duct line ({{key:Tab}} steps up to it).
2. Click **AlmostCAD Sets Heights**. It shows only when the line's heights were set by hand.
3. The line runs under the structure again and drops under bigger lines where they cross.

## Which duct is on top
A takeoff read from a drawing set by AlmostTakeoff carries which duct the drawing shows on top where two cross: drawn solid across, drawn hidden, or from a bottom of duct or top of duct note. AlmostCAD keeps that order. The duct on top stays up and the other drops under it, even when the one on top is the smaller. A line set by hand still stays where you set it.

Where the drawing did not say, the smaller duct goes under the bigger one, and AlmostTakeoff marked the run to check. See [Duct runs](help:tk-guide-duct-runs).

## Where the offsets go
- An offset keeps off what is on its line: a branch tapped on it (the branch's width and 3" each side), an air device's collar or spin-in on its side, and a tee up or down in it. It goes before or after them, and lands on one only when there is no room anywhere else.
- A branch that has to come down to pass under a crossing taps its main's side that low, when it fits on the main's side there. There is no offset right after its tap.
- Where a line turns and changes height in the same spot, with no room for the offset in the next leg, a round or square duct is made a riser on the corner: two elbows and the riser between, as the shop makes it. See [Properties](help:cad-guide-takeoff-properties) to make it the other way.

## Good to know
- A lined duct's heights are worked out at its sheet metal size when the drawings' sizes are clear inside: a 24x12 with a 1" liner is 14" deep. See [Duct Liner](cmd:takeoff.liner).
- **Disconnect** keeps heights. A line that lets go keeps its heights, so nothing moves. They show as "set by hand".
- A new duct drawn from a line with heights set by hand takes those heights.
- A branch taps at its main's height.
- When the takeoff gives no ceiling or structure, the numbers in Takeoff Standards are used: **Ceiling (no height given)**, **Ceiling to structure (no height given)** and **Duct over ceiling (no height given)**.
- If "The structure has to be over the ceiling", the structure number is too low.
