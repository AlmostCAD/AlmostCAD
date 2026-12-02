---
program: jdpdf
area: PAGES
kind: command
commands: [split]
keywords: [break up pdf, one file per sheet, separate sheets, divide pdf]
related: [pdf-combine, pdf-extract, pdf-guide-pages]
order: 78
---
# Split Document

Cuts the file into several files, written to a folder.

## How to use it
1. Pick **Split Document…** in the File menu, or **Split** in the ORGANIZE group on the PAGES tab.
2. Under **Split**, pick how: **Every page its own file (named by sheet number)**, **Every few pages** (then set **Pages per file**), or **At each bookmark** (only when the file has bookmarks).
3. Click **Folder…** and pick where the files go.
4. Tick **Keep markups** if you want them in the pieces.
5. The list shows the first six file names and how many pages each has. Click **Split**.

## Tips
- Files named by sheet number use the sheet number and title (for example M-101 Floor Plan). Pages with no number are named "<file> - page 3".
- If two files get the same name, the second becomes "name (2).pdf". Nothing is overwritten.
- The folder opens when it is done. If some files could not be written, a box lists them.
- Your open file is not changed. Give pages sheet numbers first with [Sheet Numbers & Titles](cmd:sheet-numbers).

## Where it is
{{ui:PAGES › ORGANIZE}}
On the ribbon the button is labeled **Split**.

{{show:split}}
