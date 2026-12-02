---
program: jductcam
area: Takeoff
kind: command
commands: []
keywords: [width, depth, length, quantity, side b width, side b depth, offset x, offset y, fractions, inside dimensions, inches, qty]
related: [cam-property-grid, cam-fitting-straight, cam-fitting-transition-offset, cam-troubleshoot-fitting]
order: 26
summary: The size boxes of an item: width, depth, length, quantity, and the second-end and offset boxes.
---
# Dimensions

The **DIMENSIONS — INSIDE, INCHES** section holds the sizes of the selected item. Every size is an inside dimension, in inches.

## The boxes

| Box | What it does |
| --- | --- |
| Width | The inside width. On a Transition or Offset the label is **Side A width**. |
| Depth | The inside depth. On a Transition or Offset the label is **Side A depth**. |
| Length | The length of the duct. This is the length along the airstream. |
| Quantity | How many of this item to cut. The pieces are copied that many times. |
| Side B width | Shown for a Transition only. The width at the far end. |
| Side B depth | Shown for a Transition only. The depth at the far end. |
| Offset X | Shown for a Transition and an Offset. How far the far end sits to the side. |
| Offset Y | Shown for a Transition and an Offset. How far the far end sits up or down. |

An Offset is a Transition whose far end is the same size as the near end. Its Side B boxes are not shown.

## How to type a size

1. Click the box.
2. Type inches, as a decimal or a fraction: `20.5`, `20 1/2`, `20-1/2` or `1/2`. A quote mark is ignored.
3. Press {{key:Enter}} to go to the next box.

The size boxes on the 3D preview change the same numbers. See [The 3D preview](help:cam-preview-3d).

## Tips

- A blank size, zero, or something the box cannot read counts as zero. An item with a zero width, depth or length is left out of the nest and the cut programs.
- The COMPUTED box shows the blank size and the **Coil fit** row. That row uses your real coil width from Shop Standards, not a fixed 60". If it says **OVER COIL — SPLIT**, shorten the item or see [A job that will not nest](help:cam-troubleshoot-nest).
- A side that is too small for the bend radius stops the job with "side too small for the bend radius".
- Quantity must be a whole number. An empty box counts as 1.
- Other fittings have their own boxes: elbows, square-to-round, boots and round parts. A radius elbow has **Width (turn)**, **Depth**, **Throat radius** and **Turn angle**. A square-to-round has **Base width**, **Base depth**, **Height** and **Round dia**.
- The size chips and the size bar on the quick entry line at the top of Takeoff set the width and depth in one step. See [The Takeoff screen](help:cam-takeoff-screen).

## Where it is

{{ui:Takeoff › property boxes › DIMENSIONS — INSIDE, INCHES}}
