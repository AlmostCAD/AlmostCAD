---
program: jdcad
area: DESIGN
kind: command
commands: [sm.contour]
keywords: [contour, profile sheet, bent profile, channel, sheet from open sketch, brake shape]
related: [cad-guide-sheet-metal-basics, cad-sm-flange, cad-sm-rules]
order: 20
---
# Contour Flange

Contour Flange makes a sheet metal part from an open sketch of lines and arcs. It is the quick way to make a channel, a Z or an angle.

## How to use it
1. Sketch the cross-section as an open line of connected lines and arcs. Finish the sketch.
2. Click **Contour Flange**.
3. Click the sketch lines (all of them, in one go).
4. Pick the **Rule**, **Thickness Side** and **Direction**, and type the **Distance**.
5. Click OK.

Sharp corners in the sketch become bends with the rule's bend radius.

## Options
| Option | What it does |
| --- | --- |
| Profile | The open sketch lines and arcs. |
| Rule | The sheet metal rule: thickness, K factor, bend radius. |
| Thickness Side | **Side 1**, **Side 2** or **Center**: which side of the sketch line the metal grows to. |
| Direction | **One Side** or **Symmetric**: how the length is taken. |
| Distance | The length of the part. Starts at 6 in. |
| Flip Direction | Turns it the other way. |
| Operation | **New Body** or **Join**. |

## Tips
- Check the sketch is one connected run. Lines and arcs whose ends meet are one run, even when you drew each line on its own.
- When the sketch is not one run, the flange stops and says why: the sketch is a closed loop (use [Flange](cmd:sm.flange) on it for a flat part), it branches where three curves meet, or it is in separate pieces. For separate pieces it lists the loose ends and how far apart the nearest two are, so you can find the gap.
- The sketch hides after the flange when Preferences has "Auto hide sketch on feature creation" ticked.
- To add more walls to the part later use [Flange](cmd:sm.flange) on its edges.

## Where it is
{{ui:DESIGN › SHEET METAL › CREATE}}

{{show:sm.contour}}
