---
program: jdpdf
area: PAGES
kind: guide
keywords: [scans, pictures, images, photos, duplex, blank pages, crooked scan, deskew, export images, print to scale, tile, poster, overlay, find tags, pattern]
related: [pdf-new-from-images, pdf-insert-images, pdf-export-images, pdf-remove-blank, pdf-collate-duplex, pdf-straighten, pdf-find-pattern, pdf-highlight-hits, pdf-print, pdf-guide-pages, pdf-guide-printing-saving]
order: 72
---
# Scans, pictures and printing to scale

These tools take paper into a PDF and back out: pictures in and out of pages, cleaning up a scan, finding every tag in a set, and printing a sheet so it measures true.

## Pictures in and out
| Command | What it does |
| --- | --- |
| [New PDF from Images](cmd:new-from-images) | A new file, one page per picture. |
| [Insert Images as Pages](cmd:insert-images) | Pictures into the open file, before or after this page or at the end. |
| [Export Pages as Images](cmd:export-images) | Pages out as PNG or JPEG, one file per page named after its sheet number. |

A picture's page is either the picture's own size at a resolution (200 dpi for a scan), or a paper size with the picture fitted inside a 1/4" margin. All three are in {{ui:PAGES › IMAGES}}; the File menu has New PDF from Images and Export Pages as Images too.

## Cleaning up a scan
Do these in this order, all in {{ui:PAGES › SCAN}}:
1. [Collate Duplex Scan](cmd:collate-duplex): a stack scanned fronts first, then backs, goes back to front 1, back 1, front 2...
2. [Remove Blank Pages](cmd:remove-blank): the blank backs go. The box shows each page and how much of it is inked before anything is removed.
3. [Straighten Pages](cmd:straighten): each crooked page is measured and turned level. Your markups turn with the drawing.

Each one is a single undo step.

## Finding every tag
[Find by Pattern](cmd:find-pattern) ({{key:Ctrl+Shift+F}}) finds tags by their shape: VAV-# for VAV-1 to VAV-9, SA-## for SA-01 to SA-99, FCU-* for every fan coil. Tick **Whole words** so VAV-# does not find the start of VAV-12. Every hit is listed with its page and sheet number. [Highlight All Hits](cmd:highlight-hits) then marks every one with a highlight markup, in one undo step.

## Printing to scale
[Print](cmd:print) ({{key:Ctrl+P}}) lays the pages on the paper you pick:
- **Fit to Paper**: each page as large as fits. The scale on paper will not read true.
- **Actual Size (100%)**: an inch on the sheet is an inch on paper, so a 1/4" = 1'-0" sheet measures right with a scale rule.
- **Custom**: any percent, for a half-size set at 50%.

A 36 x 24 sheet at 100% does not fit on a small printer. Tick **Tile Large Pages** and it prints across several sheets. Each repeats the **Overlap** of its neighbor; **Cut marks** show where to trim and where the next sheet laps over, and the **Page key** under each says which tile it is (A1 is the top left) with a small map. Trim the margin of one sheet, lay it on the next at the dashed ticks, and tape.

**Overlay** prints a page of another PDF over every sheet: your shop's border or title block.

The preview in the Print box shows each printed sheet. The web version cannot print: **Save as PDF…** saves the same sheets as a PDF to print from your computer.
