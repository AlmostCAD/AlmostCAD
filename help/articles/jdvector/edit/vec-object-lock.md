---
program: jdvector
area: Object menu
kind: command
commands: [object.lock]
keywords: [lock, freeze, keep from moving, protect]
related: [vec-guide-arrange, vec-object-unlockall]
order: 200
---
# Lock

Locks the selected objects so tools cannot pick or change them.

## How to use it
1. Select the objects.
2. Pick {{ui:Object › Lock}} or press {{key:Ctrl+2}}.
3. The objects drop out of the selection.

## Tips
- It is grayed out when nothing is selected.
- A locked object is still drawn and still exported.
- Commands refuse a locked object ("<name> is locked").
- To unlock, use [Unlock All](cmd:object.unlockAll).
- One undo step named Lock.

## Where it is
{{ui:Object › Lock}} · key {{key:Ctrl+2}}

{{show:object.lock}}
