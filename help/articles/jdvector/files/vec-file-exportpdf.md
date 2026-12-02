---
program: jdvector
area: File menu
kind: command
commands: [file.exportPdf]
keywords: [pdf, print file, one page, export]
related: [vec-guide-export, vec-file-exportdxf]
order: 190
---
# Export PDF

Writes the drawing as a one-page PDF the size of the artboard.

## How to use it
1. Pick {{ui:File › Export › Export PDF…}}.
2. If the drawing has more than one artboard, pick the **Artboard** in the **EXPORT PDF** window and click **Export**.
3. Pick the folder and name in the Save box.

## Tips
- A PDF has no arcs, so each arc is cut into short curves. For the cutting machine, use [Export DXF](cmd:file.exportDxf).
- A page over 200 inches on a side is still written, and a window says some PDF readers cannot show pages that large.
- A toast says "PDF file saved: " and the path.

## Where it is
{{ui:File › Export › Export PDF…}}

{{show:file.exportPdf}}
