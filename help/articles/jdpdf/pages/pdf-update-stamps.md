---
program: jdpdf
area: PAGES
kind: command
commands: [update-stamps]
keywords: [change watermark, edit watermark, change header, change footer, update page numbers, update bates, edit stamp]
related: [pdf-guide-stamps, pdf-remove-stamps, pdf-watermark, pdf-header-footer, pdf-page-numbers, pdf-bates]
order: 92
---
# Update Stamps

Changes a watermark, header and footer, page numbers or Bates numbers already on the pages: their words, look, place or the pages they are on.

## How to use it
1. Click **Update** (Update Stamps) in the STAMPS group on the PAGES tab. AlmostPDF looks through the pages.
2. The list shows each stamp with its words and its pages. Pick one.
3. Click **Change…**. The stamp's own box opens with its settings (**Change Watermark**, **Change Header & Footer**, **Change Page Numbers** or **Change Bates Numbers**).
4. Change what you need, the pages in **Apply to** too, and click **Update**. The old copy goes from every page; the changed one goes on the pages you chose.

One undo step puts it back as it was.

## What it finds
- Every stamp AlmostPDF put on, also in a file saved and opened again.
- Stamps another program marked the standard way are listed as "from another program". They can be taken off with [Remove Stamps](cmd:remove-stamps), not changed.

When the file has no stamps, a message says so.

## Where it is
{{ui:PAGES › STAMPS}}

{{show:update-stamps}}
