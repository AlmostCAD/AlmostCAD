---
program: jdcad
area: DRAWING
kind: command
commands: [dv.aux]
keywords: [auxiliary view, aux view, true size, slanted face, inclined face, square to an edge]
related: [cad-guide-shop-symbols, cad-dv-break, cad-dv-cropview]
order: 160
---
# Auxiliary View

Auxiliary View places a view that looks square at an edge of another view, so a slanted face shows at its true size. The view lines up with its parent, as a projected view does.

## How to use it
1. Open the **CREATE** menu and click **Auxiliary View**.
2. Click the parent view (or pick it first). Any view of the model works: base, projected, section or another auxiliary view.
3. Click a straight edge of that view. The new view looks square at it.
4. Move to the side of the edge you want to look from. The view follows along its projection line, kept clear of its parent.
5. Click to place it.

## Good to know
- It takes the parent's scale and line style. Change its style, tangent edges or label with **Edit** (double-click the view). In Edit you can also type a **Scale** of its own, like 1:48, so a big view fits; leave the box blank to go back to the parent's.
- **Scale under label** in Edit puts "SCALE 1:48" under its label.
- Drag it to move it: it slides only along its projection line.
- Placing it is one step in Undo.

## Where it is
{{ui:DRAWING › DRAWING › CREATE}}, in the menu

{{show:dv.aux}}
