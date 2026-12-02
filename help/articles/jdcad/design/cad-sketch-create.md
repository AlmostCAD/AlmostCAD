---
program: jdcad
area: DESIGN
kind: command
commands: [sketch.create]
keywords: [new sketch, start sketch, sketch on face, sketch plane, 2d sketch, draw on plane]
related: [cad-guide-sketching, cad-sketch-finish, cad-extrude, cad-sketch-redefine]
order: 10
---
# Create Sketch

Create Sketch starts a new 2D sketch on a plane or on a flat face of a part. Everything solid starts from a sketch.

## How to use it
1. Click **Create Sketch**. The prompt reads "Select a plane or planar face for the sketch".
2. Click an origin plane, a plane you made with [Offset Plane](cmd:plane.offset) and the other plane tools, or a flat face on a body.
3. The view turns to face the sketch and the SKETCH tab opens. Draw with the tools in {{ui:DESIGN › SKETCH › CREATE}}.
4. Click **Finish Sketch** when you are done.

Pick the plane or the face first and then click **Create Sketch**, and it starts at once with no extra click.

## Tips
- Only flat faces work. A round face is not flat, so it cannot hold a sketch.
- If you are already in a sketch, Create Sketch finishes it first, then starts the new one.
- The first thing a new sketch does is turn the view to look straight at it (the same as **Look At** in [the navigating guide](help:cad-guide-navigating)).
- To change a sketch later, double-click it in the timeline. See [the timeline guide](help:cad-guide-timeline).
- To put a sketch on another plane or face later, right-click it in the timeline or the browser and pick [Redefine Sketch Plane](cmd:sketch.redefine).

## Where it is
{{ui:DESIGN › SOLID › CREATE}}

{{show:sketch.create}}
