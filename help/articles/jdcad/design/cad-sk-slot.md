---
program: jdcad
area: DESIGN
kind: command
commands: [sk.slot]
keywords: [slot, slotted hole, obround, stadium, center to center slot]
related: [cad-sk-circle, cad-extrude, cad-sk-dim]
order: 122
---
# Center to Center Slot

Center to Center Slot draws a slot, a long hole with round ends. You click the centers of the two ends, then set the width.

## How to use it
1. In a sketch, click **Center to Center Slot**. It is in the menu under **CREATE** in the SKETCH tab.
2. Click the center of one end.
3. Click the center of the other end.
4. Move the cursor out to set the width and click. The slot is made.

## The line between the centers
While you place the second center, the line from the first center shows the same cue as [Line](cmd:sk.line): red and a red dashed line when it is level, green when it is plumb.

## Typing a size
After the second click, a **Width** box follows the cursor. Type the width and press {{key:Enter}}. The typed width becomes a diameter dimension on the end arcs.

## What it adds for you
Two straight sides and two end arcs, joined with tangent constraints, and the two end arcs set equal. A dashed line joins the two centers. Dimension that line to set the slot length center to center.

## Tips
- Extrude the slot as a cut to make a slotted hole in a plate.
- Click the centers on existing points to line the slot up with them.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.slot}}
