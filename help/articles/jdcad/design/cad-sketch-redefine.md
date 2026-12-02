---
program: jdcad
area: DESIGN
kind: command
commands: [sketch.redefine]
keywords: [sketch plane, move sketch to another face, change sketch plane, sketch face gone, lost sketch plane, red sketch, reattach sketch, sketch on another face]
related: [cad-guide-timeline-warnings, cad-guide-timeline, cad-sketch-create]
order: 11
---
# Redefine Sketch Plane

Redefine Sketch Plane puts a sketch on another plane or planar face. Its curves keep their place in the sketch, and every step after it is made again from where the sketch now is. Use it when the face a sketch was on is gone and the sketch turned red.

## How to use it
1. Right-click the sketch in the timeline or in the browser, and pick **Redefine Sketch Plane**.
2. The REDEFINE SKETCH PLANE dialog opens, and the timeline rolls back to the sketch. The **Plane** box shows the plane the sketch is on now. If its face is gone, the box is empty and the face shows in red under it, like "(missing) the face Extrude2, end".
3. Click a plane or a planar face: an origin plane, a construction plane made before the sketch (not a suppressed or red one), or a flat face of a body.
4. Click **OK**.

## Good to know
- The curves keep their sketch coordinates: they sit the same way from the sketch's origin on the new plane.
- The steps after the sketch keep their picks. A fillet on the top edge of an extrude made from the sketch stays on that edge.
- A construction plane made after the sketch is refused: "Plane2 comes after Sketch3 in the timeline: pick a plane made before it". A suppressed or red one is refused too, like "Plane2 is suppressed: pick another plane".
- A curved face is refused: "Pick a planar face".
- Redefine Sketch Plane is one undo step.
- From the command search ({{key:Ctrl+K}}), it works on the sketch that is open, or on the one picked in the timeline.

## With AI control
An AI app connected through AI control can put a sketch on another plane or face with the same rules. See [AI control](help:suite-ai-control).

## Where it is
Right-click a sketch in the timeline or the browser
