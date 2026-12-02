---
program: jdpdf
area: VIEW
kind: guide
keywords: [accessibility, accessible pdf, tagged pdf, screen reader, section 508, reading order, alt text, tags, structure]
related: [pdf-tag-document, pdf-reading-order, pdf-alt-text, pdf-a11y-check]
order: 40
---
# Making a PDF accessible

A screen reader reads a PDF aloud from its **tags**: the headings, paragraphs, lists, tables and figures, in reading order, with words for every picture. A PDF from a drafting program or a scanner usually has none. AlmostPDF builds them, lets you correct them, and checks the result.

## The tools
All four are in the {{ui:VIEW › ACCESSIBILITY}} group.

| Command | What it does |
|---|---|
| [Tag Document](cmd:tag-document) | Builds the tags from the pages' own text and drawing, and sets the title (the document's own, as in Document Properties) and language. |
| [Reading Order](cmd:reading-order) | Opens the **Tags** tab of the left panel: the tags as a tree to check, retype and drag into order. |
| [Alt Text](cmd:alt-text) | Gives a figure the words a screen reader says for it. |
| [Accessibility Check](cmd:a11y-check) | Lists the problems, each with Show and a button that fixes it (Fix, Tag or Alt Text...), and saves the list as CSV. |

## Step by step
1. **Tag the document.** Click **Tag**, check the title and language, click **Tag**. Headings come from text size and weight, lists from bullets and numbers, tables from text that lines up in rows and columns, figures from pictures and drawings. Running headers, footers, page numbers and the page border become artifacts, which a screen reader skips.
2. **Look over the tags.** In the Tags panel, click a row to see its place outlined on the page. Change a wrong type with the list at the top. Drag a row to put it where it is read.
3. **Describe the figures.** Pick each figure and click **Alt Text...**. Say what it shows.
4. **Check it.** Click **Check**. Fix what it finds, then check again.
5. **Save.** The tags go into the PDF when you save. The file is a standard tagged PDF: its title shows in the window title bar of PDF readers, and other PDF programs read its tags and alt text.

## On drawing sheets
On a sheet 11x17 or bigger, the title block strip at the right or bottom edge becomes a table named **Title block**. A row with a label and a value beside it has the label as its header cell. The plan becomes a figure with its room names and notes read inside it. Give the figure alt text that says what the sheet shows, for example "Duct plan, level 1, supply and return".

## Good to know
- Every change is one step of Undo, and Save writes it.
- Tagging some pages again keeps the other pages' tags.
- A page changed with Edit PDF after it was tagged loses its tags when you save. The check says so, and its **Tag** button tags it again.
- Markups are not tagged: they are comments on the drawing, not part of it.
- Save Flattened Copy does not carry the new tags.
