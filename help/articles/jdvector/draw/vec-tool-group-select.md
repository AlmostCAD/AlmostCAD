---
program: jdvector
area: Tools
kind: command
commands: [tool.group-select]
keywords: [group selection, select in group, nested group]
related: [vec-guide-selection, vec-tool-direct, vec-tool-select]
order: 21
---
# Group Selection

Selects an object inside a group, then the group around it, step by step.

## How to use it
1. Click the triangle on the second strip button and pick Group Selection. It has no key.
2. Click an object inside a group.
3. Click the same object again to add the group around it, and again for the next group out, up to the outermost.

## Tips
- Drag to move. {{key:Shift}} adds, {{key:Alt}} grabs points, {{key:Ctrl+Alt}}+click picks what is behind.
- See [Groups and isolation](help:vec-guide-group) to work inside a group.

## Where it is
{{ui:Tool strip}} (shares a button with Direct Selection and Lasso)

{{show:tool.group-select}}
