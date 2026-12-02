---
program: jdcad
area: DESIGN
kind: command
commands: [sk.conic]
keywords: [conic, rho, conic curve, shoulder, swept curve, parabola]
related: [cad-sk-cspline, cad-sk-c-tangent, cad-guide-sketch-curves-text]
order: 127
---
# Conic Curve

Conic Curve draws a smooth curve between two ends that bends toward a shoulder point. Its **Rho** value sets how full the curve is.

## How to use it
1. In a sketch, click **Conic Curve**. It is in the menu under **CREATE** in the SKETCH tab.
2. Click the start.
3. Click the end.
4. Move the cursor to place the shoulder point. Dashed legs run from each end to it, and the curve follows.
5. Type a **Rho** value in the box by the cursor if you want, then click to place the shoulder (or press {{key:Enter}}).

The shoulder cannot sit on the straight line between the ends: the tool says "Put the shoulder point off the line between the ends".

## Rho
Rho is 0.05 to 0.95. At 0.5 the curve is a parabola. Lower values make it flatter, nearer the straight line between the ends. Higher values make it fuller, nearer the shoulder. While the tool stays on, the next conic starts with the Rho you used last.

To change it later, double-click the curve. A box opens by the cursor; type the new Rho and press {{key:Enter}}.

## Constraints
- The ends and the shoulder are sketch points: dimension and constrain them like any points.
- [Tangent](cmd:sk.c.tangent) at an end it shares with a line or an arc makes them meet smoothly: the shoulder lines up with that line, or square to the arc's radius there.
- A point cannot sit on a conic curve: use its ends.

## Tips
- Close it with lines or arcs to make a profile.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.conic}}
