---
program: jdpdf
area: PAGES
kind: command
commands: [page-numbers]
keywords: [page numbers, number pages, page 1 of 12, paginate, number the set]
related: [pdf-guide-stamps, pdf-header-footer, pdf-bates, pdf-update-stamps]
order: 90
---
# Page Numbers

A quick way to number the pages: one field of [Header & Footer](cmd:header-footer) in one place.

## How to use it
1. Click **Page Nos.** (Page Numbers) in the STAMPS group on the PAGES tab.
2. Pick the **Position**: top or bottom, left, center or right. It starts at bottom center, so it stays clear of the page number [Header & Footer](cmd:header-footer) puts bottom right.
3. Pick the **Format**: 1, Page 1, Page 1 of 12, 1 / 12, 1 of 12, or Sheet M-101 (the sheet number).
4. **Number by**: **The page's place in the file**, or **Count the chosen pages from** a **Start at** number. Use this to leave a cover sheet unnumbered: apply to pages 2- and start at 1.
5. Set the **Margin** from the edge, the **Font**, **Size (pt)** and **Color**.
6. Pick the pages in **Apply to** and click **Apply**.

The box warns when the place already has a header, footer or Bates number of another stamp on those pages (the two would print over each other), and refuses a margin that does not fit the page (it says the most that fits) or a format with a word in braces that is not a field.

Undo takes the numbers off again in one step.

## Tips
- The numbers are page stamps: change or remove them with [Update Stamps](cmd:update-stamps) and [Remove Stamps](cmd:remove-stamps).
- For more than one line of text, use [Header & Footer](cmd:header-footer).

## Where it is
{{ui:PAGES › STAMPS}}

{{show:page-numbers}}
