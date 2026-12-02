---
program: jdvector
area: Object menu
kind: command
commands: [object.expandShape]
keywords: [expand shape, live shape, plain path, rectangle to path, convert shape]
related: [vec-guide-group, vec-object-group]
order: 300
---
# Expand Shape

Turns a live shape (rectangle, ellipse, polygon, star or line) into a plain path. It looks the same, but you edit it by its points.

## How to use it
1. Select the shape.
2. Pick {{ui:Object › Expand Shape}}.

## Tips
- It is grayed out unless a shape drawn with a shape tool is selected ("Select a shape drawn with a shape tool").
- It looks inside groups. Objects that are not live shapes are left alone.
- If none is a live shape you get "None of the selected objects is a live shape".
- Editing the outline of a shape does the same thing on its own.

## Where it is
{{ui:Object › Expand Shape}}

{{show:object.expandShape}}
