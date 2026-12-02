---
program: jdpdf
area: PAGES
kind: command
commands: [remove-stamps]
keywords: [remove watermark, delete watermark, remove header, remove footer, remove page numbers, remove bates, clean stamps]
related: [pdf-guide-stamps, pdf-update-stamps, pdf-watermark]
order: 93
---
# Remove Stamps

Takes watermarks, headers, footers, page numbers and Bates numbers off the pages: the ones AlmostPDF put on, and the ones another program marked the standard way.

## How to use it
1. Click **Remove** (Remove Stamps) in the STAMPS group on the PAGES tab. AlmostPDF looks through the pages.
2. Tick the stamps to take off. **All of them** ticks or clears the whole list.
3. In **Apply to**, pick the pages to take them off (All pages, This page, Pages…, Odd or Even).
4. Click **Remove**.

Everything taken off in one go is one undo step.

## What you get
- A stamp from another program is cut out of the page content; the rest of the drawing stays as it was. The page keeps its markups, scale, crop and turn.
- Only marks made the standard way are found. Words another program simply drew on the page are part of the drawing: use [Edit Objects](cmd:edit-objects) or [Edit Text](cmd:edit-text) for those.
- Save the file to keep the change.

## Where it is
{{ui:PAGES › STAMPS}}

{{show:remove-stamps}}
