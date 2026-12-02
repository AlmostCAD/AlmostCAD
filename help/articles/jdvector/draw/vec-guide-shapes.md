---
id: vec-guide-shapes
title: Shapes: Rectangle, Ellipse, Polygon and Star
program: jdvector
area: Tools
kind: guide
commands: [tool.rect, tool.ellipse, tool.polygon, tool.star]
keywords: [rectangle, square, rounded corner, corner radius, ellipse, circle, hole, polygon, star, sides, points, type the size]
related: [vec-guide-transform, vec-guide-outline-stroke, vec-guide-dxf, vec-guide-guides]
order: 12
summary: Draw a rectangle, circle, polygon or star by dragging or by typing its size, and what Alt, Shift and the arrow keys do.
---
# Shapes: Rectangle, Ellipse, Polygon and Star

The four shapes live in one button on the tool strip. Click its triangle to pick one.

## Two ways to draw
- **Drag.** The shape follows the pointer. {{key:Space}} moves the shape while you drag. {{key:Esc}} drops it.
- **Click without dragging.** A box asks for the size. Type it, press {{key:Enter}} and the shape is made. The box starts with the numbers you used last. Sizes take shop notation: 3-1/8, 2'-6", 25mm.

Where a click puts the shape: for the Rectangle and Ellipse the click is the top-left corner. For the Polygon and Star it is the center. Hold {{key:Alt}} when you click and it is the center for all of them.

## Rectangle ({{key:M}})
- Drag corner to corner. {{key:Alt}} draws from the center, {{key:Shift}} makes a square.
- The box (**RECTANGLE**) asks for Width, Height and **Corner radius**. A radius of 0 is square. It can be at most half the shorter side. The corners are true arcs.
- The options bar has **Corner radius** too.
- While dragging: {{key:Up}} and {{key:Down}} change the corner radius, {{key:Left}} makes it 0 and {{key:Right}} the most the box allows.

## Ellipse ({{key:L}})
- Drag across the box. {{key:Alt}} draws from the center, {{key:Shift}} makes a circle.
- The box (**ELLIPSE**) asks for Width and Height. Type the same number for a circle.

## Polygon
- Drag out from the center. {{key:Shift}} keeps it upright.
- The box (**POLYGON**) asks for **Radius** (center to a corner) and **Sides**. Sides run from 3 to 100. The default is 6.
- While dragging: {{key:Up}} and {{key:Down}} add and remove sides. The options bar has **Sides**.

## Star
- Drag out from the center. {{key:Shift}} keeps it upright.
- The box (**STAR**) asks for **Outer radius** (to the tips), **Inner radius** and **Points**. Points run from 3 to 100. The default is 5.
- While dragging: {{key:Up}} and {{key:Down}} add and remove points, {{key:Ctrl}} keeps the inner radius and {{key:Alt}} makes the sides straight. The options bar has **Points** and **Inner ratio**.

The Polygon and the Star have no key. Pick them from the tool strip.

## Change a shape after
These are live shapes. Select one and the Properties panel shows its **Shape** section: the corner radius of a rectangle, the sides of a polygon, the points and radii of a star. To turn a shape into a plain path you can edit point by point, use [Expand Shape](cmd:object.expandShape) in the Object menu. After that the radius and sides can no longer be changed.

> Tip: A hole is a circle drawn inside the part. In the DXF it goes out as one CIRCLE. See [DXF files for the plasma table](help:vec-guide-dxf).
