---
program: jdcad
area: DESIGN
kind: command
commands: [surf.untrim]
keywords: [remove trim, fill holes, restore surface]
related: [cad-guide-surfaces, cad-surf-trim]
order: 411
---

# Untrim

Untrim takes a face of a surface back to its own surface: all its edges, its outer edge, or its holes.

## How to use it
1. Click **Untrim** under **MODIFY** in the SURFACE tab.
2. Click the faces of surfaces.
3. Pick the **Loop Type**, and the **Extend Distance** for a surface with no end of its own.
4. Click **OK**.

## Options
- **Faces**: faces of surface bodies.
- **Loop Type**: All (the face back to its whole surface), External (its outer edge taken back, holes kept) or Internal (its holes filled).
- **Extend Distance**: how far past the face an endless surface (a plane, a cylinder's length) is carried.

## Tips
- A cylinder piece untrimmed with All comes back as the whole round.
- Untrim works on surface bodies: [Unstitch](cmd:surf.unstitch) a solid first.

## Where it is
{{ui:DESIGN › SURFACE › MODIFY}} (open the menu under the group name)

{{show:surf.untrim}}
