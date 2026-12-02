---
program: jdcad
area: DESIGN
kind: command
commands: [sm.unfold]
keywords: [flatten, cut across bends, unfold in timeline, layout]
related: [cad-guide-sheet-metal-basics, cad-sm-refold, cad-sm-rip, cad-sm-flat]
order: 60
---
# Unfold

Unfold lays the sheet metal part flat in the model, so you can sketch and cut across the bends. Refold puts it back.

## How to use it
1. Click **Unfold**.
2. Click the **Stationary Face**: the face that stays where it is.
3. Click OK. Every bend unfolds.
4. Sketch and cut on the flat body: holes, slots, reliefs across a bend.
5. Click [Refold](cmd:sm.refold). The cuts are mapped back onto the bends.

The flat pattern keeps the exact cut shapes you made while flat.

## What you see
Dashed lines mark each bend on the unfolded body: green for up, orange for down, with grey lines for the bend extents.

## Tips
- This is different from [Create Flat Pattern](cmd:sm.flat). Create Flat Pattern shows the blank in its own view and leaves the model alone. Unfold changes the model in the timeline until you refold it.
- A box with closed corners won't unfold. [Rip](cmd:sm.rip) the corners first.

## Where it is
{{ui:DESIGN › SHEET METAL › MODIFY}}

{{show:sm.unfold}}
