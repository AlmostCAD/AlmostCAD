---
program: jdpdf
area: PAGES
kind: guide
keywords: [organize pages, page tools, reorder, merge, split, new pdf, blank page, copy pages between files, thumbnails]
related: [pdf-show-pages, pdf-combine, pdf-split, pdf-extract, pdf-insert-blank, pdf-new]
order: 60
---
# Pages: insert, delete, rotate, extract, combine

Page work is on the PAGES tab. Commands act on the thumbnails you pick in the Pages panel, or on the page you are looking at if none are picked.

## Pick pages
1. Open the Pages panel (**Pages** on the VIEW tab).
2. Click a thumbnail. {{key:Ctrl}}+click adds or removes one. {{key:Shift}}+click picks a range.

## Rotate
Press {{key:Ctrl+]}} for [Rotate Right](cmd:rotate-cw) or {{key:Ctrl+[}} for [Rotate Left](cmd:rotate-ccw). Right-click a thumbnail for **Rotate 180°**. Markups turn with the page.

## Reorder
Drag thumbnails up or down. A line shows where they will land.

## Delete
Pick the pages and click [Delete](cmd:delete-pages). Confirm the question. A file keeps at least one page.

## Insert pages
- **Blank pages**: [Insert Blank Pages](cmd:insert-blank). Pick the size, orientation, how many and where.
- **Pages from another PDF**: [Insert PDF Pages](cmd:insert-file). Pick the file, the pages, and where.
- **Pages from an open file**: in the same box pick **Pages from another open file**.
- **A sheet index**: [Insert Sheet Index](cmd:insert-index).
- By drag: drop a PDF onto the page list, or drag pages onto another tab.

## Copy pages between files
Right-click a page, pick **Copy Page**, switch to the other file, right-click a page and pick **Paste Pages After**. Markups come with the pages. Or drag the pages to the other file's tab.

## Duplicate
[Duplicate Pages](cmd:duplicate-pages) copies the pages, markups and scale right after them.

## Extract and split
- [Extract Pages](cmd:extract): choose the pages and save them as a new PDF. Tick **Delete these pages from this file afterwards** to move them.
- [Split Document](cmd:split): one file per sheet, every few pages, or at each bookmark. Files go to the folder you pick.

## Combine
[Combine Files](cmd:combine) puts several PDFs into one new set. Add files, a folder or your open files, put them in order, set the pages and a bookmark for each, and click **Combine**.

## Replace sheets
[Replace Pages](cmd:replace-pages) swaps pages for revised ones and keeps your markups, scale and sheet number.

## Crop and paper size
[Crop](cmd:crop) shows only part of a page. [Page Size](cmd:page-size) puts pages on other paper and keeps scale and markups right.

## Start a new file
[New Blank PDF](cmd:new) makes a file of blank sheets.

## Move around
[First](cmd:first-page), [Previous](cmd:prev-page), [Next](cmd:next-page) and [Last](cmd:last-page) page, or type a page or sheet number in the status bar.

## Tips
- All page changes are undoable with {{key:Ctrl+Z}} until you close the file, and are saved when you save.
- Page changes do not touch your original file until you press Save. Use [Save As](cmd:save-as) to keep both.
- Name your sheets first with [Sheet Numbers & Titles](cmd:sheet-numbers). Split, index and compare all use them.
