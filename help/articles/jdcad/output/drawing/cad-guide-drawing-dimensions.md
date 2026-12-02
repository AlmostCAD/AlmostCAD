---
program: jdcad
area: DRAWING
kind: guide
commands: []
keywords: [dimension, fractions, 1/16, precision, inch mark, in suffix, decimal, dimension style, override, TYP, angle dimension, hole dimension, diameter]
related: [cad-dw-dim, cad-drawing-edititem, cad-dw-settings, cad-guide-drawing-design-change]
order: 3
---
# Dimension a drawing

Dimensions on a drawing read like a tape reads: true fractions, never decimals. They are tied to the model, so they stay right when it changes.

## How the numbers read
- 36 1/16, not 36.0625. The fraction is stacked, with the 1 over the 16.
- The fraction is rounded to the drawing's **Linear Precision** and then reduced. At 1/16, 8/16 reads 1/2.
- Linear Precision can be 1/2, 1/4, 1/8, 1/16, 1/32, 1/64 or 1/128. New drawings start at 1/16 (or what you set in Preferences > Drawing).
- Angles are in degrees, with 0 to 8 decimal places (**Angular Precision**).
- Diameters start with Ø and radii with R. A hole size given once for several holes can show a count, like 2X Ø13/32.
- **Dimension text** decides the ending: bare numbers (34 11/16, for steel), "in" (36 1/16in, for sheet metal) or an inch mark (").

## Put a dimension on
1. Click [Dimension](cmd:dw.dim) or press {{key:D}}.
2. Pick what to measure:
   - Two points: click one, then the other.
   - A line: click it.
   - An angle: click one line, then another that is not parallel.
   - A circle or arc: click it.
3. Click where the number goes. Where you put it decides whether the size is horizontal, vertical or aligned. While you place it, the dimension shows in red when it will be horizontal, in green when it will be vertical, and in black when it is aligned: the same colors as the level and plumb cue of the drafting tools. The dimension you place is always black, and never saved or printed in color.
4. Keep going. Press {{key:Esc}} when done.

Dimension a view with the points that light up: ends, midpoints and circle centers.

## Change a dimension
1. Double-click it, or select it and use [Edit](cmd:drawing.editItem).
2. Type your own text in **Override**, add a **Suffix** (like TYP), pick a **Linear Precision** or **Units** for just this one, or change its **Direction**.
3. Click **OK**.

To put a dimension back on the drawing's settings, right-click it and choose **Restore**.

## Change them all
Open [Document Settings](cmd:dw.settings) and change **Dimension text**, **Linear Precision** or **Angular Precision**. Every dimension that has no setting of its own follows. You can see the two precisions in the browser too, under Document Settings.

## They follow the design
A dimension is tied to the edges and points it was made on. Change the model and the number changes with it. If the edge it was tied to is gone, the dimension holds its last position and the view is flagged. See [what follows a design change](help:cad-guide-drawing-design-change).

## Tips
- Leave a gap between views for dimensions.
- Drag a dimension to move its text. Move a view and its dimensions go with it.
- Use [Center Mark](cmd:dw.centermark) and [Centerline](cmd:dw.centerline) for hole centers and axes.
