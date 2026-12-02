---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dl.region, dw.dl.hatch, dw.dl.mask, dw.dl.boundary]
keywords: [filled region, fr, hatch, bh, bhatch, pattern, solid fill, crosshatch, diagonal, brick, concrete, earth, steel, sand, masking region, mr, wipeout, hide what is under, boundary, bo, pick inside, internal point, pick shape, pattern scale, pattern angle]
related: [cad-guide-draft-on-sheet, cad-dw-dl-rect, cad-dw-dl-pline]
order: 60
---
# Filled Region, Hatch, Masking Region and Boundary

## The three ways round a region
Each region tool's window has **Boundary**:
- **Draw**: click its corners. **A** makes the next part an arc and **L** makes it straight again. **Backspace** takes back a corner. **Enter** or **C** closes it.
- **Pick Inside**: click inside an area closed in by lines. They can be the drafting or a view's own lines: a duct's sides, the walls. Islands inside it are left out.
- **Pick Shape**: click a closed drafting shape, such as a rectangle, a circle, a polygon or a closed polyline.

## Filled Region (FR)
Filled solid or with a pattern. It starts as **Solid fill** in the color picked, with a **Boundary Line** of Thin Lines (or None).

## Hatch (BH)
The same fill with a pattern. It starts with **Pick Inside**, the pattern **Diagonal up**, and no line round it.

## The patterns
Solid fill, Diagonal up, Diagonal down, Crosshatch, Diagonal crosshatch, Horizontal, Vertical, Grid 1/4", Steel, Brass / bronze, Plastic / rubber, Fire brick, Marble, Brick, Earth, Dots, Sand, Concrete, Honeycomb and Zigzag. They are paper-sized, as drafting patterns are. **Pattern Scale** makes a pattern bigger or smaller, and **Pattern Angle** turns it.

## Masking Region (MR)
A white region that hides what is under it on the sheet: a view's lines, the background. Drafting and labels still show over it. It has no line round it unless you pick one. When it is picked, a dashed outline shows where it is.

## Boundary (BO)
Click inside an area closed in by lines. A closed polyline is drawn round it, and round each island in it.

## Where they are
{{ui:DRAWING › DRAFT › REGION}} (Boundary in the menu) · the keys FR, BH, MR, BO

{{show:dw.dl.region}}
