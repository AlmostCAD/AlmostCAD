---
program: jdcad
area: TAKEOFF
kind: guide
commands: [takeoff.corrections]
keywords: [train the engine, engine feedback, what did i change, correction log, corrections file, engine mistakes, fix the engine, learning]
related: [cad-takeoff-corrections, cad-takeoff-save, cad-guide-takeoff-two-systems, cad-guide-takeoff-send, tk-guide-ask-ai]
order: 140
---
# Your corrections and Engine Corrections

The engine reads the drawing and makes the takeoff. You fix what it got wrong. AlmostCAD keeps a record of every fix, so the engine can learn where it went wrong.

## What is kept
AlmostCAD keeps what the engine read when the takeoff opened. It compares that with the takeoff as you leave it, item by item. It counts:
- lines deleted or drawn, and lines moved or reshaped;
- systems, connections and sizes you changed;
- heights, fittings and accessories you changed;
- boxes and air devices deleted, moved or added;
- runouts, flex and collars.

Each correction is kept with what it was before and after, and the reason, such as a branch given its main's system.

A record is also written as you work, about a second and a half after each edit. You do not have to do anything for this.

## Save the corrections file
1. Fix the takeoff as you need to. Build All first if you want to look it over.
2. Click [Engine Corrections…](cmd:takeoff.corrections) in {{ui:TAKEOFF › CHECK › ENGINE}}.
3. Pick where to save. The name starts as "<takeoff name> engine corrections.json".
4. A message says "Engine corrections saved" with what was found, for example "3 lines deleted, 12 connections, 5 sizes". If there were no changes, it says "no corrections".

## A takeoff from before
If the takeoff was opened before AlmostCAD kept what the engine read, a window opens. It says "This takeoff was opened before AlmostCAD kept what the engine read". Click **Open File…** and pick the takeoff file the engine wrote (.json). If it is not a takeoff, a message says "That is not a takeoff". After that, the reading is kept in your design. It is one step in Undo.

## Keep a copy of the takeoff
[Save Takeoff…](cmd:takeoff.save) saves the takeoff with your edits as a .json. It also keeps what the engine first read, so Engine Corrections works later, even on another day.

## Tips
- Delete a false duct instead of leaving it. A deleted line is counted as a line deleted.
- The file is a .json. Hand it to whoever trains the engine.
