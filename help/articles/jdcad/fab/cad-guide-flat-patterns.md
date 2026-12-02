---
program: jdcad
area: DESIGN
kind: guide
keywords: [flat pattern tab, blank, unfold, bend table, dxf, plasma, check flat, developed length]
related: [cad-sm-flat, cad-flat-exportdxf, cad-flat-finish, cad-sm-exportdxf, cad-guide-sheet-metal-basics]
order: 40
---
# Flat patterns

A flat pattern is the part unfolded into the blank you cut. This guide makes one, checks it, exports it, and explains the **FLAT PATTERN** tab.

## 1. Make it
1. Make sure the part is sheet metal (made with [Flange](cmd:sm.flange), [Contour Flange](cmd:sm.contour) or [Convert to Sheet Metal](cmd:sm.convert)).
2. Click [Create Flat Pattern](cmd:sm.flat).
3. Click the face that stays in place (the stationary face). The rest unfolds around it.

You can also right-click a sheet metal body and pick **Create Flat Pattern**, or double-click a row under **Flat Patterns** in the Browser.

## 2. Check it
The card shows:
- The size across the blank, in decimal and fractional inches.
- The rule name, **T** (thickness), **K**, the rule's **Hem deduction** when it has one, and the number of bends.
- A table of the bends: **#**, **Dir** (UP or DOWN), **Angle**, **Radius** and **BA**. When a bend is a fold of a hem, a **Hem** column names it (for example **Flat**, or **Double 2** for a double hem's second fold).
- Any warnings.

Check these before you cut:
1. The size is what you expect. If it is off, check the rule's K factor and radius in [Sheet Metal Rules](cmd:sm.rules).
2. Every bend is the direction you want. Green dashed lines are **Bend up**, orange are **Bend down**.
3. Read every warning. Examples: "The flat pattern overlaps itself", "A closed (360°) bend needs a rip before it can be flattened", "A bend radius is smaller than the sheet thickness".
4. For a closed box, [Rip](cmd:sm.rip) the corners and look again.
5. Use **Measure** on the INSPECT group to check a length.

### Hems in the flat pattern
A hem's folds unfold like any bend, by the rule's K factor. If your shop takes a hem's length off a chart, put that number in the rule's **Hem Deduction** ([Sheet Metal Rules](cmd:sm.rules)): flat and double hems then take their flat length from it. See [Hem](help:cad-sm-hem).

## 3. The FLAT PATTERN tab
It appears only while you are in a flat pattern.

| Group | Button | What it does |
| --- | --- | --- |
| EXPORT | [Export DXF…](cmd:flat.exportDxf) | Saves the blank as a DXF. |
| INSPECT | Measure | Measures on the blank. |
| SETUP | [Sheet Metal Rules](cmd:sm.rules) | Opens the rules. The blank updates when you change them. |
| FINISH | [Finish Flat Pattern](cmd:flat.finish) | Returns to the model. |

## 4. Export it
1. Click [Export DXF…](cmd:flat.exportDxf). From the model you can use [Export Flat Pattern DXF…](cmd:sm.exportDxf) instead, or **File › Export › Flat Pattern DXF…**.
2. Choose the options:
   - **Rotate so the longest straight edge runs along X** (on).
   - **Bend lines** (on), **Bend extent lines**, **Bend notes** (off). A bend note gives UP or DN, the angle and the radius, and names a hem's fold, for example UP 180° R0.005 FLAT HEM.
   - **Part mark** and **Bend scribe marks** on ETCH.
   - **Inches** or **Millimeters**.
3. Read the clean-up line in the window: it says what the clean-up did, or "Clean-up: nothing drawn twice".
4. Click **Export**, name the file and pick the folder.

Layers in the file: OUTER_PROFILES, INTERIOR_PROFILES, BEND_UP, BEND_DOWN, BEND_EXTENTS, ETCH and TEXT.

## 5. Go back
Click [Finish Flat Pattern](cmd:flat.finish). The flat pattern stays under **Flat Patterns** in the Browser.

## Duct fittings are different
The flat patterns of duct fittings come from AlmostCAM, because it owns the seam and connector allowances and the notches. Use [Flat Patterns (AlmostCAM)](cmd:duct.flats). See [Duct fittings in DESIGN](help:cad-guide-duct-fittings).
