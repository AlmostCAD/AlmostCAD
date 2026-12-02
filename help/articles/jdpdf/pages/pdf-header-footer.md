---
program: jdpdf
area: PAGES
kind: command
commands: [header-footer]
keywords: [header, footer, header and footer, file name on every page, date on every page, sheet number on every page, page x of y, fields]
related: [pdf-guide-stamps, pdf-page-numbers, pdf-bates, pdf-update-stamps, pdf-sheet-numbers]
order: 89
---
# Header & Footer

Writes a line of text at the top and the bottom of the pages, in up to six places: left, center and right of the header and of the footer. Fields fill in each page's own number, the date, the file name and the sheet number and title.

## How to use it
1. Click **Header** (Header & Footer) in the STAMPS group on the PAGES tab.
2. Type in the six boxes under **Header** and **Footer** (left, center, right). Leave a box empty for nothing there.
3. To add a field, click in a box where it goes, then pick it in **Field**:
   - {page} the page number, {pages} the page count
   - {date} the date, in the **Date format** you pick
   - {file} the file name
   - {sheet} the sheet number (the page number when the page has none), {title} the sheet title. Set them with [Sheet Numbers & Titles](cmd:sheet-numbers).
   - A word in braces that is not one of these, such as {bogus}, is not a field: the box says so and lists the fields, and Apply waits until it is fixed.
4. **{page} counts**: **The page's place in the file**, or **Count the chosen pages from** a **Start at** number (only the pages you stamp are counted).
5. Set the **Top margin**, **Bottom margin**, **Left margin** and **Right margin** (1/2", 0.5 or 12mm), then the **Font**, **Size (pt)**, **Color** and **Opacity**.
6. Pick the pages in **Apply to**. The header and footer show on the pages while the box is open. Click **Apply**.

The box warns under the pages when:
- a margin does not fit the page: a header or footer line keeps to its half of the page, so a top or bottom margin can be up to half the page's height less the text size, and a left or right margin up to half its width. The message names the margin, the page size and the most that fits, and Apply waits until it fits the smallest page chosen.
- a place you filled already has a header, footer, page number or Bates number of another stamp on those pages: the two would print over each other. Pick another place, or change that stamp with [Update Stamps](cmd:update-stamps).
- a page list is not understood: the message says what is wrong (a page past the end, a list that runs backwards, a word that is not a page or sheet number) and how many pages the file has.

Undo takes it off again in one step.

## What you get
- {date} is the day you stamped it. When you change it later with [Update Stamps](cmd:update-stamps), tick **Use today's date** to move it on.
- On a turned sheet the header and footer read level at the top and bottom as the sheet is shown.
- The header is marked as a standard header and the footer as a standard footer in the file, so they print and other PDF programs show them.
- The numbers follow the pages: delete or move a page and the next save numbers them again.

## Where it is
{{ui:PAGES › STAMPS}}

{{show:header-footer}}
