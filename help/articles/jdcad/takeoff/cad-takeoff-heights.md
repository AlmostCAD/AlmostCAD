---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.heights]
keywords: [elevation, ceiling height, structure, joists, work out heights, bottom of duct, top of duct, coordination, crossing ducts, no ceiling, exposed duct, open ceiling, plant room]
related: [cad-guide-takeoff-heights, cad-guide-takeoff-properties, cad-guide-takeoff-standards]
order: 280
---
# Heights…

Works out the heights of the duct lines again from the ceiling and the structure.

## How to use it
1. Click **Heights…**. The **HEIGHTS** window opens.
2. Type the **Ceiling** and the **Structure** (the bottom of the joists or beams), above the floor. The structure has to be more than 6 in over the ceiling.
   A space with no ceiling, such as a plant room, a garage or a pump station: tick **No ceiling** (the duct is in sight). The Ceiling box is put aside.
3. Leave **Keep** ticked to hold "the heights set by hand". The window says how many lines were set by hand. Clear it to work every line out again.
4. Click **Work Out Heights**.
5. A message tells you how many drops went in under bigger lines, and if any crossing has no room under or over.

## How it works
Each duct line runs tight under the structure. Where two lines cross, the smaller one drops under the bigger one with a pair of offsets. Nothing goes into the ceiling. Branches tap at their main's height. Takeoff Standards sets the room kept at each place and the offsets' slope.

## No ceiling
With **No ceiling** ticked, no duct is kept above a ceiling: a line may come down as far as it has to, the floor being the limit. Registers and grilles on a duct sit on the duct itself. A duct's end that turns down with nothing on it goes down to the floor, such as an exhaust on a roof turning down into the building. The checks still check the structure. Takeoff saves it with the takeoff.

## Tips
- Without a ceiling or structure height in the takeoff, the numbers in Takeoff Standards are used ("Ceiling (no height given)" and "Ceiling to structure (no height given)").
- Crossings with no room show up as problems in CHECK.
- It is one step in Undo.

## Where it is
{{ui:TAKEOFF › MODIFY › HEIGHTS}}

{{show:takeoff.heights}}
