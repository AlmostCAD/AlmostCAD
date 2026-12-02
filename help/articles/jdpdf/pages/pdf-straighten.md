---
program: jdpdf
area: PAGES
kind: command
commands: [straighten]
keywords: [deskew, crooked scan, tilted page, straighten scan, rotate small angle, level the drawing]
related: [pdf-guide-scans-images-print, pdf-rotate-cw, pdf-rotate-ccw]
order: 82
---
# Straighten Pages

Turns a crooked scan level. It measures how far each page is tilted and turns the drawing back by that much. The page itself keeps its size and its quarter turn.

## How to use it
1. Go to the page, then click **Straighten** in the SCAN group on the PAGES tab.
2. Under **Apply to** pick **This page** (picked at the start), **All pages**, a list, or the pages picked in the Pages panel.
3. The box measures each page and lists it: a small picture, the page number, the tilt it found (for example "2.00° counter-clockwise (lines)") and the **Turn (°)** it will make (+ turns counter-clockwise, - clockwise).
4. Change a turn if you like, or untick a page to leave it alone. A page under 0.1° reads "level" and starts unticked.
5. Click **Straighten**. A message says "Straightened N pages".

One undo puts the pages back as they were.

## What you get
- The tilt is read from the page's lines of text and linework. A page that has neither but has text in it (a scan with a text layer) is read from the text. A page where neither tells reads "cannot tell" and turns 0 unless you type a turn.
- Your markups on the page turn with the drawing, and so do markups made by other programs. The page's scale, bookmarks and links to it follow too.
- The corners the turn brings in are white.

## Tips
- Turns up to 8° are measured; you can type from -45° to 45°. A turn outside that is refused: the box names the page, says the range and points to Rotate.
- For a quarter turn use [Rotate Right](cmd:rotate-cw) or [Rotate Left](cmd:rotate-ccw).

## Where it is
{{ui:PAGES › SCAN}}

{{show:straighten}}
