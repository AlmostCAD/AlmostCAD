---
program: jdcad
area: DRAWING
kind: command
commands: [drawing.saveTemplate, drawing.templates]
keywords: [drawing template, sheet template, save as template, my template, custom template, title block template, general notes, default drawing, template library]
related: [cad-drawing-titleblocklayout, cad-drawing-titleblock, cad-dw-settings, suite-templates]
order: 214
---
# Drawing Templates

A drawing template keeps a sheet set up the way you like it, so each new drawing starts that way.

## What a template keeps
- The sheet size and the Document Settings (dimension text, precision, scale form, projection).
- The title block: the standard one or [your own layout](help:cad-drawing-titleblocklayout).
- The names that go in every time: Drawn, Checked, Approved, Code and Rev.
- The views a new drawing starts with: the base view's direction, Top, Side and Iso, hidden edges, the parts list.
- If you want, the sheet's own text: general notes and the like (not notes on a view or with a leader).
- If you want, the logo and company name. Otherwise each drawing uses yours from Title Block.

Project, Title and Dwg No are typed for each drawing.

## Save a template
1. Set up a drawing: Title Block, Title Block Layout, Document Settings, and any general notes.
2. Click **SHEET › Save as Drawing Template**.
3. Give it a name and a few words. You can type a **Heading** like [Project] SHOP DRAWING. Left blank, the heading is PROJECT + TITLE.
4. Tick what to keep and click **Save Template**. Only the open sheet's notes are kept. A name already used asks before replacing it.

## Make a drawing from a template
1. Click **New Drawing from Design**. If the design already has a drawing, set **Add to** to **A new drawing** (a template sets up a new drawing, not a sheet).
2. Pick the template in **Template**. **Drawing templates…** at the end of the list opens the library. The views and settings change to the template's.
3. Fill in the boxes under **FILL IN**: the template's fields of your own and any [Word] in its notes.
4. Click **OK**.

## Fill-ins
Write a word in square brackets in a note, a name or the heading, like [Customer] or [Gauge]. New Drawing asks for it each time. [Project] and [Title] come from New Drawing's own boxes. [Date] starts as today's date, [Time] as the time and [Year] as the year. A [Customer] in a note and a CUSTOMER field of your own are one box.

## The library
**SHEET › Drawing Templates** (or **File › Drawing Templates…**) shows your templates as pictures. You can Rename, change the Description, Delete, Save a Copy (to give to someone), Bring In a copy, Open Folder (on the desktop), and **Edit Title Block Layout…** of a saved template.

## Tips
- On the desktop, templates are files in Documents\AlmostCAD\Templates\Drawings. Back them up with your other files.
- On the desktop a deleted template goes to the Recycle Bin.
- In the web version, templates stay in that browser, and Delete removes one for good.

## Where it is
{{ui:DRAWING › DRAWING › SHEET}}

{{show:drawing.saveTemplate}}
