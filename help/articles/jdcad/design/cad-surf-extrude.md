---
program: jdcad
area: DESIGN
kind: command
commands: [surf.extrude]
keywords: [surface extrude, extrude surface, wall, open profile]
related: [cad-guide-surfaces, cad-surf-revolve, cad-surf-patch, cad-extrude]
order: 400
---

# Extrude (surface)

Extrude in the SURFACE tab pulls sketch curves, model edges or closed profiles straight out into a surface body. Nothing is capped: a closed profile makes walls with open ends, and an open curve (a single line or arc) makes a sheet.

## How to use it
1. Click the **SURFACE** tab, then **Extrude** under **CREATE**.
2. Click the sketch curves, edges or profiles. With **Chain Curves** on, one click on a sketch curve picks every curve joined end to end with it.
3. Pick **Direction** and type the **Distance**.
4. Click **OK**. The new body is listed under **Bodies** with the surface icon.

## Options
- **Profiles**: sketch curves (open or closed), model edges or closed profiles.
- **Chain Curves**: on: a click on a sketch curve picks its whole chain; a second click lets the chain go.
- **Direction**: One Side, Two Sides or Symmetric. Symmetric splits the Distance half each way.
- **Distance / Distance 2**: how far it goes (Distance 2 is the second side of Two Sides). Both take parameters and expressions.
- **Flip Direction**: One Side only: the other way.
- **Extrude Direction**: optional: a plane, flat face, axis or straight edge to extrude along. Sketch curves go square to their sketch; edges go square to the plane they lie in, and need a direction picked when they do not lie in one plane.
- **Operation**: New Body or New Component.

## Tips
- A surface has two sides, drawn in two colors: the front in the body color, the back in a warm tan. [Reverse Normal](cmd:surf.reverseNormal) turns it over.
- Taper is not offered: extrude straight, then [Offset](cmd:surf.offset) or [Loft](cmd:surf.loft) for a sloped wall.

## Where it is
{{ui:DESIGN › SURFACE › CREATE}} (open the menu under the group name)

{{show:surf.extrude}}
