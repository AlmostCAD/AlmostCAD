---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dim]
keywords: [dimension, chain dimension, dots between dimensions, flip arrows, arrows outside, text on a leader, edge middle, midpoint, centerline, center line of a post, axis, center mark, short dimension text, text over the line, dimension offset, dimension grips, move dimension text, reset text position, measure, size, length, diameter, radius, angle, fraction, 1/16, annotate, smart dimension, dim, dli, dal, duct center line, duct wall, grid line, wall, locate duct, field dimension, parallel lines, distance across]
related: [cad-guide-drawing-dimensions, cad-drawing-edititem, cad-dw-settings, cad-guide-drawing-design-change, cad-dw-dimcontinue, cad-dw-dimbaseline, cad-dw-quickdim, cad-dw-dimordinate, cad-dw-dimarc, cad-dw-dimspace, cad-dw-dimbreak, cad-dw-dimjog]
order: 140
---
# Dimension

Dimension puts a size on a view: a length, an angle, a diameter or a radius. Dimensions are tied to the design, so they follow it when it changes.

## How to use it
Click **Dimension** (or press {{key:D}}), then pick what to measure.

**A length between two points**
1. Click the first point. Points light up at ends, edge middles (a triangle), circle centers and centerlines (a diamond, with the centerline lit).
2. Click the second point.
3. Move the cursor to place the number and click. Where you put it decides the direction: beside the part for a vertical size, above or below for a horizontal one, in between or off a corner for an aligned size. Two points level with each other always give a horizontal size, and two plumb a vertical one.

**The length of one line**
1. Click the line.
2. Click to place the number.

**The distance across two parallel lines**
1. Click one line where you want the dimension to start, like a grid line.
2. Click a second line parallel to it, within a degree, like a duct's center line. Lines that lie on each other give "Those lines lie on each other".
3. Click to place the number. It measures square across the two lines.

**An angle**
1. Click one line, then click a second line that is not parallel.
2. Click to place the angle.

**A circle or arc**
1. Click the circle.
2. Click to place the number. A full circle gets a diameter (Ø). An arc gets a radius (R).

Press {{key:Esc}} to start over, and again to leave.

## Edge middles and centerlines
A length can start or end at the middle of an edge, a straight one or an arc, like the middle of a plate's top edge or of a lifting eye's round top. It lights a triangle there.

It can also stand on a centerline. A diamond shows the point and the centerline lights up dashed:
- the axis of a round post, pipe or hole seen from the side, from one end of the round face to the other
- either line of a [Center Mark](cmd:dw.centermark). The dimension measures to the mark's center.
- a [Centerline](cmd:dw.centerline) drawn on the view. One drawn on a round face's axis stands on that axis.

A dimension on a round face's axis follows the design. Move the post and it reads the new distance. Make the post taller and it stays at the same part of its length.

## Where the number goes on a short length
When the number fits between the extension lines but the arrows do not, the number stays between them and the arrows flip outside, pointing in. A chain of short steps reads that way, each number over its own step. In a chain (lengths on one row, each starting where the last one ends) that is too tight for arrows, the steps meet at small dots and arrows stand only at the chain's two ends, outside, pointing in. A step whose arrows you set in Edit or with **Flip Arrows** keeps them.

When a length is too short even for its number, the number goes past its end. If that would write over the next dimension in a chain, it goes past the start instead. If neither end is clear, it goes over the line with a short leader, on the side away from the part.

Drag the number's grip to put it where you want it. On a short length you can slide it past either end, and the line runs on under it. Slide it over the line and it rides above it with a leader. Hold {{key:Alt}} while you drag the number to take it off the line onto a leader; after that it goes wherever you drop it.

Right-click a length for **Flip Arrows** (arrows inside or outside the extension lines) and **Text on a Leader**. **Reset Text Position** puts the number back. [Edit](cmd:drawing.editItem) has **Text Position** and **Arrows** to pick them, and **Offset** to set exactly how far the line stands out.

## On a duct plan
On a shop drawing's duct plan, Dimension snaps to the duct itself and to the background, to locate duct in the field:
- a duct's center line and its two walls, on each straight
- a duct line's ends and bends
- the middle of an air device, a box or a unit
- the background's grid lines and walls, and its other lines as before

The pointer names what it snaps to, like "SA-1 center line", "SA-1 wall", "SA-1 end", "SA-1 bend", "S-3", "Grid line" or "Wall". Grid lines and walls are there to snap to when the plan's background shows them.

A dimension on the duct follows it. Move or resize the duct, here or in TAKEOFF, and the dimension moves with it and reads the new distance. A grid line or wall stays where it is. If the duct is deleted, the dimension stays on the sheet at its last spot and the view is flagged in the browser as orphaned. Undo the delete and the dimension goes back on the duct.

Duct, air devices, boxes and units that Temporary Hide/Isolate hides are not snapped to.

## How the number reads
Dimensions are true fractions, not decimals: 36 1/16, never 36.0625. The fraction is rounded to the drawing's **Linear Precision** (1/16 to start) and reduced, so 8/16 reads 1/2. The **Dimension text** setting decides whether the number is bare (34 11/16), has "in" after it (36 1/16in), has an inch mark, or is in feet and inches (10'-4 1/2"). A new drawing starts with "in" for sheet metal and bare numbers for steel frames. Set it in [Document Settings](cmd:dw.settings).

## Grips
Click a dimension to pick it. Grips show on it:
- **Its words** (a diamond). On a length with its words inside the line, drag them along it and the line comes with them. Drag across to move the line nearer or farther. On a length too short for its words, slide them along it, past either end or over the line. On any other dimension, drag the words where they go.
- **Its dimension line** (a square at each arrow, on a length). Drag it nearer or farther. It moves square to itself.
- **The ends of its extension lines** (a square at each point it measures, on a length; at its point, on an ordinate). Drag one to another point. It snaps the way Dimension does, and on a duct plan it then stands on what it snapped to. Dropped where nothing snaps, it stays there.

Each drag is one step in Undo. {{key:Esc}} while dragging leaves it where it was. Right-click a length whose words were moved and pick **Reset Text Position** to put them back in the middle. A distance across two parallel lines has no grips at its ends.

## With AI control
An AI app connected through AI control adds lengths the same way: to corners, edge middles, hole centers and centerlines, or to "the centerline of" a round post, pipe or hole it names by a point on it. It says which side the dimension goes and how far out, in inches on the paper, from what the dimension measures, not from the whole view. With no distance given, the first dimension goes 1/2" out and each next one 3/8" further, clear of the others. It can also add a chain (points in order: one length a step, all on one row), ordinate dimensions (an origin - a point on the part, or any point - then points, their numbers in one row beside the part), say where a length's number goes (along the line, past an end, over the line or on a leader) and which way its arrows point, and break a dimension's lines where other lines cross them, as [Dimension Break](cmd:dw.dimBreak) does. It changes a dimension already on the sheet by its number in the list: its exact offset, its number's place, its arrows and its breaks. See [AI control](help:suite-ai-control).

## Tips
- Change one dimension with [Edit](cmd:drawing.editItem): type your own text, add a suffix, or give it its own precision.
- If the design changes so a dimension's edge is gone, the dimension keeps its last spot and the view is flagged in the browser. See [what follows a design change](help:cad-guide-drawing-design-change).

While you place a length, the preview is red when it will be horizontal, green when vertical and black when aligned. The dimension you place is black as always. Continue and Baseline show the same colours.

## Where it is
{{ui:DRAWING › DRAWING › DIMENSIONS}} · key {{key:D}}, or type DIM on the sheet

{{show:dw.dim}}
