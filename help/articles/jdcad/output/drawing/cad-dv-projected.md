---
program: jdcad
area: DRAWING
kind: command
commands: [dv.projected]
keywords: [side view, top view, right view, orthographic, third angle, first angle, auxiliary, project, aligned view]
related: [cad-dv-base, cad-guide-drawing-views, cad-dw-settings]
order: 20
---
# Projected View

Projected View makes top, side and iso views off a view you already have. The new view lines up with its parent and uses the parent's scale.

## How to use it
1. Click **Projected View**, or press {{key:P}}. You can also right-click a view and choose **Projected View**.
2. Click the parent view (skip this if a view is already selected).
3. Move around the parent. Where your cursor sits decides the view:
   - to the right or left: a right or left side view,
   - above or below: a top or bottom view,
   - toward a corner: an iso view of that corner.
4. Click to place it. You can keep clicking to place more views.
5. Press {{key:Enter}} when you are done.

## How it lines up
The sheet is **third angle** (ANSI) unless you change it. The view you put to the right of the front shows the part as seen from the right side. The view above shows it from the top. In Document Settings, **Projection** can be set to **First angle**, which flips the layout.

## Titles
Each view is named from where it looks: FRONT VIEW, TOP VIEW, SIDE VIEW, BACK VIEW, LEFT SIDE VIEW, BOTTOM VIEW, or ISO VIEW. A view projected off a side view gets its own right name (a view to the right of a SIDE VIEW is the BACK VIEW). A title you type by hand is left alone.

## Tips
- A projected view has no scale of its own. Change the parent's scale and the projected views follow.
- A parent can be a base, projected, section or detail view. Flat pattern views and duct flat pattern views cannot be parents.
- Dimension a projected view with [Dimension](cmd:dw.dim).

## Where it is
{{ui:DRAWING › DRAWING › CREATE}} · key {{key:P}}

{{show:dv.projected}}
