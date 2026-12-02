---
program: jdcad
area: DESIGN
kind: command
commands: [scale]
keywords: [scale, resize, bigger, smaller, scale factor, non uniform scale, stretch, scale sketch, scale component]
related: [cad-move, cad-guide-edges-threads]
order: 47
---
# Scale

Scale makes bodies, components or sketches bigger or smaller about a point: the same in X, Y and Z, or by its own amount in each.

## How to use it
1. Click **Scale** (open the menu under **MODIFY**).
2. Click the bodies to scale in **Entities**. Pick components in the browser, and sketches by clicking one of their curves.
3. The **Point** starts at the origin. Click a corner or a sketch point to scale about it instead.
4. Pick the **Scale Type** and set the factor.
5. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Entities | The bodies, components and sketches to scale. |
| Point | The point that stays put. Starts at the origin. |
| Scale Type | **Uniform**: one factor for X, Y and Z. **Non Uniform**: a factor for each. |
| Scale Factor | For Uniform. Starts at 1: 2 is twice as big, 0.5 half. |
| X Scale, Y Scale, Z Scale | For Non Uniform: the factor along the design's X, Y and Z. |

## Good to know
- Bodies and components get a Scale step on the timeline; edit it like any other step.
- Sketches are scaled once, when you click OK: their points, circles and length dimensions (angles stay). Sketches scale with Uniform only. Picking only sketches puts no step on the timeline; Undo takes the scale back.
- Non Uniform works on bodies whose faces are flat, round (cylinders) or free-form; a body with a sphere or a cone is refused with words: scale it Uniform.

## Where it is
{{ui:DESIGN › SOLID › MODIFY}}

{{show:scale}}
