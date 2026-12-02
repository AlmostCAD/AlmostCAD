---
program: jdvector
area: Tools
kind: command
commands: [tool.lasso]
keywords: [lasso, loop select, freehand select, points]
related: [vec-guide-selection, vec-tool-direct]
order: 22
---
# Lasso

Selects points by drawing a loop around them.

## How to use it
1. Press {{key:Q}}.
2. Drag a loop around the points. The loop closes itself when you let go.

## Tips
- It picks the points inside the loop, and the segments the loop crosses on a path that has no point inside.
- {{key:Shift}} adds to the selection and {{key:Alt}} takes away. Click empty canvas to deselect.

## Where it is
{{ui:Tool strip}} (shares a button with Direct Selection and Group Selection) · key {{key:Q}}

{{show:tool.lasso}}
