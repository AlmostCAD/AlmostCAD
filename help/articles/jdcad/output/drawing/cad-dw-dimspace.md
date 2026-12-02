---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dimSpace]
keywords: [dimension space, dimspace, space dimensions, even spacing, stack dimensions, line up dimensions, dimension lines evenly, baseline spacing]
related: [cad-dw-dim, cad-dw-dimbaseline, cad-dw-dimordinate, cad-dw-align]
order: 152
---
# Dimension Space

Dimension Space evens out the gaps between dimensions. Pick a base dimension and the ones to space. They go out from the base evenly, or line up with it.

## How to use it
**With the dimensions picked first**
1. Pick two or more dimensions. Ctrl-click or Shift-click to add to the pick.
2. Click **Dimension Space**.
3. Click the one to space the others from (the base). They are spaced at once.

**With nothing picked**
1. Click **Dimension Space**.
2. Click the base dimension.
3. Click each dimension to space. Click one again to leave it out.
4. Press {{key:Enter}} or **Space Them**.

## The dialog
**Spacing**: how far apart their dimension lines go.
- **Auto (3/8", as Baseline)**: the start.
- **1/4"**, **1/2"**, **5/8"**, **3/4"** or **1"**.
- **In line with the base (0)**: lines them all up with the base.

## Good to know
- Linear dimensions are spaced when they run the same way as the base. Angles and arc lengths are spaced when they share its center.
- Each one stays on its side of the base and keeps its order.
- A dimension that does not qualify is left as it is, and a note says how many were spaced.
- It is one step in Undo.

## Where it is
{{ui:DRAWING › DRAWING › DIMENSIONS}} (in the group's menu)

{{show:dw.dimSpace}}
