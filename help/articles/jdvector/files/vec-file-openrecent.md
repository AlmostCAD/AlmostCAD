---
program: jdvector
area: File menu
kind: command
commands: [file.openRecent]
keywords: [recent files, last files, reopen, history list]
related: [vec-guide-files, vec-file-open]
order: 120
---
# Open Recent

Lists the .jdv drawings you opened or saved lately, so you can reopen one with a click.

## How to use it
1. Pick Open Recent from the File menu.
2. Click a file name. When two files share a name, the folder is shown after it.
3. To empty the list, pick **Clear Recent Files** at the bottom.

## Tips
- The list keeps your last 15 files.
- It is grayed out with "No drawing has been opened yet" until there is a file in the list.
- If a file has been moved or deleted, a toast says "Could not open (name)" and the file drops out of the list.
- Only .jdv drawings are listed. An SVG or DXF is not.

## Where it is
{{ui:File › Open Recent}}

{{show:file.openRecent}}
