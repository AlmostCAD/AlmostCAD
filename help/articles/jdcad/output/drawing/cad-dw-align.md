---
program: jdcad
area: DRAWING
kind: command
commands: [dw.alignLeft, dw.alignCenter, dw.alignRight, dw.alignTop, dw.alignMiddle, dw.alignBottom, dw.distributeH, dw.distributeV, dw.alignAlong]
keywords: [align, align left, align top, align center, distribute, space evenly, line up labels, line up tags, line up notes, MLEADERALIGN, MLA]
related: [cad-dw-labelleader, cad-dw-tag, cad-dw-spot]
order: 148
---
# Align and Distribute

These line up the words of several things on the sheet at once: duct labels and tags, notes, spot elevations and balloons. Leaders stretch to the new place. An attached end stays on what it names, and a free end stays put.

## How to use them
1. Pick two or more labels, tags, notes, spot elevations or balloons. Ctrl-click or Shift-click to add to the pick.
2. Click **Align Left**, **Align Top** or **Distribute Horizontally** in {{ui:DRAWING › DRAWING › ALIGN}} (the rest are in the group's menu), or right-click one of them and pick **Align**:
   - **Align Left** / **Align Right**: to the leftmost left side, or the rightmost right side.
   - **Align Center**: to the middle of them all, across.
   - **Align Top** / **Align Bottom**: to the topmost top, or the lowest bottom.
   - **Align Middle**: to the middle of them all, up and down.
   - **Distribute Horizontally** / **Distribute Vertically**: three or more, spaced with equal gaps. The first and last stay.

Each one is one step in Undo. If they are lined up already, a note says so.

## Align Along a Line
**Align Along a Line** (type MLA) puts their words on a line you draw, at any slant.
1. Pick two or more.
2. Click **Align Along a Line**, then click where the line starts and click its way. Hold Shift for a level or plumb line.

Each one moves square to the line. Their order along it stays.

## Good to know
- What lines up is the words: a label's box, a note's lines, a spot elevation's words, a balloon's circle.
- Every label lined up stays where you lined it up from then on, the ones that did not move too. Reset Label puts one back where AlmostCAD places it.
- With Leader Auto, a label that lands close to what it names has no leader.

## Where it is
{{ui:DRAWING › DRAWING › ALIGN}} (the rest in the group's menu) · right-click › Align · type MLA for Align Along a Line

{{show:dw.alignLeft}}
