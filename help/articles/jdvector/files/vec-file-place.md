---
program: jdvector
area: File menu
kind: command
commands: [file.place]
keywords: [import, bring in drawing, add dxf, add svg, insert]
related: [vec-guide-place, vec-file-open]
order: 160
---
# Place

Puts an SVG or DXF file into the drawing you have open, as new objects.

## How to use it
1. Press {{key:Ctrl+Shift+P}}, or pick Place… from the File menu.
2. Pick an .svg or .dxf file. The first filter shows both.
3. If a DXF does not say its units, a window asks you to choose them.

## Tips
- The new objects are selected, and it is one undo step named Place.
- A DXF's 0, 0 goes to the bottom-left corner of the artboard. A DXF with several layers comes in as one group per layer. An SVG lands with its middle at the middle of the window.
- If a DXF lands outside what the window shows, the window moves to show it.
- Anything left out is listed in a window headed **Placed with warnings**.
- Any other kind of file says "AlmostVector places .svg and .dxf files. Use File > Open for other drawings".

## Where it is
{{ui:File › Place…}} · key {{key:Ctrl+Shift+P}}

{{show:file.place}}
