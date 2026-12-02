---
program: jdcad
area: DRAWING
kind: command
commands: [dw.offset]
keywords: [offset duct, parallel duct, of, copy at a distance]
related: [cad-guide-modify-duct-on-sheet, cad-dw-align, cad-dw-array]
order: 46
---
# Offset

Makes a copy of a duct line a set distance off it, on a shop drawing's duct plan. Its keys are OF.

## How to use it
1. Click **Offset**, or type **OF**. The **OFFSET** window opens.
2. Type the **Distance** (2' to start; then the last distance an offset was made with). Leave **Copy** on for a copy.
3. Point at a duct. The offset goes on the side the pointer is on, drawn in orange.
4. Click to make it.

## Good to know
- With **Copy** on, the whole duct line is copied. With it off, the straight you point at moves over instead, and the ducts on each side stretch.
- Offset stays on for the next one. **Esc** or the window's X stops it.
- Each offset is one step in Undo.

## Where it is
{{ui:DRAWING › DUCT › MODIFY}} · the keys OF

{{show:dw.offset}}
