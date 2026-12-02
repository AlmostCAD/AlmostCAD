---
program: jdcad
area: DRAWING
kind: command
commands: [dw.centerline]
keywords: [center line, axis line, dash dot line, symmetry line]
related: [cad-dw-centermark, cad-dw-dim]
order: 130
---
# Centerline

Centerline draws a dash-and-dot centerline across a view, such as through a round duct or a row of holes.

## How to use it
1. Click **Centerline**.
2. Click the start of the line. It snaps to points on the view. The first click must be on a view: otherwise you get "Start the centerline on a view".
3. Click the end. A dashed preview follows your cursor.
4. The line is drawn. The command stays on, so you can draw another. Press {{key:Esc}} to finish.

## Tips
- Esc after the first click drops that start point. Press it again to leave the command.
- The line belongs to the view where you started. Move the view and the line goes with it.
- For a cross at a hole's center use [Center Mark](cmd:dw.centermark).

## Where it is
{{ui:DRAWING › DRAWING › GEOMETRY}}

{{show:dw.centerline}}
