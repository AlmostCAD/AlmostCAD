---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dl.arc3, dw.dl.arcSER, dw.dl.arcCenter, dw.dl.arcTangent, dw.dl.arcFillet]
keywords: [arc, 3 point arc, start end radius arc, center ends arc, tangent end arc, fillet arc, round a corner]
related: [cad-guide-draft-on-sheet, cad-dw-dl-circle, cad-dw-dl-line]
order: 52
---
# Arcs

Five ways to draw an arc. The ribbon button is **Arc - 3 Point**. The others are in the LINES group's menu.

## The arcs
- **Arc - 3 Point**: click where it starts, a point it passes through, and where it ends.
- **Arc - Start-End-Radius**: click its two ends, then move the pointer to its size and click. With **Radius** on, the arc takes that radius and the last click picks which side it bulges to.
- **Arc - Center-Ends**: click the center, then where the arc starts (that sets its radius), then where it ends. It runs the way you move the pointer round. With **Radius** on, the second click only sets where it starts.
- **Arc - Tangent End**: click the end of a drafting line or arc. The new arc carries on from it. Then click where it ends.
- **Arc - Fillet**: click two drafting lines on the sides to keep, then move to the arc's size and click. With **Radius** on, it is made at once. The two lines are cut back to the arc.

## Good to know
- Fillet cuts back drafting lines only, in the same step as the arc. Click a side of a polyline or a rectangle and the arc is drawn, but that side is not cut. A view's lines cannot be used.
- Each arc is one step in Undo.

## Where they are
{{ui:DRAWING › DRAFT › LINES}} (in the menu)

{{show:dw.dl.arc3}}
