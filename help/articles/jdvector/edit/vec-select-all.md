---
program: jdvector
area: Select menu
kind: command
commands: [select.all]
keywords: [select all, everything, pick all]
related: [vec-select-none, vec-guide-selection]
order: 10
---
# Select All

Selects every object in the drawing that can be picked.

## How to use it
1. Pick {{ui:Select › Select All}}, or press {{key:Ctrl+A}}.

## Tips
- It selects every object that can be picked: on a visible, unlocked layer, and not hidden or locked. Inside an isolated group it selects that group's members.
- It is grayed out when nothing in the drawing can be selected.
- Selecting is not a change to the drawing, so it is not an undo step.
- [Reselect](cmd:select.reselect) makes this choice again later.

## Where it is
{{ui:Select › Select All}} · key {{key:Ctrl+A}}

{{show:select.all}}
