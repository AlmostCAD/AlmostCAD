---
program: jdvector
area: Select menu
kind: command
commands: [select.inverse]
keywords: [inverse, invert selection, everything else]
related: [vec-select-all, vec-guide-selection]
order: 30
---
# Inverse

Selects what was not selected and lets go of what was.

## How to use it
1. Pick {{ui:Select › Inverse}}.

## Tips
- It selects every object that can be picked and was not selected, and lets go of the ones that were.
- Only objects on a visible, unlocked layer that are not hidden or locked count. Inside an isolated group it works inside that group.
- It is grayed out when nothing in the drawing can be selected.
- [Reselect](cmd:select.reselect) repeats it, on the drawing as it is then.

## Where it is
{{ui:Select › Inverse}}

{{show:select.inverse}}
