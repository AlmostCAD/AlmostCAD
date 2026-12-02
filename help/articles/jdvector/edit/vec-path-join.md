---
program: jdvector
area: Object menu
kind: command
commands: [path.join]
keywords: [join, connect ends, close gap, weld open paths]
related: [vec-guide-group, vec-path-close, vec-path-joinaverage]
order: 400
---
# Join

Joins two open ends into one path, or closes a single open path.

## How to use it
1. Select the open paths. Or, with the Direct Selection tool, select the two end points you want joined.
2. Pick {{ui:Object › Path › Join}} or press {{key:Ctrl+J}}.

## Tips
- With two or more end points selected, it joins those. With more than two, it joins the nearest pair on different pieces.
- With open paths selected, it joins the nearest two ends of two different open pieces. One open path alone gets closed.
- A gap of 0.001" or less becomes one point. A bigger gap gets a straight line, or a curve if an end has a dangling handle.
- The topmost path keeps the result and its look.
- It is grayed out unless an open path is selected ("Select an open path"). Other refusals: "There is no open path to join" and "Select the end points of two open paths to join".

## Where it is
{{ui:Object › Path › Join}} · key {{key:Ctrl+J}}

{{show:path.join}}
