---
program: jdpdf
kind: command
commands: [save-flat]
keywords: [flatten, burn in, bake, lock markups, make permanent, merge markups]
related: [pdf-guide-printing-saving, pdf-save-as]
order: 5
---
# Save Flattened Copy

Saves a copy of the file where every markup and typed form field is burned into the drawing, so nobody can move, edit or delete them.

## How to use it
1. Pick **Save Flattened Copy…** from the File menu.
2. The window suggests the name "<file name> - flattened.pdf". Pick the folder, change the name if you want, and save.
3. A message says "Saved <name>".

## What it does
- Form fields you typed into, markups made in AlmostPDF, and markups other programs put in the file are all painted into the page.
- Your open file is **not** changed. You keep working in the editable version.

## Tips
- Flatten for the copy you send out, for example to a customer or the field, when they should see the markups but not change them.
- It cannot be undone in the copy. Keep the editable file too.
- A flattened copy has no Markups list, no replies and no statuses, because the markups are now part of the drawing.
- To print, you do not need to flatten first. [Print](cmd:print) burns the markups in for you.

## Where it is
{{ui:File menu}}

{{show:save-flat}}
