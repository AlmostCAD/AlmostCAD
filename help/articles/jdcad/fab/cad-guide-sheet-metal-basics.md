---
program: jdcad
area: DESIGN
kind: guide
keywords: [gauge, k factor, k-factor, bend allowance, bend deduction, brake, relief, sheet metal rules, plasma, dxf, make a part, first sheet metal part]
related: [cad-sm-rules, cad-sm-flange, cad-sm-flat, cad-guide-flat-patterns, cad-sm-exportdxf]
order: 10
---
# Sheet metal basics

This guide takes you from a gauge to a flat blank on the plasma table. You work on the **SHEET METAL** tab in DESIGN.

## 1. Pick the gauge and the rules
Everything in sheet metal follows a **rule**. A rule holds the thickness, K factor, bend radius, bend relief, corner relief, miter gap, closed hem gap and hem deduction.

1. Click [Sheet Metal Rules](cmd:sm.rules).
2. Under **LIBRARY**, open **Galvanized steel**, click the gauge you use (for example **Galvanized steel 16 ga**) and click **Copy to Design**.
3. Click **Set Active**, then OK.

New sheet metal uses the active rule. If you never pick one, AlmostCAD starts with **Galvanized steel 20 ga**. The library also has Stainless steel, Aluminum and Carbon steel plate.

Thickness of the galvanized gauges in the library:

| Gauge | Thickness (in) | Gauge | Thickness (in) |
| --- | --- | --- | --- |
| 30 | 0.0157 | 18 | 0.0478 |
| 28 | 0.0187 | 16 | 0.0598 |
| 26 | 0.0217 | 14 | 0.0747 |
| 24 | 0.0276 | 12 | 0.1046 |
| 22 | 0.0336 | 10 | 0.1345 |
| 20 | 0.0396 | | |

> Warning: The library's K factor, reliefs and gaps are neutral starting values (K factor 0.44 for galvanized, 0.45 for stainless, 0.40 for aluminum). They are not measured on your brake. Bend a test piece, adjust the rule, and click **Save to Shop Library** so the measured rule is there next time.

## 2. How AlmostCAD figures a bend
The bend allowance is the bend angle (in radians) times the inside radius plus K times the thickness. A bigger K makes the flat blank longer. The flat pattern card lists the **BA** of every bend.

## 3. Make the base
1. Sketch a closed shape on a plane and finish the sketch.
2. Click [Flange](cmd:sm.flange) and click the shape. Pick the rule, the side and **New Body**.

Or sketch an open line of lines and arcs and use [Contour Flange](cmd:sm.contour) for a channel or a Z.

## 4. Add flanges, bends and hems
1. Click [Flange](cmd:sm.flange) again and click sheet edges. Set **Height**, **Angle** and **Bend Position**.
2. To fold a flat sheet along a sketched line, use [Bend](cmd:sm.bend).
3. To fold an edge back on itself, use [Hem](cmd:sm.hem): **Flat**, **Open**, **Rolled**, **Teardrop**, **Rope** or **Double**.
4. Where two flanges meet at a corner, use [Corner Closure](cmd:sm.corner) to close it: a symmetric gap, or one flange over the other (an open or half-open corner).

## 5. Reliefs and corners
Bend reliefs and corner reliefs come from the rule: **Bend Relief Shape** (**Round**, **Rectangular**, **Tear**, **None**), **Relief Width**, **Relief Depth (past bend)**, **Corner Relief** and **Corner Relief Size**. A mitered corner uses the **Miter Gap**. Change them in [Sheet Metal Rules](cmd:sm.rules).

## 6. Start from a box or a solid
If you modeled an ordinary body of even thickness, [Rip](cmd:sm.rip) its corners, then run [Convert to Sheet Metal](cmd:sm.convert). Sharp edges become bends.

## 7. Cut across bends (optional)
Use [Unfold](cmd:sm.unfold), sketch and cut while the part is flat, then [Refold](cmd:sm.refold). The cuts come back onto the bends.

## 8. Make the flat pattern
Click [Create Flat Pattern](cmd:sm.flat) and click the face that stays put. Read the card and check the size and bends. Details in [Flat patterns](help:cad-guide-flat-patterns).

## 9. Export for the plasma table
Click [Export DXF…](cmd:flat.exportDxf) (or [Export Flat Pattern DXF…](cmd:sm.exportDxf) from the model). Tick the layers you want and click **Export**. The layers are OUTER_PROFILES, INTERIOR_PROFILES, BEND_UP, BEND_DOWN, BEND_EXTENTS, ETCH and TEXT.

## Tips
- Duct fittings are different. Their patterns, seam and connector allowances come from AlmostCAM, not from these rules. See [Duct fittings in DESIGN](help:cad-guide-duct-fittings).
- Every size in a sheet metal feature can be a parameter, so you can change a height or a radius later and the part follows.
