---
program: jdcad
area: DESIGN
kind: command
commands: [sk.project]
keywords: [project geometry, project edges, reference edge, include 3d geometry, project to sketch, P key]
related: [cad-sketch-create, cad-guide-sketching]
order: 128
---
# Project

Project copies edges, faces or corners of a body into the sketch, so you can draw to them.

## How to use it
1. In a sketch, click **Project** (open the menu under **CREATE**) or press {{key:P}}. The prompt reads "Select body edges, faces or vertices to project into the sketch. Esc when done".
2. Click a body edge, a face or a corner. Its outline shows up in the sketch.
3. Keep clicking to project more. Press {{key:Esc}} when you are done.

## What you get
Projected curves are purple. They are locked in place, so you cannot drag them. They update when the model changes.

If AlmostCAD cannot project what you clicked, it says "Could not project that".

## Tips
- Project the edges of a plate, then draw holes and dimension them to those edges.
- You can turn projected geometry off or on with **Show Projected Geometries** in the sketch palette.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} · key {{key:P}}

{{show:sk.project}}
