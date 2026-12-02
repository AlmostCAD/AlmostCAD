---
program: jdpdf
area: PAGES
kind: command
commands: [remove-blank]
keywords: [blank pages, empty pages, delete blank, scan cleanup, remove empty sheets, duplex blank backs]
related: [pdf-guide-scans-images-print, pdf-collate-duplex, pdf-delete-pages]
order: 80
---
# Remove Blank Pages

Finds the pages with nothing on them (the blank backs of a two-sided scan, say) and takes them out.

## How to use it
1. Click **Remove** in the SCAN group on the PAGES tab.
2. Under **Apply to**, pick the pages to look at (All pages starts picked).
3. The box reads each page and lists them: a small picture of the page, its number, how much of it is inked, and **Goes** or **Stays**.
4. **Blank up to** sets the line: a page inked less than this percent goes. It starts at 0.02%.
5. **Keep pages that have markups** (ticked) keeps a blank page you marked up; the list says "Has markups".
6. Tick or untick any page in the list to decide yourself.
7. Click **Remove**. A message says "Removed N blank pages".

One undo brings the pages back, with their markups.

## Tips
- Specks and dust are not counted, and neither is a strip along the edges where scanners leave a dark border. A page with a few words reads 0.05% or more.
- A PDF keeps at least one page: if every page would go, the box says "A PDF needs at least one page: keep one".
- A file of one page has nothing to remove: a message says so.

## Where it is
{{ui:PAGES › SCAN}}

{{show:remove-blank}}
