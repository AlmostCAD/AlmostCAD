---
program: jdcad
area: DRAWING
kind: command
commands: [drawing.titleBlock]
keywords: [title block, logo, company name, drawn by, revision, dwg no, heading, border, drawing number, custom field, job title, drawing notes, revisions table, title strip]
related: [cad-guide-drawing-title-block, cad-drawing-titleblocklayout, cad-drawing-templates, cad-dw-settings, cad-dw-newsheet]
order: 210
---
# Title Block

Title Block fills in the box in the corner of the sheet: project, title, who drew it, the drawing number, and your company name and logo.

## How to use it
1. Click **Title Block**. Or double-click the title block, or the heading, on the sheet.
2. Fill in the TITLE BLOCK box.
3. Click **OK**.

## Fields
| Field | What it is |
| --- | --- |
| Project | The job or product. |
| Title | The assembly or part. |
| Heading | The underlined line at the top of every sheet. Click **From project + title** to fill it in capitals. |
| Drawn, Date, Approved, Checked | The sign-off boxes. A new drawing starts with Drawn blank and today's date. |
| Code, Dwg no, Rev, Weight | The matching boxes. |
| Scale | Leave blank to show the base view's scale. |
| Company | Your shop's name. |
| Logo | **Load logo…** takes a .png, .jpg or .svg. **Clear** removes it. |

SIZE and SHEET fill in by themselves.

If the drawing has a title block layout of your own with fields of your own (PO NUMBER, CUSTOMER...), a box for each of them shows under the others. **Title Block Layout…** at the bottom opens the layout. See [Title Block Layout](help:cad-drawing-titleblocklayout).

With a title block of your own, **Project** and **Title** take several lines, and each line prints on its own line in the cell (an owner, a job name and a city). A layout with drawing notes or a revisions table adds:
- **Drawing notes**: the notes, as you type them. Long lines wrap in the block.
- **Revisions**: one revision a line, its parts split by a bar: `1 | 11/03/26 | ISSUED FOR REVIEW | JD` (number, date, description, by). [Issue Set](cmd:dw.issueSet) writes these lines for you.

## A shop drawing's strip
On a drawing made with [New Shop Drawing](cmd:drawing.newShop), the box asks only for what the strip shows, by the strip's own words: **Job title**, **Drawing title**, **Drawn by**, **Date**, **Job number**, **Drawing no.**, **Scale**, **Company**, **Logo**, **Drawing notes** and **Revisions**. The drawing title, drawing number, notes and revisions are each sheet's own. The job's fields are every sheet's: change the job title once and every sheet shows it. The scale fills in from the duct plan.

## Tips
- The logo and company name are saved in your preferences on this PC and used on every drawing.
- If a sheet belongs to one part (see [shop drawings](help:cad-guide-shop-drawings)), the box edits that sheet's own fields and says so.
- The logo shows on screen and in the PDF. It is left out of a DXF.

## Where it is
{{ui:DRAWING › DRAWING › SHEET}}

{{show:drawing.titleBlock}}
