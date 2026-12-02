---
program: jdpdf
area: PAGES
kind: command
commands: [collate-duplex]
keywords: [duplex, two sided scan, front and back, interleave, collate, reorder scan, odd even pages]
related: [pdf-guide-scans-images-print, pdf-remove-blank, pdf-show-pages]
order: 81
---
# Collate Duplex Scan

Puts a two-sided scan back in reading order. A scanner that only does one side makes you feed the stack twice: all the fronts, then the stack turned over for the backs. The file then reads front 1, front 2, front 3 ... back 3, back 2, back 1. Collate makes it front 1, back 1, front 2, back 2 ...

## How to use it
1. Click **Collate** in the SCAN group on the PAGES tab.
2. Under **Apply to**, pick the pages that make up the scan (All pages starts picked). Other pages keep their places.
3. Leave **The backs were scanned last page first (the stack turned over)** ticked for the usual way. Untick it when the backs are in the same order as the fronts.
4. The strip shows the new order: fronts white, backs orange.
5. Click **Collate**. A message says "Collated N pages".

One undo puts the scan order back.

## Tips
- The first half of the pages are taken as the fronts. With an odd count, the last front has no back.
- Run [Remove Blank Pages](cmd:remove-blank) after it to drop the blank backs.
- It needs three pages or more.

## Where it is
{{ui:PAGES › SCAN}}

{{show:collate-duplex}}
