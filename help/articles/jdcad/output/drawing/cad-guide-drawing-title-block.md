---
program: jdcad
area: DRAWING
kind: guide
commands: []
keywords: [title block, logo, company, heading, drawn by, checked, approved, revision, dwg no, project name, weight, border]
related: [cad-drawing-titleblock, cad-dw-settings, cad-guide-shop-drawings]
order: 4
---
# Fill in the title block and add your logo

The title block sits in the bottom right corner. Every sheet has one, and the heading above repeats on every sheet.

## What is on the sheet
APPROVED, CHECKED and DRAWN on the left. Your logo and company name in the middle. PROJECT and TITLE, SIZE, CODE, DWG NO, REV, SCALE, WEIGHT and SHEET on the right. SIZE and SHEET fill in by themselves, and SHEET counts all the sheets, like 2/3.

## Fill it in
1. Double-click the title block, or the heading, or click [Title Block](cmd:drawing.titleBlock).
2. Type the **Project** (the job or product) and the **Title** (the assembly or part).
3. For **Heading**, click **From project + title** to fill it in capitals, or type your own.
4. Fill in **Drawn**, **Date**, **Approved** and **Checked**.
5. Fill in **Code**, **Dwg no**, **Rev** and **Weight** if you use them.
6. Leave **Scale** blank to show the first base view's scale, or type your own.
7. Click **OK**.

## Add your company name and logo
1. Open [Title Block](cmd:drawing.titleBlock).
2. Type your shop's name in **Company**.
3. Click **Load logo…** and pick a .png, .jpg or .svg file.
4. Click **OK**.

The logo and company name are saved in your preferences, on this PC, and used on every drawing you make. To remove the logo, click **Clear**. To change it, load another.

If you share a design with someone, they see their own logo, not yours.

## A sheet for one part
When a sheet is made for one part, it has a title block of its own. The box then says "These fields are ... own: each part's sheet has its own title block." The sheet's own project, title and heading are used there and the drawing's fields are used for the rest.

## Where it shows up
- On screen and in the PDF: all of it, including the logo.
- In a DXF: the text and lines, but not the logo image.

## Tips
- A new drawing starts with a name in Drawn and today's date. Change them to yours.
- Anything left blank stays blank on the sheet.
- The heading is underlined and centered at the top of each sheet.
