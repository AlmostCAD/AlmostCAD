---
program: jdvector
area: Select menu
kind: command
commands: [select.sameWeight]
keywords: [same weight, same line width, match weight]
related: [vec-select-reselect, vec-guide-selection]
order: 120
---
# Stroke Weight

Selects every path with the same stroke weight (line width) as the one you have selected.

## How to use it
1. Select a path that has the stroke weight (line width) you want.
2. Pick {{ui:Select › Same › Stroke Weight}}.

## Tips
- It looks at the paths you have selected (a group gives its paths) and picks every path in the drawing with the same value, also inside groups.
- It picks only what can be picked: objects on a visible, unlocked layer that are not hidden or locked. Inside an isolated group it picks inside that group.
- It is grayed out until a path is selected. Selecting is not a change to the drawing, so it is not an undo step.
- [Reselect](cmd:select.reselect) repeats it later, and a path added since matches too.

## Where it is
{{ui:Select › Same › Stroke Weight}}

{{show:select.sameWeight}}
