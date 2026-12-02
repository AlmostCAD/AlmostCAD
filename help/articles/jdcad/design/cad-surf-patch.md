---
program: jdcad
area: DESIGN
kind: command
commands: [surf.patch]
keywords: [fill, cap, close hole, n-sided, tangent, curvature]
related: [cad-guide-surfaces, cad-surf-stitch, cad-surf-boundaryfill]
order: 404
---

# Patch

Patch fills a closed loop of edges or sketch curves with a surface. Along model edges it can run on smoothly from the faces those edges belong to.

## How to use it
1. Click **Patch** under **CREATE** in the SURFACE tab.
2. Click the boundary: model edges, sketch curves or a closed profile. The loop must close.
3. Pick the **Continuity** and the **Operation**.
4. Click **OK**.

## Options
- **Boundary Edges**: edges, sketch curves or a profile making one closed loop.
- **Chain Curves**: one click picks a sketch curve's whole chain.
- **Continuity**: Connected (the patch only touches the faces round it), Tangent (no crease where it meets them) or Curvature (it bends on as they do). Sketch curves are always Connected.
- **Operation**: New Body, New Component or Stitch. Stitch sews the patch into the surfaces whose edges it fills; closed all round, they become a solid.

## Tips
- A loop that does not close is refused with "The boundary does not close: pick edges or curves that make one closed loop".

## Where it is
{{ui:DESIGN › SURFACE › CREATE}} (open the menu under the group name)

{{show:surf.patch}}
