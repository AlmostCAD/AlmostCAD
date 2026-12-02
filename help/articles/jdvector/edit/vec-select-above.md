---
program: jdvector
area: Select menu
kind: command
commands: [select.above]
keywords: [next object, stacking order, select above, object behind]
related: [vec-select-below, vec-guide-selection]
order: 200
---
# Next Object Above

Selects the object just above the selected one in the stacking order.

## How to use it
1. Select one object (or several).
2. Pick {{ui:Select › Next Object Above}}, or press {{key:Ctrl+Alt+]}}.

## Tips
- It selects the object one step above the selection in the stacking order. With several selected, it goes from the top-most one.
- It looks at the objects beside it: the other members of its group, or the objects of all visible, unlocked layers. Hidden and locked objects are skipped.
- It is grayed out when nothing is selected or nothing is above it.
- The layer of the object it lands on becomes the active layer.
- It is not an undo step. [Arrange](help:vec-guide-arrange) explains the stacking order.

## Where it is
{{ui:Select › Next Object Above}} · key {{key:Ctrl+Alt+]}}

{{show:select.above}}
