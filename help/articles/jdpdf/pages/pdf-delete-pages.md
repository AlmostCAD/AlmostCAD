---
program: jdpdf
area: PAGES
kind: command
commands: [delete-pages]
keywords: [remove page, delete sheet, trash page]
related: [pdf-extract, pdf-guide-pages]
order: 72
---
# Delete Pages

Removes the pages you picked from the file, with the markups on them.

## How to use it
1. In the Pages panel, click the thumbnails to remove ({{key:Ctrl}}+click or {{key:Shift}}+click for more). If none are picked, the page you are looking at is used.
2. Click **Delete** in the ORGANIZE group on the PAGES tab. You can also right-click a thumbnail and pick **Delete Page**.
3. A box asks "Delete N page(s) and the markups on them?". Click **Delete**.

## Tips
- A file must keep at least one page. Trying to delete them all says "A PDF needs at least one page".
- The change is not final until you save. {{key:Ctrl+Z}} brings the pages back.
- To keep the pages as a new file before deleting them, use [Extract Pages](cmd:extract) with **Delete these pages from this file afterwards**.

## Where it is
{{ui:PAGES › ORGANIZE}}
On the ribbon the button is labeled **Delete**.

{{show:delete-pages}}
