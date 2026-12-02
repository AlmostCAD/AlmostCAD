---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.copy]
keywords: [ctrl c, duplicate duct, copy line, clipboard]
related: [cad-takeoff-paste, cad-takeoff-copymove, cad-guide-takeoff-disconnect-delete]
order: 150
---
# Copy

Copies the picked duct lines, so you can paste them.

## How to use it
1. Pick a duct line, or any fitting on it. A fitting copies its whole line. Pick several lines to copy them together.
2. Click **Copy** or press {{key:Ctrl+C}}.
3. A message says "Copied ... Ctrl+V pastes it where you point".
4. Press {{key:Ctrl+V}} or click [Paste](cmd:takeoff.paste).

## Tips
- Copy only takes duct lines. If you pick a diffuser or a box alone, the message says "Copy takes duct lines: pick a duct (air devices and boxes come from the takeoff)".
- Nothing picked gives "Pick the duct lines to copy first".
- The copy stays on the clipboard while AlmostCAD runs. You can paste it into another design's takeoff.
- To copy and move in one go, use [Copy and Move](cmd:takeoff.copyMove).

## Where it is
{{ui:TAKEOFF › MODIFY › EDIT}} · key {{key:Ctrl+C}} · right-click list

{{show:takeoff.copy}}
