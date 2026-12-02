---
id: vec-guide-outline-stroke
title: Outline Stroke
program: jdvector
area: Object menu
kind: command
commands: [path.outlineStroke, object.expand]
keywords: [outline stroke, stroke to shape, line to shape, expand stroke, line weight, thick line, kerf width]
related: [vec-guide-offset-path, vec-guide-group, vec-guide-pathfinder]
order: 28
summary: Turn a line with a weight into a filled shape with the same outline.
---
# Outline Stroke

Turns the selected lines into shapes. A line is just a path with a weight. Outline Stroke makes the two edges of that weight into real outlines.

## How to use it
1. Select the paths that have a stroke.
2. Pick [Outline Stroke](cmd:path.outlineStroke) from {{ui:Object › Path}}.

The stroke becomes a shape filled with the line's color. If the object also had a fill, you get a group of the fill and the new outline shape. If none of the selected objects has a stroke, it says "None of the selected objects has a stroke to outline".

## Expand…
{{ui:Object › Expand…}} does the same and more, in one window headed **EXPAND**:
- **Object:** a live shape becomes a plain path.
- **Stroke:** the line becomes a shape filled with the line's color.

> Tip: Only objects with a stroke list the Stroke box, and only live shapes list the Object box.
