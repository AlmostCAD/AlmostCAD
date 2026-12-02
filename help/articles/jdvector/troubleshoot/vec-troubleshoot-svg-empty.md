---
id: vec-troubleshoot-svg-empty
title: An SVG comes in empty
program: jdvector
area: Files
kind: troubleshoot
keywords: [svg empty, nothing imported, blank, text left out, image left out, not an svg, could not open, no drawing]
related: [vec-guide-place, vec-guide-files]
order: 101
summary: Why an SVG opens with nothing in it, and what to do about text and images.
---
# An SVG comes in empty

AlmostVector draws with lines and curves. An SVG that holds only other things has nothing to bring in.

## Look at the message
If nothing came in, a message says why. After **Open…** you see "Could not open (file name): (reason)". After **Place…** you see "Could not place (file name): (reason)". Common reasons:
- "This does not look like an SVG file, so nothing was imported." The file is not an SVG, or it is damaged.
- "The file is empty, so there is nothing to import."
- "The drawing is marked as not displayed, so nothing was imported."
- "The file is too large to read."

## Text and pictures are left out
If the file opens but looks empty, or is missing pieces, the notes window says "Left out because they cannot be drawn as lines and curves", followed by what was left out, like "3 text". Text, images and the like cannot be turned into lines and curves. Go back to the program that made the SVG and turn the text into outlines (shapes) first, then save it again.

## Other things the notes may say
- Gradients become one flat color. Patterns become a gray.
- A shape with a clip, mask or filter is drawn whole.
- "The file does not say how big the page is, so the page was sized to fit the drawing."

## If the page is not the size you expect
The page is read from the file. Sizes in px, pt, pc, in, mm, cm and Q are real sizes (96 px to the inch). To change the sheet afterward, use {{ui:File › Document Setup…}}.
