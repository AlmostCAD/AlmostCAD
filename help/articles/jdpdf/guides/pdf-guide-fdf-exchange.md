---
program: jdpdf
area: MARKUP
kind: guide
keywords: [fdf, export markups, import markups, send comments, share markups, markups only, gc review]
related: [pdf-export-fdf, pdf-import-fdf, pdf-guide-review, pdf-markups-table]
order: 50
---
# Exchanging markups with other PDF programs

There are two ways to trade markups with people who use other PDF programs. Send the PDF itself, or send only the markups in a small FDF file.

## Option 1: send the PDF
1. Press {{key:Ctrl+S}}.
2. Send the PDF. Your markups are standard PDF markups, so other PDF programs show them and let them edit them.
3. When it comes back, open it. Markups you made in AlmostPDF are editable again. Markups the other program changed or added show on the sheet and are listed as "From other programs". Replies and status changes made there come into your markups.

## Option 2: send only the markups (FDF)

**To send**
1. Open the drawings.
2. Click **Export FDF** (MARKUP › EXCHANGE). See [Export Markups (FDF)](cmd:export-fdf).
3. Pick a folder. A message says how many markups were saved.
4. Send the .fdf file. The other person needs the same drawings.

**To receive**
1. Open the same drawings the markups belong to.
2. Click **Import FDF** (MARKUP › EXCHANGE). See [Import Markups (FDF)](cmd:import-fdf).
3. Pick the .fdf file.
4. The new markups are selected, and a message says how many came in and how many were skipped.

Other PDF programs that can export and import comments as FDF make and read the same kind of file.

## What carries over
| From | Comes in as |
| --- | --- |
| AlmostPDF | Exactly as drawn, with replies, status and signature pictures. |
| Another PDF program | The nearest AlmostPDF markup: line, polyline, polygon, cloud, rectangle, ellipse, pen, highlight, strikeout, text box, callout, note. Length, polylength and area measurements come in as measurements at the page's scale. |
| Something with no match | Skipped, and counted in the message. |

## Good habits
- Page numbers matter: the FDF names the page by its place in the file. Do not reorder pages between export and import.
- Import is one undo step. If it is wrong, press {{key:Ctrl+Z}}.
- If a markup's id is already taken, the new one gets a fresh id. Nothing is overwritten.
- For a list to read or send to someone without a PDF program, use **Summary Report…** or **Export CSV…** in the [Markups List](cmd:markups-table).

## Scales travel too
Page scales and scale zones are saved in the PDF so other PDF programs read them as a scale and viewports. A scale set that way in another PDF program is read here when the file opens.
