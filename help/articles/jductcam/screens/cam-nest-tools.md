---
program: jductcam
area: Nest
kind: reference
commands: []
keywords: [select, pan, measure, move, item, sep cut, shear cut, label, dim, note, filler, line, rect, circle, etch, erase, snap, distance, separation cut, tool column, nudge]
related: [cam-nest-screen, cam-nest-manual-layout, cam-piece-label, cam-nest-extras]
order: 41
summary: What each tool in the Nest tool column does, and the message each one shows.
---
# Nest tools

The tool column at the left of the Nest tab has four groups. Click a tool, then click or drag on a sheet. The line under the header tells you what the tool wants.

## NAV

| Tool | Message on the screen | What it does |
| --- | --- | --- |
| SELECT | Click a part · shift-click adds · drag empty metal to marquee-select | Picks parts. The selection shows in the right-hand panel. |
| PAN | Drag to pan · Ctrl + mouse wheel zooms | Slides the view. |
| MEASURE | Click two points — snaps to corners, midpoints, and edges · shows ∥ gap / ⊥ between edges | Shows the distance and the X and Y difference. |

## EDIT

| Tool | Message on the screen | What it does |
| --- | --- | --- |
| MOVE | Drag parts — snaps to 1/16″ · multi-drag moves the whole selection | Moves parts by hand. |
| ITEM | Click a part to jump to its Takeoff item | Takes you to that part's item on the Takeoff tab. |
| SEP CUT | Drag the red separation line to leave extra drop | Moves the separation cut. On a sheet machine with a shear cut it reads SHEAR CUT. On a fixed sheet it is off, because there is no separation cut. |
| LABEL | Click a part to preview its label | Opens the PIECE LABEL card. |

## DRAW

| Tool | What it does |
| --- | --- |
| DIM | Click two points to place a dimension that stays on the sheet. |
| NOTE | Click to pin a note. Click a pin to remove it. |
| FILLER | Drag a box on empty metal to add a filler blank. |

## SKETCH

| Tool | What it does |
| --- | --- |
| LINE | Drag a cut line. It snaps to part corners and 1/16″. |
| RECT | Drag a rectangular cutout. It is cut with the sheet. |
| CIRCLE | Drag from the center outward to cut a round hole. |
| ETCH | Click to place marker text that is etched, not cut. The plate stays. |
| ERASE | Click a sketch line, a dimension or a note to delete it. |

## MEASURE

1. Pick MEASURE.
2. Click the first point, then the second.
3. A line and a figure appear: the distance, then ΔX and ΔY in fractions.

Each click snaps to a part corner, a midpoint or an edge when you click close to it. A ring around the cross means it snapped.

## Keys on the sheet

- Arrow keys nudge the selected parts 1/16". {{key:Shift}} with an arrow moves 1".
- {{key:R}} turns the selection.
- {{key:Esc}} clears the selection.
- {{key:Page Up}} and {{key:Page Down}} change the sheet.

## MOVE and SEP CUT

These two change the nest. See [Moving pieces on the sheet](help:cam-nest-manual-layout).

> Tip: Use SELECT first to find a part, then MOVE to place it. A selected part is drawn darker with a heavier outline.
