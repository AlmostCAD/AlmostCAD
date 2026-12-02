---
program: jdvector
area: File menu
kind: command
commands: [file.close]
keywords: [close drawing, close tab, ctrl w, unsaved changes, close file]
related: [vec-guide-several-drawings, vec-file-closeall, vec-file-save]
order: 150
---
# Close

Closes the drawing that is up and its tab.

## How to use it
1. Press {{key:Ctrl+W}}, or pick Close from the File menu.
2. If the drawing has unsaved changes, a box asks "Save changes to (name)?". **Save** writes the file and closes the tab. **Don't Save** closes it and throws the changes away. **Cancel** keeps the tab as it was.
3. The tab beside it comes up.

## Tips
- You can also click the x on a tab, or click a tab with the middle mouse button. A tab that is not up comes up first, so you can see what you are being asked about.
- If the drawing has no file, **Save** opens the Save box. Cancel there keeps the tab open.
- Closing the last tab leaves one new empty Untitled drawing, so the window is never blank.

## Where it is
{{ui:File › Close}} · key {{key:Ctrl+W}}

{{show:file.close}}
