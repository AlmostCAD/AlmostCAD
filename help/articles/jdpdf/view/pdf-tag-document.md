---
program: jdpdf
area: VIEW
kind: command
commands: [tag-document]
keywords: [tag document, tagged pdf, accessibility, accessible pdf, screen reader, structure, headings, reading order, make accessible, autotag]
related: [pdf-guide-accessibility, pdf-reading-order, pdf-alt-text, pdf-a11y-check]
order: 80
---
# Tag Document

Tag Document gives a PDF its tags: the headings, paragraphs, lists, tables, figures and form fields a screen reader reads, in the order a person reads the page. It reads them from the page's own text and drawing. Nothing on the page moves or changes look.

## How to use it
1. Click **Tag** in the ACCESSIBILITY group on the VIEW tab.
2. In **Pages**, keep every page or type a list such as 1-3, 7. **This page** puts in the page showing. A page past the end, alone or at the end of a range (9, or 1-99, in a 4-page file), is refused with a message and nothing is tagged.
3. **Title** is what PDF readers show in their window title bar. It is the document's one title, the same one [Document Properties](cmd:doc-props) shows: it starts from that title, else the first heading, else the file name, and changing it here changes it there.
4. Pick the **Language** the words are in.
5. Click **Tag**. A box shows which page is being read.

The **Tags** tab of the left panel opens with the result. A message says how many headings, lists, tables, figures and form fields were found. The whole run is one step: Undo takes it all back.

## What it finds
- **Headings**: text bigger than the body text, short, one to three lines. The biggest size is Heading 1, the next Heading 2, and so on to 6. A short bold line at the body size is a heading too, one level below the sized ones.
- **Paragraphs**: lines that run on from each other.
- **Lists**: lines that start with a bullet, a number (1. or 1)) or a letter (a.), two or more lined up. The bullet or number is the item's label.
- **Tables**: short lines that line up in rows and columns. A first row in bold, in capitals or bigger than the next row becomes header cells.
- **The title block** of a drawing sheet (a strip at the right or bottom edge ruled off by a long line, on paper 11x17 or bigger): a table named Title block. A row with a label and a value beside it has the label as its header cell.
- **Figures**: pictures, and drawings (lines near each other). The words on a drawing (room names, notes) are read inside its figure. A figure needs alt text: see [Alt Text](cmd:alt-text).
- **Form fields**: each fillable field, with its tooltip as its description.
- **Artifacts**: what a screen reader skips. The page border, single rules, boxes around text, a running header or footer (the same words at the top or bottom of two pages or more) and page numbers.

## Tips
- Tagging some pages again replaces their tags and keeps the rest.
- Save the file to write the tags into it. The saved PDF is a standard tagged PDF that other PDF programs read.
- Check the result with [Accessibility Check](cmd:a11y-check) and fix the order in [Reading Order](cmd:reading-order).
- A page changed with Edit PDF after it was tagged loses its tags when you save. The check says so, and its **Tag** button tags the page again.
- Save Flattened Copy does not carry the new tags.

## Where it is
{{ui:VIEW › ACCESSIBILITY}}

{{show:tag-document}}
