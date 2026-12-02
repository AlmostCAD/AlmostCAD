---
program: jdcad
area: DESIGN
kind: command
commands: [section]
keywords: [cross section, section view, cut through, slice view, section plane, see inside]
related: [cad-measure, cad-guide-inspect]
order: 81
---
# Section Analysis

Section Analysis cuts the view of the model with a plane so you can see inside. It is only a view, and the model does not change.

## How to use it
1. Click **Section Analysis**.
2. Pick the **Plane**: an origin plane, a plane you made or a flat face.
3. Type an **Offset** to slide the cut along. Use **Flip** to look from the other side.
4. Click **OK**. The section stays on.

## Turning it off
Click **Section Analysis** again. You can also click the eye on the section row in the browser. AlmostCAD reminds you with "Section is on. Use Inspect > Section Analysis again (or Esc in Section) to turn it off."

## Tips
- Use it to check wall thickness and what is inside a shelled part or an assembly.
- Move the offset to look at a different slice.
- To get a number, use [Measure](cmd:measure) while the section is on.

## Where it is
{{ui:DESIGN › SOLID › INSPECT}}

{{show:section}}
