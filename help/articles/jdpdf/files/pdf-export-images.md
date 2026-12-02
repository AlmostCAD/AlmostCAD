---
program: jdpdf
area: PAGES
kind: command
commands: [export-images]
keywords: [export png, export jpeg, save page as picture, pdf to image, pdf to png, pdf to jpg, page picture, image of sheet]
related: [pdf-guide-scans-images-print, pdf-new-from-images, pdf-split, pdf-save-flat]
order: 79
---
# Export Pages as Images

Writes pages out as pictures, one PNG or JPEG file per page, named after each page's sheet number.

## How to use it
1. Click **Export** in the IMAGES group on the PAGES tab, or pick **Export Pages as Images…** in the File menu.
2. Under **Apply to** pick **All pages**, **This page**, **Pages…** (then type a list like 1-3, 7 or M-101), or **The pages picked in the Pages panel**.
3. Pick the **Format**: PNG (sharp lines, larger files) or JPEG (photos and scans, smaller files).
4. Pick the **Resolution**: 72, 96, 150, 200, 300 or 600 dpi.
5. Leave **Include markups** ticked to put your markups in the pictures, or untick it for the clean drawing.
6. On the desktop, click **Folder…** and pick where the pictures go. The web version puts them in your browser's downloads.
7. The list at the bottom shows each file's name and its size in pixels. Click **Export**.

## What you get
- A page with a sheet number is named after it, with its title: M-101 Duct Plan.png. A page with none is named after the file: Set - page 2.png. The same name twice gets (2).
- A file already in the folder is never replaced: the new one gets (2), (3)...
- The resolution is written into each file, so the picture prints at the sheet's own size.
- When it is done a message says "Exported N pictures", and the folder opens on the desktop.

## Tips
- A big sheet at a high resolution makes a very large picture. One picture holds at most 60 million pixels: above that the page is made at the highest resolution that fits, and the list says so ("... dpi: the most one picture holds").
- Use PNG for line work. JPEG blurs thin lines a little.

## Where it is
{{ui:PAGES › IMAGES}} · {{ui:File menu}}

{{show:export-images}}
