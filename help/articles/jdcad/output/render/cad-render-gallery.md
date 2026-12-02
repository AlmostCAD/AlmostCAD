---
program: jdcad
area: RENDER
kind: command
commands: [render.gallery]
keywords: [renders, pictures, gallery, saved renders, queue, cancel render, save render, delete render]
related: [cad-render-final, cad-guide-render-lights-decals]
order: 33
---
# Render Gallery

The Render Gallery shows the renders running and waiting, and the finished pictures of this design.

## How to use it
1. Click **Render Gallery** to show or hide it. It opens by itself when you start a [Render](cmd:render.final).
2. At the top, each render in the queue has its bar, how far it is, and **Cancel**. **Clear Finished** takes the ones that are done, cancelled or failed off the list.
3. Below, the finished pictures, newest first. Click one to pick it.
4. **Open…** shows the picture large, with **Save As…**, **Delete** and **Close**.
5. **Save As…** saves it as a PNG or JPG (as it was made). The message says "Image saved:" and the path.
6. **Delete** asks first, then takes it out of the gallery.

Right-click a picture for **Open…**, **Save As…**, **Rename…** and **Delete**. Double-click opens it.

## Tips
- The pictures are kept inside the design: they open with it, on any PC. Undo never takes a finished render away.
- A design keeps its 24 newest renders: the oldest goes when a new one comes in.
- A deleted render is not on your PC unless you saved it with Save As….

## Where it is
{{ui:RENDER › RENDER › Render Gallery}}

{{show:render.gallery}}
