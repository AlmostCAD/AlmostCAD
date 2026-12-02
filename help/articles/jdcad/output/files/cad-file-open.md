---
program: jdcad
area: DESIGN
kind: command
commands: [file.open]
keywords: [open file, load, open design, recent files, open recent, open old jdcad, ac3d]
related: [cad-guide-several-designs, cad-guide-files, cad-file-save, cad-file-recover, cad-ref-file-formats]
order: 20
---
# Open…

Open… opens a design file.

## How to use it
1. Choose **File > Open…**, or press {{key:Ctrl+O}}.
2. The design opens in a tab of its own; the designs already open stay open. A design that is open already is not opened twice: its tab comes up and a message says "(name) is open".
3. Pick the file. It can be an .ac3d file, or an older .jdcad file.
4. A message shows "Opened" and the design's name.

If the file can not be read you get "Could not open:" and the reason. The designs you have open are not changed by a failed open.

## Recent designs
- **File > Open Recent** lists the designs you opened or saved lately. Click one to open it in a tab of its own (or bring its tab up).
- The button at the left of the File button in the app bar ("Recent designs") shows the same list.
- With nothing yet it reads "No recent designs".

## Tips
- You can also drag an .ac3d or .jdcad file onto the AlmostCAD window.
- Older .jdcad files open the same as .ac3d. When you save one, it saves back to the same .jdcad file. Use **Save As…** to make an .ac3d copy.
- The hub can open design files too. See [the hub](help:suite-hub).
- A design with drawings opens with its drawings in the browser's Drawings folder and in the File menu's Open Drawing list.

## Where it is
{{ui:File menu › Open…}} · key {{key:Ctrl+O}}

{{show:file.open}}
