---
program: jdcad
area: DRAWING
kind: command
commands: [dv.base]
keywords: [front view, top view, main view, first view, orthographic view, iso view, isometric, add view, model view, view of one component, view of one body, contents]
related: [cad-dv-projected, cad-guide-drawing-views, cad-guide-shop-drawings, cad-dw-settings]
order: 10
---
# Base View

Base View puts a view of your design on the sheet: front, top, side, back, bottom or an iso. It is the first view on a sheet; the other views hang off it.

## How to use it
1. Open the sheet you want in the DRAWING workspace.
2. Click **Base View**. The BASE VIEW box opens and a ghost of the view follows your cursor.
3. Pick the **Orientation** and set the other options (below). The ghost changes as you go.
4. Click on the sheet where the view should sit. Click again to move it.
5. Click **OK**.

The scale starts at the scale of the sheet's first base view. On a sheet with none, it starts at the scale that fits the view in about 40 percent of the sheet each way, so there is room for the projected views.

## Options
| Option | What it does |
| --- | --- |
| Contents | **The sheet's bodies** (every body the sheet draws), or one component's bodies, or one body. A view of the frame alone beside a view of the whole skid, say. Views projected, cut or detailed from it show the same bodies. |
| Orientation | Front, Top, Right, Back, Left, Bottom, or one of four isos (Iso Top Right, Iso Top Left, Iso Bottom Right, Iso Bottom Left). |
| Style | **Visible + hidden** shows the hidden lines dashed. **Visible** shows only what you can see. An iso starts on Visible. |
| Scale | Ratio like 1:12, or architectural like 3/4" = 1'-0", depending on the drawing's Scale form. |
| Tangent edges | Draws the lines where a curve runs smoothly into a flat. |
| Label | The name under the view. It follows the orientation until you type your own. |
| Show label | Turns the name under the view on or off. |

## Tips
- Add the side and top views with [Projected View](cmd:dv.projected), not by placing more base views. Projected views stay lined up with the base and keep its scale.
- Change a view later with [Edit](cmd:drawing.editItem), or double-click it.
- If a design body is hidden in DESIGN, the view leaves it out. See [shop drawings](help:cad-guide-shop-drawings).

## Where it is
{{ui:DRAWING › DRAWING › CREATE}}

{{show:dv.base}}
