---
program: takeoff
area: REVIEW
kind: guide
commands: []
keywords: [legend, symbols, symbol legend, damper symbol, sensor, valve, switch, find symbols, matched, rotated, mirrored]
related: [tk-guide-lists, tk-guide-review, tk-guide-layers]
order: 60
---
# Legend symbols

Many drawings have a legend sheet. It shows each symbol next to what it means. AlmostTakeoff reads the legend and finds the same symbols on the plans.

## How it works
1. The legend sheet must have a ruled table headed SYMBOL and DESCRIPTION. Pairs of columns across the sheet are fine.
2. Each symbol is read as a small drawing, with its words (for example FD, SD or FS).
3. On the plans the symbol is found by its lines. It is found even if it is turned to the duct or mirrored.
4. **Legend symbols** shows in the left panel under **Found on the plans** when any were found.

## Read the list
Click **Legend symbols**. Columns:
| Column | What it holds |
| --- | --- |
| Symbol | The name from the legend |
| Letters | The letters in it, such as FD |
| Turned | The angle it was found at, and "mirrored" if it was |
| Sheet | The sheet and view |

Pick a row to see the symbol outlined on the sheet.

## When a symbol is "to check"
A symbol is found only when every line of the legend's drawing is found. If some are missing, the row is marked ! and the card says, for example, "5 of its 6 lines found here". Look at the spot on the sheet.
1. Pick the row.
2. If the symbol is there, press {{key:A}} to accept it.
3. If it is not, open Edit ({{key:F2}}) and tick **Leave it out of the takeoff (not really there, or not new work)**.

A symbol row has no values to change.

## Tips
- A duct crossing a symbol or a leader through it does not stop it being found. Other lines may be through and round it.
- Turn on [Layers](help:tk-guide-layers) to see lines of a legend symbol named by the legend.
- Damper and access marks are in their own list. See [Schedules, rooms, devices and VAV boxes](help:tk-guide-lists).
