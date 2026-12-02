---
program: jdcad
area: DESIGN
kind: command
commands: [sk.line]
keywords: [polyline, draw line, segment, straight line, tangent arc, L key]
related: [cad-sk-rect, cad-sk-arctangent, cad-sk-dim, cad-guide-sketching]
order: 110
---
# Line

Line draws straight lines, one after another, and a tangent arc when you drag from the end of the last line.

## How to use it
1. In a sketch, click **Line** or press {{key:L}}.
2. Click where the line starts. Nothing is made yet: the first click only sets the start.
3. Click where it ends. The line is made, and the next line starts from that point.
4. Keep clicking to chain more lines. To make an arc instead, press on the last point and drag. The arc leaves the last line tangent.
5. Press {{key:Esc}} or double-click to stop the chain.

The chain also stops by itself when you click back on its start point, or on a point where other lines already meet.

## What the colors and symbols mean
While you draw each line, AlmostCAD shows what the line is about to be:
- **Red line.** The line is level (along the sketch's X axis). A red dashed line runs on past the cursor to the edge of the screen, and the Horizontal symbol sits beside the line.
- **Green line.** The line is plumb (along the sketch's Y axis). A green dashed line runs on, and the Vertical symbol sits beside the line.
- **Perpendicular or parallel symbol.** The line is square to the line before it (the symbol sits in the corner) or parallel to it. The line keeps its blue color.
- **No color and no symbol.** The line is at a free angle.

The cue shows when the cursor is close to level or plumb (about 10 pixels and 12 degrees). A point or midpoint that catches the cursor first decides where the line ends, and the colors then show only if that point is level or plumb with the start. It is only a guide: nothing of it is saved or printed.

## Typing a size
The **Length** box sits on a dimension beside the line, and the **Angle** box sits on an arc that runs from the sketch's X axis to the line. Start typing a number to fill Length. Press {{key:Tab}} to move to Angle (in degrees). Press {{key:Enter}} to place the line. A typed length becomes a dimension on the line. You can type fractions, like 3 1/2.

The Angle box reads 0 to 180, on the side the cursor is on: the angle is measured up from the X axis when the cursor is above it, and down from the X axis when the cursor is below it. A typed angle goes to the same side, so with the cursor below the axis, 30 draws a line 30 degrees below it. Type 0 or 180 for a level line and 90 for a plumb one, and the line gets the horizontal or vertical constraint.

## What it adds for you
- A line that is level or plumb gets a horizontal or vertical constraint when the red or green line shows.
- A line that snaps square or parallel to the line before it gets a perpendicular or parallel constraint.
- A click on an existing point or line ties the new line to it.

## Tips
- A click then {{key:Esc}} leaves nothing behind.
- To close a shape, click back on the first point. Then you can use [Extrude](cmd:extrude) on it.
- Use [Tangent Arc](cmd:sk.arcTangent) when you want to start an arc from the end of a line without dragging.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} · key {{key:L}}

{{show:sk.line}}
