---
program: jdcad
area: DRAWING
kind: command
commands: [drawing.titleBlockLayout]
keywords: [title block layout, custom title block, own title block, design title block, title block cells, add field, po number, customer field, title block editor]
related: [cad-drawing-titleblock, cad-drawing-templates, cad-dw-settings]
order: 212
---
# Title Block Layout

Title Block Layout lets you design the drawing's title block yourself: which boxes it has, what each one shows, and how big they are.

## How to use it
1. Open a drawing and choose **Title Block Layout** in the SHEET menu. Or click **Title Block Layout…** in the Title Block box.
2. The block is drawn at the top. Click a box (a cell) to pick it. It turns blue.
3. Change the cell under **THE CELL**:
   - **Shows**: the field it shows. Project, Title, Drawing number, Revision, Drawn by + date, Drawn by, Date, Checked, Approved, Code, Sheet size, Scale, Weight, Sheet (1/3), Company name, Logo + company, **A field of your own**, **Fixed words**, or one of a shop drawing's blocks: **Trade coordination (signatures)**, **Drawing notes**, **Revisions table**, **Key plan** or **Disclaimer (your words)**.
   - **Field name**: for a field of your own, its name (PO NUMBER, CUSTOMER...).
   - **Words**: for fixed words, what is printed. For trade coordination, the trades, one a line (none: Mechanical, Plumbing, Sheet Metal, Sprinkler, Electrician, Architect, Engineer, GC / CM). For a disclaimer, your own words.
   - **Value**: Left or Centred, for a field.
   - **Caption**: the small word in the corner. Leave it empty to use the field's own.
   - **Text size**: Small (0.09"), Normal (0.12"), Large (0.16") or Big (0.22").
4. Change sizes under **SIZES (INCHES)**: the cell's width, its row's height, its column's width, and the whole block (2 to 47 1/4 in wide, 0.5 to 47 1/4 in tall: a strip across a 36" sheet or down a 30" one). A size with nothing beside it to give way (a row with one cell, say) is grayed out.
5. Use the buttons to change the shape:

| Button | What it does |
| --- | --- |
| Split Across | Makes two cells side by side out of the one picked. |
| Split Down | Adds a row under the picked cell's row. |
| Column Left / Column Right | Adds a column beside the picked cell's column. |
| Delete Cell | Takes the cell out (its row or column too when it was the last one). The block keeps at least one cell. |
| Standard | Goes back to the standard title block. |

6. Click **OK**. Undo puts the old block back.

## Fields of your own
Type their values in [Title Block](help:cad-drawing-titleblock). When you save the sheet as a [drawing template](help:cad-drawing-templates), New Drawing asks for them each time.

## Tips
- The block always sits in the bottom right corner, inside the border. A taller or wider block leaves less room for views.
- A block can have up to 8 columns, 12 rows in a column and 8 cells in a row. "There is no room for more there" says when a split would pass that.
- The logo and company name come from Title Block, the same as in the standard block.
- A drawing made from a template with its own block keeps that block.

## Where it is
{{ui:DRAWING › DRAWING › SHEET}}

{{show:drawing.titleBlockLayout}}
