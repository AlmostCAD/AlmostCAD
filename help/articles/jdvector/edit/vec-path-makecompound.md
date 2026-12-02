---
program: jdvector
area: Object menu
kind: command
commands: [path.makeCompound]
keywords: [compound path, make compound, hole, combine paths, cut out]
related: [vec-guide-group, vec-path-releasecompound]
order: 500
---
# Make

Combines two or more paths into one compound path. An outline inside another becomes a hole.

## How to use it
1. Select at least two paths.
2. Pick {{ui:Object › Compound Path › Make}} or press {{key:Ctrl+8}}.

## Tips
- The result takes the look of the path at the back, uses the Even-Odd fill rule, and sits where the topmost path was.
- A group cannot be made compound: ungroup it first.
- It is grayed out with fewer than two things selected. Fewer than two paths gets "Pick at least two paths to combine".
- To undo it, use [Release](cmd:path.releaseCompound).

## Where it is
{{ui:Object › Compound Path › Make}} · key {{key:Ctrl+8}}

{{show:path.makeCompound}}
