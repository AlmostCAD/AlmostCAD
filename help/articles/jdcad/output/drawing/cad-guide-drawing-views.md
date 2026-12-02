---
program: jdcad
area: DRAWING
kind: guide
commands: []
keywords: [views, base and projected, third angle, first angle, flat pattern view, section, detail, auxiliary, iso view, placing views, view scale]
related: [cad-dv-base, cad-dv-projected, cad-dv-section, cad-dv-detail, cad-dv-flat, cad-dv-blank, cad-dv-plan, cad-guide-shop-drawings]
order: 2
---
# Place views on a sheet

Views are pictures of the design. Each one is drawn from the model, so a view always matches it.

## The family of views
- A **base view** stands alone. You pick its direction and scale.
- **Projected**, **section** and **detail** views hang off a parent view and line up with it.
- **Flat pattern** views and **duct flat pattern** views stand alone and show blanks, not the model.

## Add a base view
1. Click [Base View](cmd:dv.base).
2. Pick the **Orientation**: Front, Top, Right, Back, Left, Bottom, or an iso.
3. Pick **Style**. **Visible + hidden** is the shop standard for sheet metal. **Visible** is cleaner.
4. Pick the **Scale**.
5. Click the sheet to place the ghost. Click again to move it.
6. Click **OK**.

## Add the other sides (third angle)
1. Click [Projected View](cmd:dv.projected) or press {{key:P}}, then click the base.
2. Move the cursor to the right, left, above or below. Click to place. Move toward a corner for an iso. Press {{key:Enter}} when done.

Third angle is the American standard. The view to the right of the front is what you see from the right side. The top view goes above the front, like the top of a box you are looking down at. In [Document Settings](cmd:dw.settings) you can switch to **First angle**, which swaps the placement.

Each projected view is named for where it looks from, such as TOP VIEW, SIDE VIEW or BACK VIEW. It uses its parent's scale and style, and iso views show visible edges only.

## Show the inside
- [Section View](cmd:dv.section): click the view, click two points for the cut line, then click the side to look from. The cut faces are hatched. It is lettered SECTION A-A.
- [Detail View](cmd:dv.detail): click the view, click a center, click for the radius, then place it. It is lettered DETAIL A and shows the part inside the circle, enlarged.

## Show the flat
- [Flat Pattern View](cmd:dv.flat): the blank of a sheet metal part, with bend notes.
- [Duct Flat Patterns View](cmd:dv.blank): the blanks of a duct fitting from AlmostCAM. AlmostCAM must be running the first time.

## Show the takeoff in plan
- [Duct Plan View](cmd:dv.plan): the design's takeoff in plan, double-line to scale over the plan's walls and room names. See [shop drawings from the takeoff](help:cad-guide-shop-drawings-takeoff).

## Change a view
Select it and use [Edit](cmd:drawing.editItem), or double-click it. You can change the orientation, style, scale, label, and the letter of a section or detail. Drag a view to move it. The views that hang off it move with it, and stay lined up.

## Delete a view
Select it and press {{key:Del}}. Views that hang off it are deleted too, after a question.

## Lay out a sheet through AI control
With AI control on, Claude can lay out a part's sheet the same way: the `drawing_layout` tool lists the views (where each sits, its scale, its label), adds a base view of some bodies or one component, a projected view, a section through two points or a plane, and a detail; it moves and scales views (the views that hang off one move with it), changes labels and the SCALE line under them, leaves bodies out of a view, puts on balloons, fills the title block (Drawn, Date, Scale, the logo) and writes free notes. What it does is stored as these commands store it, so you can go on by hand, and each change is one step in Undo. It changes a view's Style and Tangent edges as Edit does, can give a section its own scale and stand it off its line, and keeps a new view 1/4" clear of the parts list, the title block and notes. When a view has no room it says how much room it needed, which views are in the way and where there is room. A section goes where the drafting standard puts it: on a third-angle drawing, on the side it is looked from (a section looking down on a level line goes above the line).

## Tips
- Choose the base scale first. Everything projected from it follows.
- Views that are named in the browser with a warning icon need a look: they have an error, or old data, or an orphaned dimension. See [what follows a design change](help:cad-guide-drawing-design-change).
- A body that is hidden in DESIGN is left out of the views. To leave a body out of one view only, see [Hide a body in one view](help:cad-guide-hide-bodies-in-view).
