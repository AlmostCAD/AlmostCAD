---
program: jdcad
area: DESIGN
kind: command
commands: [fr.trimFace]
keywords: [trim to plane, cut to face, square off, extend to plane]
related: [cad-guide-steel-frames, cad-fr-trimto, cad-fr-length]
order: 60
---
# Trim/Extend to Face

Trim/Extend to Face trims or extends member ends to a flat face or a plane, with an offset if you want one.

## How to use it
1. Click **Trim/Extend to Face**.
2. Click the **Members** to change ("Select members to trim / extend").
3. Click a flat face or a plane (**Face / Plane**).
4. Type an **Offset** to stop short of, or run past, the face. Starts at 0.
5. Click OK.

## Tips
- A plane can be an origin plane or an offset plane you made. You don't need a body face.
- To butt against another member, use [Trim to Member](cmd:fr.trimTo).

## Where it is
{{ui:DESIGN › STEEL › MODIFY}}

{{show:fr.trimFace}}
