---
program: jdpdf
area: MARKUP
kind: command
commands: [add-image]
keywords: [add image, insert picture, put a logo on the drawing, jpeg, png, place picture in pdf]
related: [pdf-guide-edit-pdf, pdf-edit-image, pdf-image, pdf-stamp]
order: 65
---
# Add Image

Add Image puts a JPEG or PNG picture into the PDF itself, as part of the page. It is not a markup.

For a picture that is a markup (a signature, say), use [Signature](cmd:image).

## How to use it
1. Click **Add Image** in the EDIT PDF group on the MARKUP tab, or press {{key:Shift+U}}.
2. On the page, click where the picture goes. Or drag a box for it.
3. A file box opens. Pick a JPEG or PNG file.

A click puts the picture there at its own size, centered on the click, and no wider than a third of the page. A dragged box sets its size. The picture keeps its shape inside the box, from the corner you started at.

The new picture is selected, so you can move, resize, turn or crop it with [Edit Image](cmd:edit-image).

If the file is not a JPEG or PNG, "That file is not a JPEG or PNG picture" says so and nothing is added.

## Tips
- Undo takes the picture out. It is one step.
- Save the file to keep the picture.

## Where it is
{{ui:MARKUP › EDIT PDF}}

{{show:add-image}}
