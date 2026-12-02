---
program: jductcam
area: Nest
kind: reference
commands: []
keywords: [cut order, sequence, cutting order, holes first, separation last, labels order, which piece first, program order, alt up, torch simulation]
related: [cam-nesting, cam-nest-manual-layout, cam-gcode-output, cam-piece-label]
order: 101
summary: The order the torch cuts the pieces of a sheet, and what the CUT ORDER list on the Nest tab does.
---
# The cut order

Each sheet is one cut program, and the program cuts in a fixed order.

## The order

1. **Each part in turn**, in the order the nest placed them on the sheet.
2. **Holes first.** If a part has holes, each hole is cut before the part's outer outline. Holes are cut counter-clockwise.
3. **The outer outline** of the part, cut clockwise.
4. The next part.
5. **The separation cut last.** One vertical cut across the full coil width. On work cut to the mill edge, shared slits between neighbors are cut just before it.
6. **Park.** The torch rapids to the park position and the program ends.

Each cut starts with the torch off, rapid to the first point of the contour, torch on, the cut, torch off.

## Labels

The piece labels and the CUT LIST report follow the same order, sheet by sheet, so the stack of labels matches the order the pieces fall.

## The CUT ORDER list on the Nest tab

The right side of the Nest tab has a **CUT ORDER** list for the sheet. Click a part in it to find the part on the sheet. **Alt+Up** and **Alt+Down** move a part earlier or later. The **CUT ORDER** button in the tool row shows the pierce numbers and the torch travel on the sheet. **TORCH SIMULATION** plays the cut with SIMULATE, PAUSE and the 1×, 10× and 50× speeds.

> Warning: Moving a part in the CUT ORDER list changes the list and the simulation only. It does not change the G-code. The cut programs are written in the nest's own order.

## With a hand layout

A hand layout is written part by part in the order the pieces are in the layout. Check the program on the Cut Programs tab. See [Moving pieces on the sheet](help:cam-nest-manual-layout).

## Tips

- Read the order yourself on the Cut Programs tab. Each part is a block from G00 to M05.
- The separation cut is last so the nest stays on the coil until every part is cut.
