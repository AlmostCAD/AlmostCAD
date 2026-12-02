---
program: jdvector
area: File menu
kind: command
commands: [file.open]
keywords: [open file, jdv, open dxf, open svg, browse]
related: [vec-guide-files, vec-guide-place, vec-file-openrecent]
order: 110
---
# Open

Opens drawing files, each in a tab of its own. It reads .jdv, .svg and .dxf files.

## How to use it
1. Press {{key:Ctrl+O}}, or pick Open… from the File menu.
2. Pick one or more files in the box (hold Ctrl or Shift to pick several). The first filter, **All drawings**, shows every kind it can read.
3. If the file does not say its units (some DXF files), a window asks you to choose them.

## Tips
- A .jdv opens as itself. An SVG or DXF opens as a new unsaved drawing named after the file, so [Save](cmd:file.save) asks where to put it.
- A file that is already open is not opened again: its tab comes up. An empty new Untitled that was never changed is replaced by the file. A file that cannot be read shows a toast: "Could not open (name): " and the reason.
- Notes about anything left out come in a window headed **Opened with warnings**.
- To add a file to the drawing you have open, use [Place](cmd:file.place) instead.

## Where it is
{{ui:File › Open…}} · key {{key:Ctrl+O}}

{{show:file.open}}
