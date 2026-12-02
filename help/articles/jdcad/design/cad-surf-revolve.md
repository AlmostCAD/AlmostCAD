---
program: jdcad
area: DESIGN
kind: command
commands: [surf.revolve]
keywords: [surface revolve, spin, cone, dome]
related: [cad-guide-surfaces, cad-surf-extrude, cad-surf-flat]
order: 401
---

# Revolve (surface)

Revolve in the SURFACE tab turns sketch curves, edges or profiles about an axis into a surface body. A line turned about an axis makes a cone or a cylinder piece.

## How to use it
1. Click **Revolve** under **CREATE** in the SURFACE tab.
2. Click the curves, edges or profiles to turn.
3. Click the **Axis** box, then a sketch line, a straight edge or an axis.
4. Pick the **Type** and the angle, then click **OK**.

## Options
- **Profiles**: sketch curves, model edges or closed profiles.
- **Chain Curves**: one click picks a sketch curve's whole chain.
- **Axis**: a sketch line, an edge or a construction or origin axis.
- **Type**: Angle, Full (a whole turn), Symmetric (the Angle split each way) or Two Sides (Angle and Angle 2).
- **Angle / Angle 2**: in degrees; parameters and expressions work.
- **Flip Direction**: Angle only: the other way round.
- **Operation**: New Body or New Component.

## Tips
- A revolved line makes a cone or cylinder piece that [Flat Development](cmd:surf.flat) lays out flat exactly.

## Where it is
{{ui:DESIGN › SURFACE › CREATE}} (open the menu under the group name)

{{show:surf.revolve}}
