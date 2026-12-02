---
program: jdpdf
area: VIEW
kind: command
commands: [show-layers]
keywords: [layers, optional content, turn layers off, hide layer, show layer, cad layers, pdf layers, layer visibility]
related: [pdf-guide-layers-view, pdf-show-pages, pdf-search, pdf-save-flat, pdf-print]
order: 98
---
# Layers

Turns the PDF's own layers on and off. Many drawing programs export their layers into the PDF (ducts, grid, notes, title block). Here you can hide the ones you do not need to see.

## How to use it
1. Click **Layers** in the PANELS group on the VIEW tab. The left panel opens on its **Layers** tab.
2. Click the eye beside a layer (or the layer's row) to hide it. Click again to show it.
3. **Show All** turns every layer on. **Hide All** turns every layer off, except locked ones.

The layers are listed in the file's own order and nested the way the file nests them: a folder with its layers under it, a layer with its sub-layers under it. The eye on a folder turns everything in it. A hidden layer's name is grayed.

## What follows the layers you show
- The drawing, the page thumbnails and Snapshot.
- [Find Text](cmd:search) does not find words that are only on hidden layers.
- Snapping, so Length, Polylength, Area and the other tools never snap to a hidden line.
- [Print](cmd:print) and [Save Flattened Copy](cmd:save-flat) leave hidden layers out.

## Saving which layers show
Turning layers on and off is only a view: it is not an undo step and does not change the file. To make the layers showing now the file's default (how it opens here and in other PDF programs), tick **Save layer visibility** at the foot of the panel, then save. Ticking it is one undo step. Save never takes a hidden layer's content out of the file.

## Tips
- A file opens with the layers its default view shows. Layers that are off in the file start off here.
- A layer the file locks shows a lock. Its eye cannot be clicked: it stays as the file shows it.
- Layers with the same name turn on and off together, on every page.
- Pages put in from another file with layers of their own bring them under that file's name.
- On a file with no layers the button is gray. Its tooltip says "This PDF has no layers".

## Where it is
{{ui:VIEW › PANELS}}
The left panel has a **Layers** tab too.

{{show:show-layers}}
