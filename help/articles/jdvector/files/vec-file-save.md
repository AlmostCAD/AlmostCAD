---
program: jdvector
area: File menu
kind: command
commands: [file.save]
keywords: [save, write file, ctrl s, jdv]
related: [vec-guide-files, vec-file-saveas, vec-recovery]
order: 130
---
# Save

Writes the drawing to its .jdv file.

## How to use it
1. Press {{key:Ctrl+S}}, or pick Save from the File menu.
2. If the drawing has no file yet, the Save box opens: pick a folder and name, and save.

## Tips
- A drawing with a file saves in place with no questions. A toast says "Drawing saved: " and the path.
- A new drawing, or one that came from an SVG or DXF, has no .jdv file, so Save works like [Save As](cmd:file.saveAs).
- If the file cannot be written, a window headed **Saving failed** says why.

## Where it is
{{ui:File › Save}} · key {{key:Ctrl+S}}

{{show:file.save}}
