---
program: jdcad
area: DESIGN
kind: guide
commands: [sk.ellipse, sk.ellipseArc, sk.conic, sk.cspline, sk.lineMid, sk.text, sk.explodeText, sk.autoConstrain, sk.underList]
keywords: [ellipse, conic, spline, text, lettering, part marking, autoconstrain, fully define, under constrained]
related: [cad-guide-sketching, cad-sk-ellipse, cad-sk-conic, cad-sk-cspline, cad-sk-text, cad-sk-autoconstrain, cad-sk-underlist]
order: 5
---
# Sketch curves, text and AutoConstrain

This guide covers the sketch's freeform curves, text, and the two tools that help you fully define a sketch.

## Curves beyond lines and arcs
- [Ellipse](cmd:sk.ellipse) and [Elliptical Arc](cmd:sk.ellipseArc): click the center, the end of one axis, then how wide it is the other way. Dashed axis lines come with it; constrain them to level or turn the ellipse. [Sketch Dimension](cmd:sk.dim) gives its major or minor radius.
- [Conic Curve](cmd:sk.conic): two ends and a shoulder point, with Rho (0.05 to 0.95) for how full it is. Double-click it to change Rho.
- [Control Point Spline](cmd:sk.cspline): click control points; drag them later to reshape it. Click the first point again to close it.
- [Midpoint Line](cmd:sk.lineMid): a line from its middle out both ways.

All of them make profiles with lines and arcs around them, and come out of Extrude, Revolve and cuts as smooth faces.

## Joining the curves smoothly
[Tangent](cmd:sk.c.tangent) works on the new curves:
- an ellipse or elliptical arc with a line, circle, arc or another ellipse;
- a conic curve or a control point spline at an end it shares with a line or an arc.

A point can sit on an ellipse ([Coincident](cmd:sk.c.coincident)); on a conic or a control point spline, use its ends.

## Text
[Text](cmd:sk.text) writes words in a sketch, on one line or in a frame on several lines. Pick a font, the height, spacing and angle. The letters are outlines with their holes, so they extrude, cut and emboss; a click on one letter in Extrude picks the whole text. Double-click a text to change it. [Explode Text](cmd:sk.explodeText) turns it into lines and curves.

For marking parts on the plasma table or the laser, pick the font **Shop Single Stroke**: its letters are single lines, not outlines.

## Fully defining a sketch
1. Draw the shape roughly.
2. Click [AutoConstrain](cmd:sk.autoConstrain). It finds the constraints the sketch almost keeps within a tolerance, and with **Add Dimensions** the dimensions that fully define it. Untick what you do not want and click OK.
3. Open the [Under-Constrained List](cmd:sk.underList) to see what can still move. Click a row to pick it, then dimension or constrain it.

To have AutoConstrain run each time you finish a sketch, tick **AutoConstrain on Finish** in the SKETCH PALETTE.

## With the AI
The AI's sketch tools take ellipses, elliptical arcs, conic curves, control point splines, midpoint lines and text, and can run AutoConstrain on the sketch they make.
