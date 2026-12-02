---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.corrections]
keywords: [train the engine, engine errors, what i changed, correction log, feedback, compare to engine, teach]
related: [cad-guide-takeoff-corrections, cad-takeoff-save, cad-takeoff-delete]
order: 320
---
# Engine Corrections…

Saves what you corrected against what the engine read, as a file to train the engine with.

## How to use it
1. Fix the takeoff as you go. See [Fix a takeoff](help:cad-guide-takeoff-corrections).
2. Click **Engine Corrections…**.
3. Pick where to save. The file name starts as "<takeoff name> engine corrections.json".
4. A message says "Engine corrections saved" and counts what was found, for example "3 lines deleted, 12 connections, 5 sizes".

## What counts
Lines deleted or drawn, systems, connections, sizes, lines moved or reshaped, heights set by hand, fittings, accessories, boxes and air devices deleted, moved or added, runouts, flex and collars. Each one is kept with before and after. A damper or accessory counts when it was added, taken off or changed, or moved 6" or more along its line. One that only shifted a hair when the line was worked out again is not a correction.

## Tips
- The file holds both takeoffs: the engine's and yours.
- If the takeoff was opened before AlmostCAD kept what the engine read, a window asks you to open the takeoff file the engine wrote (.json). It is kept from then on.
- Corrections are also written to a log as you make them, a moment after each edit.

## Where it is
{{ui:TAKEOFF › CHECK › ENGINE}}

{{show:takeoff.corrections}}
