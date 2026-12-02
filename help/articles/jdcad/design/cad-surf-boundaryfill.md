---
program: jdcad
area: DESIGN
kind: command
commands: [surf.boundaryFill]
keywords: [fill cells, solid from surfaces, enclosed volume, cells]
related: [cad-guide-surfaces, cad-surf-patch, cad-surf-stitch]
order: 407
---

# Boundary Fill

Boundary Fill finds the closed spaces (cells) that surfaces, bodies and planes close off between them, and makes the ones you pick a solid.

## How to use it
1. Click **Boundary Fill** under **CREATE** in the SURFACE tab.
2. Click the tools: surfaces, bodies or planes. Body rows in the browser can be clicked too.
3. The **Cells** list shows each cell with its volume, and the cells are drawn in blue. Tick the cells to fill, or click them in the canvas.
4. Pick the **Operation** and click **OK**.

## Options
- **Tools**: surfaces, bodies and planes that meet all round.
- **Cells**: one row per closed cell, with its volume; a ticked cell is drawn stronger.
- **All Cells**: fill every cell.
- **Remove Tools**: the surface bodies used as tools go once the fill is made.
- **Operation**: Join, Cut, Intersect, New Body or New Component.

## Tips
- "No closed cells: the tools must meet all round" means a gap is left: [Extend](cmd:surf.extend) a surface or add a plane.

## Where it is
{{ui:DESIGN › SURFACE › CREATE}} (open the menu under the group name)

{{show:surf.boundaryFill}}
