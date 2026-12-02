---
program: jductcam
area: Takeoff
kind: command
commands: []
keywords: [gauge, material, galvanized, stainless, black iron, aluminum, thickness, ga, steel, feed]
related: [cam-materials, cam-property-grid, cam-gcode-output]
order: 27
summary: Pick the gauge and the material of an item.
---
# Gauge and material

The **MATERIAL** section has two lists.

## Gauge

The list starts with **Auto (spec)**, then 26, 24, 22, 20, 18 and 16 ga. A number sets the metal thickness the engine uses. It also sets the feed rate on the cut program, so a heavier gauge normally runs slower.

**Auto (spec)** lets the specification pick the gauge from the pressure class. The line under the box tells you the pick and why. See [Specs and Auto](help:cam-specs).

## Material

Pick one of:

- Galvanized
- Stainless
- Black Iron
- Aluminum

The material picks the thickness table, the pounds per square foot used in the weight total, and the feed rates for the cut program. The feeds come from Shop Standards. See [Feed rates](help:cam-feeds) for the order they are looked up in.

## Steps

1. Select the item.
2. Pick the **Gauge**.
3. Pick the **Material**.
4. Check the weight in the job bar and the feed on the Cut Programs tab.

## Tips

- Mixing gauges and materials in one job works. Each sheet is cut off one coil, so the nest keeps one gauge and one material on every sheet. Each sheet's program runs at its own feed. The job report lists which sheets are which.
- A gauge with no feed in Shop Standards runs at the default feed and the job report warns you. Add the feed and prove it on a test cut.
- A gauge that a material's table does not have stops the job, and the message names the gauge and the table. The aluminum table, for example, has no 26 ga.
- The shipped gauge and feed numbers are neutral starting values marked VERIFY. Put your own measured values in Shop Standards before you cut.
- The gauge and material are printed together on the piece label.
- A preset saved with SAVE AS… keeps the gauge, but not the material. See [Specification presets](help:cam-presets).

See [Materials, gauges and feed rates](help:cam-materials) for what the tables hold.
