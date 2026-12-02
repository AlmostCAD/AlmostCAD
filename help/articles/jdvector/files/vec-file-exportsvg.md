---
program: jdvector
area: File menu
kind: command
commands: [file.exportSvg]
keywords: [svg, export, vector file, send to another program]
related: [vec-guide-export, vec-file-exportdxf]
order: 170
---
# Export SVG

Writes the drawing as an SVG file.

## How to use it
1. Pick {{ui:File › Export › Export SVG…}}.
2. If the drawing has more than one artboard, pick the **Artboard** in the **EXPORT SVG** window and click **Export**.
3. Pick the folder and name in the Save box.

## Tips
- With one artboard it goes straight to the Save box.
- Hidden layers and hidden objects are not written. With several artboards, only the objects that touch the chosen artboard are.
- A toast says "SVG drawing saved: " and the path. An export is not a Save: the drawing stays as it was.
- Guides are never exported.

## Where it is
{{ui:File › Export › Export SVG…}}

{{show:file.exportSvg}}
