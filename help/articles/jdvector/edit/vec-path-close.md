---
program: jdvector
area: Object menu
kind: command
commands: [path.close]
keywords: [close path, close shape, closed outline]
related: [vec-guide-group, vec-path-join]
order: 410
---
# Close

Closes every selected open path with a straight line from its end back to its start.

## How to use it
1. Select the open path.
2. Pick {{ui:Object › Path › Close}}.

## Tips
- A path whose end already sits on its start is just merged shut, with no extra line.
- It reaches open paths inside groups. A live shape that gets closed becomes a plain path.
- It is grayed out unless an open path is selected ("Select an open path"). Without one: "There is no open path to close".
- One undo step.

## Where it is
{{ui:Object › Path › Close}}

{{show:path.close}}
