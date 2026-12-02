---
program: jdcad
area: DESIGN
kind: command
commands: [surf.trim]
keywords: [trim surface, cut surface]
related: [cad-guide-surfaces, cad-surf-untrim, cad-splitbody]
order: 410
---

# Trim

Trim cuts surfaces with a tool and takes off the pieces you click.

## How to use it
1. Click **Trim** under **MODIFY** in the SURFACE tab.
2. Click the trimming tool: a surface, a body, a face, a plane or sketch curves. The surfaces it crosses are shown cut.
3. Click the **Remove** box and click each piece of surface to take off.
4. Click **OK**.

## Options
- **Trimming Tool**: a surface (all its faces), a body, a face, a plane or sketch curves. Sketch curves cut square to their sketch.
- **Remove**: the pieces to take off: click each one where it lies past the tool.

## Tips
- Solids are not trimmed here: use [Split Body](cmd:splitbody).

## Where it is
{{ui:DESIGN › SURFACE › MODIFY}} (open the menu under the group name)

{{show:surf.trim}}
