---
program: jdcad
area: TAKEOFF
kind: guide
commands: [takeoff.play, takeoff.step, takeoff.all, takeoff.restart]
keywords: [replay, animate, read the takeoff, build takeoff, watch it build, speed, undo build, items built]
related: [cad-takeoff-play, cad-takeoff-step, cad-takeoff-all, cad-takeoff-restart, cad-guide-takeoff-checks]
order: 30
---
# Build the takeoff

Building reads the takeoff item by item and puts each one in 3D over the sheet. Duct lines, boxes, diffusers, grilles and units are the items. The checks run as it goes, so you see problems as they come in.

## Watch it build
1. Open the takeoff. It starts building by itself. The panel title says "TAKEOFF · READING".
2. Watch the outline on the sheet. It shows the item being read. The panel says "reading" and the item's name.
3. To pause, press {{key:Space}} or click **Pause**. Press {{key:Space}} to go on.
4. To go faster, pick **4x** or **16x** in the panel. **1x** is real speed.

## Go one item at a time
1. Click **Step** or press {{key:→}}. The next item builds.
2. Press {{key:←}} to take the last item away.
3. Click an item in the panel's list that is not built yet. The takeoff builds up to it.

Use it when you want to see exactly where something goes wrong. The panel's list marks the item being read, and the picked row stays in sight.

## Build it all
1. Click **Build All** or press {{key:End}}.
2. The panel says "N of N items built".

## Start again
1. Click **Reset** or press {{key:Home}}.
2. Nothing is built. Your edits are not lost. They are still in the takeoff and show again when you build it.

## What to know
- Send to AlmostCAM, Export Takeoff List and most checks use what is built. Build All before them.
- Each Step, Build All and Reset is one step in Undo. A run of Play is one step, taken when it stops.
- Escape pauses a running build.

## Tips
- When it stops, the checks run again. Go on to [Find and fix problems](help:cad-guide-takeoff-checks).
