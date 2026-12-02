---
program: jdcad
area: SIMULATION
kind: command
commands: [sim.moment]
keywords: [torque, twist, in-lb, inch pounds, moment load]
related: [cad-sim-force, cad-sim-pressure, cad-guide-sim-vibration-heat-buckling]
order: 23
---
# Moment

Moment twists faces of solid bodies, in inch-pounds, about an axis through the faces' middle. It adds no push or pull of its own.

## How to use it
1. Click **Moment** (open the menu under **LOADS**).
2. Click the faces it turns: the end of a shaft, a bolt pad, a lever's boss.
3. Type the **Moment (in·lb)**. It cannot be 0; a negative moment turns the other way.
4. Pick the **Axis** (+X, -X, +Y, -Y, +Z or -Z). Right-hand rule: the thumb along the axis, the fingers curl the way it turns.
5. Click **OK**. The faces are tinted and a double arrow along the axis marks the moment.

The whole moment is spread over the faces by their area. Moment is for solid studies that take loads (Static Stress, Thermal Stress, Structural Buckling, Shape Optimization). It is the same load as GENERATIVE DESIGN's Moment.

## Options
| Option | What it does |
| --- | --- |
| Faces | The faces it turns. |
| Moment (in·lb) | How hard it twists. 500 in·lb to start. |
| Axis | The axis it turns about, through the faces' middle. +Z to start. |

## Tips
- Double-click the moment's row in the browser (under Loads) to change it; one undo step each.
- A frame study takes Force and Spread Load: Moment is greyed for it.

## Where it is
{{ui:SIMULATION › SETUP › LOADS}} (open the menu under the group name)

{{show:sim.moment}}
