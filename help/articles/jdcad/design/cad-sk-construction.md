---
program: jdcad
area: DESIGN
kind: command
commands: [sk.construction]
keywords: [construction line, construction geometry, reference line, dashed line, centerline, X key, linetype]
related: [cad-sk-line, cad-sk-mirror, cad-guide-sketching]
order: 140
---
# Normal / Construction

Normal / Construction turns sketch curves into construction lines (dashed, orange) and back. A construction line helps you draw and dimension, but it is not part of the shape.

## How to use it
1. In a sketch, select the curves.
2. Click **Normal / Construction** or press {{key:X}}.
3. Press it again to turn them back to normal.

If nothing is selected, AlmostCAD says "Select sketch curves first".

## Tips
- Use a construction line for a mirror line, a bolt circle or a centerline.
- Construction curves are not used as profiles when you extrude.
- In a DXF export, construction curves go on their own layer.

## Where it is
{{ui:DESIGN › SKETCH › LINETYPE}} · key {{key:X}}

{{show:sk.construction}}
