---
program: jdpdf
area: File menu
kind: guide
keywords: [print, save, flatten, save as, export, send to customer, protected pdf, password, permanent markups]
related: [pdf-save, pdf-save-as, pdf-save-flat, pdf-print, pdf-recovery, pdf-guide-scans-images-print, pdf-export-images]
order: 70
---
# Printing, saving and flattening

## Save your work
1. Press {{key:Ctrl+S}}. See [Save](cmd:save). A message says "Saved <name>".
2. A dot on the tab and "Not saved" in the status bar mean there are changes not saved yet.
3. [Save As](cmd:save-as) ({{key:Ctrl+Shift+S}}) writes the work under another name and switches to it.

Saving writes your markups as real PDF markups. AlmostPDF also keeps its own notes inside each one, so they open editable next time. The other programs just see ordinary markups.

When you close a file with changes, a box asks **Save**, **Don't Save** or **Cancel**.

## Protected files
A PDF with an owner password or restrictions opens here. If it asks for a password to open, type it. A message then says "<name> is protected: Save keeps its password" for a file that needed a password, or "<name> had permissions set: Save writes it without them unless File › Security… sets them again" for one that only had restrictions. [Security](cmd:security) changes or removes the protection. Use **Save As** if you want to keep the protected original.

## Send out a clean copy: flatten
1. Pick **Save Flattened Copy…** in the File menu. See [Save Flattened Copy](cmd:save-flat).
2. Keep the suggested name ("<name> - flattened.pdf") or change it, and save.

The copy has every markup and typed form field burned into the pages. Nobody can move or delete them. Your open file stays editable.

Flatten when you send a drawing to someone who should see the markups but not change them. Keep the editable file for yourself.

## Send only some pages
[Extract Pages](cmd:extract) writes the pages you pick to a new PDF. [Split Document](cmd:split) writes a file per sheet.

## Print
1. Press {{key:Ctrl+P}}. See [Print](cmd:print).
2. Type the **Pages**, pick the **Paper**, the **Scale** (Fit to Paper, Actual Size (100%) or Custom), the **Quality** and decide **Print markups**.
3. Watch the preview on the right, then click **Print…** and pick the same paper in your system's window, at 100%.

Fit to Paper makes a big sheet small on small paper, so it does not measure true. Actual Size prints an inch as an inch; **Tile Large Pages** splits a big sheet across several sheets with an overlap, cut marks and a page key. **Overlay** prints a border or title block from another PDF on every page. See [Scans, pictures and printing to scale](help:pdf-guide-scans-images-print).

The web version saves the printed pages as a PDF (**Save as PDF…**) to print from your computer.

For a drawing of fine lines, use **High (300 dpi)**.

## Reports and lists
- **Summary Report…** in the [Markups List](cmd:markups-table): a PDF of the markups with their statuses and replies.
- [Export Markups (CSV)](cmd:export-csv): the markups as a spreadsheet.
- [Export Takeoff (JSON)](cmd:export-takeoff): the measurements and totals.
- [Export Markups (FDF)](cmd:export-fdf): the markups alone, for other PDF programs.

## Recovery
AlmostPDF writes a recovery copy of any file with unsaved changes every minute. See [Recovering unsaved work](help:pdf-recovery).

> Tip: Save before you print or flatten a big set, so a hiccup in the printer or the file picker never costs you your markups.
