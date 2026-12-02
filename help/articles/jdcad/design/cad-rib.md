---
program: jdcad
area: DESIGN
kind: command
commands: [rib]
keywords: [gusset, stiffener, brace, support web, corner brace]
related: [cad-web, cad-extrude, cad-guide-patterns-pipes-construction]
order: 33
---
# Rib

Rib turns an open sketch curve into a wall of a thickness that fills out to the faces it meets: a gusset in the corner of an angle, a brace from a post down to a plate.

## How to use it
1. Draw an open line (or lines and arcs end to end) in a sketch that cuts through the part, across the corner you want filled.
2. Click **Rib** (open the menu under **CREATE**) and click the curve.
3. Set the **Type** and the **Thickness**, and click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Curve | One open curve, or curves of one sketch that meet end to end. |
| Type | **Symmetric** (starts here) about the sketch, **One Side** of it (**Flip Direction** puts it on the other side), or **Two Sides** with a **Thickness 2** for the other side. |
| Thickness | Starts at 1/4 in. |
| Extent Type | **To Next** (starts here) grows it until the part closes it off. **Depth** grows it a set **Depth** (starts at 1 in). |
| Flip Direction (DEPTH) | Grows it the other way. With it off, AlmostCAD takes the side the part closes off. |

## Tips
- The curve's ends run on to the faces they point at, so you do not have to draw them all the way.
- The rib is always joined to the part.
- If nothing closes it off, the step says "The rib meets no faces on either side": draw it where the part closes it off, or pick **Depth**.

## Where it is
{{ui:DESIGN › SOLID › CREATE}} (open the menu under the group name)

{{show:rib}}
