---
program: jdcad
area: DRAWING
kind: guide
commands: []
keywords: [design change, update drawing, drawing out of date, orphaned dimension, stale, dimension lost, revision, follows the model, associative, regenerate, drawing wrong]
related: [cad-guide-shop-drawings, cad-guide-drawing-dimensions, cad-dv-blank, cad-dw-dim]
order: 7
---
# What happens to the drawing when the design changes

The drawing is tied to the design. You change the model and the drawing follows. Here is what moves by itself and what needs you.

## What follows by itself
- **Views.** Every view is drawn again from the model. A base view keeps the spot on the part it was placed around, so unchanged geometry stays where it was and aligned views stay aligned.
- **Dimensions.** A dimension is tied to the edges and points it measures. Change the model and the number changes.
- **Parts list and balloons.** The list reads the bodies. Add, remove or rename a part and the list changes. Balloons keep the part they point at.
- **Center marks.** They follow their circle.
- **Duct flat patterns.** If AlmostCAM is running, the blanks are made again when the fitting changes.
- **Sheet pictures.** The pictures in the strip redraw.

Drawing changes never rebuild the model. {{key:Ctrl+Z}} undoes a drawing edit without touching the design.

## What may need a look
1. **Orphaned dimensions.** If the edge a dimension was tied to is gone, the dimension keeps its last position and number. The view is flagged in the browser with a warning and "(n orphaned)". Delete the dimension or make a new one.
2. **A view with an error.** The browser shows an error mark. Common causes: the view it hangs off was deleted, the geometry engine stopped (undo the last change, or save and restart), or a flat pattern could not be made.
3. **Old duct blanks.** If AlmostCAM is off when a fitting changes, the old blanks stay on the sheet and the view is flagged as stale. Start AlmostCAM, select the view, use Edit and click **Refresh from AlmostCAM**.
4. **Hidden bodies.** A body hidden in DESIGN is left out of the views and the list.
5. **Text and notes.** Notes you typed do not change. Check them.

## Steps after a design change
1. Go to the DRAWING workspace and open each sheet.
2. Look at the browser for rows with a warning or error mark.
3. Check the dimensions that were near what you changed.
4. Check that views still fit the sheet: if the part got bigger, the view may overlap. Drag the views apart, or change the base scale in [Edit](cmd:drawing.editItem).
5. Update the **Rev** in the [title block](cmd:drawing.titleBlock).
6. Export again.

## Tips
- Rename, add or delete parts in DESIGN, not on the sheet.
- If you removed the part a section or detail was cut from, delete those views too. The delete question tells you which depend on it.
- A new body in the design shows up in a view that follows "All visible bodies". A sheet made for selected bodies keeps just those.
