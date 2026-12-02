---
program: jdpdf
area: PAGES
kind: command
commands: [sheet-numbers]
keywords: [page labels, read title block, sheet number, sheet title, bookmarks per sheet, sort sheets]
related: [pdf-guide-sheet-sets, pdf-insert-index, pdf-split]
order: 85
---
# Sheet Numbers & Titles

Reads the sheet number and title off the title block of every page, and uses them as the page names.

## How to use it
1. Click **Sheet Nos.** in the SET group on the PAGES tab.
2. Next to **Sheet number box**, click **Pick**. Then drag a box round the sheet number on one title block. AlmostPDF reads the same spot on every page.
3. Do the same for the **Sheet title box**.
4. Check the list: one row per page with its **Sheet no.** and **Title**. A "!" marks a page where nothing was read. Type over any that are wrong.
5. Under **Use them for**, tick what you want:
   - **Page labels**: the page list and Go To show M-101 instead of 1.
   - **Bookmarks, one per sheet**: replaces the bookmarks there now.
   - **Sort the pages by sheet number**.
6. Click **Apply**.

## Tips
- The two boxes are remembered, so next time the dialog reads the set at once. **Pick Again** reads anew.
- It reads real text. On a scan, type the numbers.
- Sheet numbers feed [Insert Sheet Index](cmd:insert-index), the file names from [Split Document](cmd:split), and matching sheets in [Compare](cmd:compare).

## Where it is
{{ui:PAGES › SET}}
On the ribbon the button is labeled **Sheet Nos.**.

{{show:sheet-numbers}}
