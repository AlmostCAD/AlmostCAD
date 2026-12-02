---
program: jdvector
area: Object menu
kind: command
commands: [object.group]
keywords: [group, tie together, combine objects, move as one]
related: [vec-guide-group, vec-object-ungroup]
order: 10
---
# Group

Ties the selected objects into one group, so they select and move as one.

## How to use it
1. Select the objects you want together.
2. Pick {{ui:Object › Group}} or press {{key:Ctrl+G}}.
3. The new group is selected. It sits where the topmost of the objects was.

## Tips
- It is grayed out when nothing is selected.
- A locked or hidden object is refused ("<name> is locked" or "<name> is hidden").
- One undo step.
- To work inside a group alone, use [Isolate Selected Group](cmd:object.isolate).

## Where it is
{{ui:Object › Group}} · key {{key:Ctrl+G}}

{{show:object.group}}
