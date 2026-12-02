---
program: jdpdf
area: VIEW
kind: command
commands: [a11y-check]
keywords: [accessibility check, check accessibility, accessible pdf, contrast, alt text missing, untagged, table headers, reading order, report]
related: [pdf-guide-accessibility, pdf-tag-document, pdf-reading-order, pdf-alt-text]
order: 83
---
# Accessibility Check

Accessibility Check lists what keeps a PDF from reading well with a screen reader, each problem with **Show** and a button that fixes it (**Fix**, **Tag** or **Alt Text...**).

## How to use it
1. Click **Check** in the ACCESSIBILITY group on the VIEW tab.
2. In **Pages**, keep every page or type a list. **This page** puts in the page showing. A page past the end, alone or at the end of a range, is refused with a message.
3. Tick what to check for (all are ticked):
   - **Document title**: the file has a title.
   - **Document language**: the file says what language it is in.
   - **Pages and content tagged**: every page has tags, nothing on a page is left out of them, no tag points at content that is gone, and no page changed after it was tagged.
   - **Figures have alt text**.
   - **Text contrast against its fill**: a contrast of at least 4.5 to 1 between text and what is behind it (3 to 1 for large text: 18 pt, or 14 pt bold). Text on a picture is not measured.
   - **Tables have header cells**.
   - **Reading order follows the page**: a block read after the one below it in the same column.
4. Click **Check**. A message says how many problems were found.

The results show in the **Tags** tab of the left panel, under the tree.

## Show and the fix buttons
- **Show** scrolls to the problem and outlines it on the page in orange. Clicking the row does the same.
- The button beside **Show** does what fixes it, as one Undo step:
  - no title or language: **Fix** opens the **Title and Language** box;
  - a document or page not tagged, or a page changed after tagging: **Tag** tags it again;
  - a figure with no alt text: **Alt Text...** opens [Alt Text](cmd:alt-text);
  - a table with no header cells: **Fix** makes its first row header cells;
  - a block read out of order: **Fix** moves it before the one below it.
- Low contrast has no fix button: change the text color with [Edit Text](cmd:edit-text) or [Edit Paragraph](cmd:edit-paragraph).

A fixed problem leaves the list. Run the check again to see the file as it is now.

## Tips
- **CSV** at the foot of the panel saves the list as a spreadsheet file (Rule, Page, Problem, Fix).
- The X on the results heading closes them.

## Where it is
{{ui:VIEW › ACCESSIBILITY}}

{{show:a11y-check}}
