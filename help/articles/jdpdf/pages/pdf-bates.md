---
program: jdpdf
area: PAGES
kind: command
commands: [bates]
keywords: [bates, bates numbering, bates numbers, number every page, submittal numbering, document control numbers, legal numbering]
related: [pdf-guide-stamps, pdf-page-numbers, pdf-update-stamps, pdf-remove-stamps]
order: 91
---
# Bates Numbering

Gives every page its own number, such as JOB-000001, JOB-000002 …, for a submittal or a set handed over.

## How to use it
1. Click **Bates** (Bates Numbering) in the STAMPS group on the PAGES tab.
2. Type a **Prefix** and a **Suffix** if you want them, the **Start number** (a whole number from 0 to 999999999999), and the **Digits** (1 to 12; the number is padded with zeros: 6 digits makes 000001). A start number below 0, blank or with a fraction, or digits outside 1 to 12, is refused with the range: nothing is changed for you.
3. The line under them shows the first and last number, for example "JOB-000001 to JOB-000012 on 12 pages".
4. Pick the **Position** and the **Margin** from the edge, then the **Font**, **Size (pt)** and **Color**.
5. Pick the pages in **Apply to**, or, with more than one file open, tick **Number across all N open files, in tab order**: every page of each open file is numbered, the second file going on where the first one ends.
6. Click **Apply**.

The box warns when the place already has a header, footer or another Bates run on those pages (a second run at the same spot would print over the first), and refuses a margin that does not fit the page, saying the most that fits.

Each file gets one undo step. With only one file open, the numbers run across its pages; open the other files first to number them as one set.

## What you get
- The numbers run over the stamped pages in page order. Move or delete a page and the next save numbers them again.
- Each file must be saved to keep its numbers.

## Where it is
{{ui:PAGES › STAMPS}}

{{show:bates}}
