---
program: jdpdf
area: MARKUP
kind: command
commands: [link]
keywords: [hyperlink, jump to page, detail bubble link, go to sheet, url link]
related: [pdf-view-back, pdf-insert-index, pdf-guide-sheet-sets]
order: 51
---
# Link

Draws a clickable box that jumps to another page, or opens a web page or a file.

## How to use it
1. Pick **Link** in the REVIEW group on the MARKUP tab.
2. Drag a box over what links: a detail bubble, a sheet number, a spec note.
3. In the **Link** box, pick **Goes to**:
   - **A page in this file**: pick the **Page**, and under **Show** choose the whole page or an area of it (you drag the area after you click Add Link).
   - **A web page or a file**: type the address, like a web address or a path to a PDF.
4. Type a **Label** if you want words on a tag at the top of the box.
5. Click **Add Link**.

## Using a link
- With the Select tool, double-click the link, or right-click it and pick **Go to Link**.
- {{key:Alt+Left}} goes back to where you were. See [Previous View](cmd:view-back).

## Tips
- To change where it points, right-click and pick **Change Link…**.
- A web address opens in your browser. A file asks first and shows its path. A link to a PDF opens in its own tab, even when that PDF is in another folder: it opens when you click the link. A link never opens a Word, Excel or PowerPoint file from another PC on the network: copy it to this PC first.
- AlmostPDF will not start a program from a link, even if a PDF from outside carries one.
- [Insert Sheet Index](cmd:insert-index) makes a page of links to every sheet for you.

## Where it is
{{ui:MARKUP › REVIEW}}

{{show:link}}
