---
program: jductcam
area: Takeoff
kind: reference
commands: []
keywords: [property grid, right panel, fields, computed, girth, blank each, coil fit, over coil, spare, specification, spec, auto, scope, bought out]
related: [cam-dimensions, cam-material-gauge, cam-connectors, cam-seam-construction, cam-job-metadata, cam-presets, cam-computed-box, cam-specs]
order: 25
summary: The column of boxes at the right of the Takeoff tab, section by section.
---
# The property boxes

The right-hand column of the Takeoff tab holds every setting of the selected item. It reads top to bottom as a form, and {{key:Enter}} jumps to the next box. When the column is longer than the window, a line at the bottom says how many more fields are below.

## Sections

| Section | What is in it |
| --- | --- |
| PRESET | A list of saved settings and a SAVE AS… button. See [Specification presets](help:cam-presets). |
| DIMENSIONS — INSIDE, INCHES | Width, Depth, Length, Quantity, and for some fittings the second end, offsets, angles and other sizes. See [Dimensions](help:cam-dimensions). |
| MATERIAL | Gauge and Material. See [Gauge and material](help:cam-material-gauge). |
| CONNECTORS | Side A conn., Side B conn., Drive on. See [Connectors](help:cam-connectors). |
| SEAM & CONSTRUCTION | Lock, Construction, Cut on, Pressure class, Spec and Job spec. See [Lock, construction and pressure](help:cam-seam-construction). |
| JOB METADATA | Piece #, Location / Zone, Liner, Special instr., Bought out. See [Job details and scope tags](help:cam-job-metadata). |
| SCOPE | Drawing, Floor, System, Change order, User 1, User 2. See [Job details and scope tags](help:cam-job-metadata). |
| COMPUTED | Read-only numbers. See [The COMPUTED box](help:cam-computed-box). |

Every box edits the item selected in JOB ITEMS. Other items are not touched.

## Auto (spec)

The Gauge, Side A and Side B connector, Lock and Construction lists each start with **Auto (spec)**. A field left on Auto takes the answer from the item's spec for its size. Under the spec boxes, small lines say what each Auto field turned into and why. See [Specs and Auto](help:cam-specs).

## Tips

- The sizes are **inside** dimensions in inches.
- A box takes a decimal ("20.5") or a fraction ("20 1/2" or "20-1/2").
- A change updates the preview, the flat patterns, the nest and the cut programs after a short pause.
- Boxes that do not apply to the fitting are not shown. A custom part from a drawing, for example, has no connectors.
