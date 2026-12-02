---
program: jdcad
area: DRAWING
kind: guide
commands: []
keywords: [hide body in view, hide in this view, show all in view, view visibility, body visibility, framing plan, without the deck, leave out a part, per view, hide component in a view]
related: [cad-guide-drawing-views, cad-drawing-edititem, cad-guide-drawing-parts-list, cad-guide-drawing-design-change, cad-dv-base]
order: 3
---
# Hide a body in one view

Each model view can leave out bodies of its own, without hiding them in DESIGN. Put a framing plan without the deck on the same sheet as the plan with the deck, say a 6 ft x 4 ft steel skid with a 1/4 in deck.

## Hide or show bodies with Edit View
1. Double-click the view, or select it and click [Edit](cmd:drawing.editItem).
2. The **Bodies** row says how many bodies the view shows, like "2 of 3 shown". Under it is a list of the bodies with a check box each.
3. Untick a body to leave it out of this view. Tick it to show it again.
4. Click **OK**. The view is drawn again without it. This is one step in Undo.

A body hidden in DESIGN is in no view. It is in the list greyed, marked "hidden in DESIGN". Show it in DESIGN first.

## Hide a body from the sheet
- Right-click the body in the view and choose **Hide in This View**.
- Right-click the view and choose **Show All in View** to bring back every body it hides.

Each is one step in Undo.

## Views that hang off it
- A projected, section or auxiliary view follows its parent view: hide the deck in the front view, and the top and side views projected from it leave it out too. The Bodies row then says "(as the parent view)".
- Change the list in the child view and it has a list of its own from then on. Later changes in the parent still reach it, body by body, where the two agreed.
- A detail view shows what its parent view shows. Its Bodies row says "As its parent view shows them".

## What else follows
- **The view stays put.** It keeps its place on the paper. The lines of the hidden body go, with their hidden lines and section hatching.
- **Dimensions, balloons and center marks** on a hidden body are kept but not drawn. They come back when the body is shown. The body's row in the list says how many, like "1 annotation kept, not drawn". Through AI control, `drawing_dimensions` "list" marks such a dimension `hidden_with_body`.
- **Hole notes and hole tables** leave out the holes of a hidden body.
- **The parts list** lists a body that at least one view shows. A body hidden in every view is not listed.
- **PDF and DXF** export print the views as the sheet shows them.
- The browser's view row says how many bodies the view hides, like "FRONT VIEW (1 hidden)".
- A view that hides every body says "Every body is hidden in this view: right-click it > Show All in View, or Edit View > Bodies".
- It is saved with the design.

## Where it is
{{ui:DRAWING › DRAWING › MODIFY}} (Edit), and a model view's right-click menu.
