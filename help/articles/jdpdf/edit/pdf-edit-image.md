---
program: jdpdf
area: MARKUP
kind: command
commands: [edit-image]
keywords: [edit image, move picture, resize picture, rotate picture, crop picture, flip picture, replace picture, save picture out, extract image]
related: [pdf-guide-edit-pdf, pdf-edit-objects, pdf-add-image, pdf-image]
order: 64
---
# Edit Image

Edit Image is [Edit Objects](cmd:edit-objects) for the pictures in the PDF only. It works on pictures that are part of the page, not on markups.

## How to use it
1. Click **Edit Image** in the EDIT PDF group on the MARKUP tab, or press {{key:Shift+J}}.
2. Click a picture. A frame with handles shows on it.
3. Move it, resize it, turn it or crop it.

## Handles
- Drag the picture to move it. {{key:Shift}} keeps it straight.
- Drag a corner to resize it. {{key:Shift}} keeps its shape.
- Drag the round handle to turn it. {{key:Shift}} turns in 15 degree steps.
- The arrow keys nudge it. {{key:Delete}} removes it.

## The IMAGE section of the Properties panel
- It tells you the picture's size in pixels and how it is stored (JPEG, for example), and whether it has transparent parts.
- **Replace…** swaps it for a JPEG or PNG file you pick. The new picture fits inside the old frame.
- **Crop** shows crop handles. Drag them to the part to keep, then click **Apply Crop** or press {{key:Enter}}. **Cancel** or {{key:Esc}} leaves it.
- **Remove Crop** brings the whole picture back. A crop hides part of the picture; nothing is thrown away.
- **Flip Horizontal**, **Flip Vertical**, **Rotate Left**, **Rotate Right**.
- **Save Image…** writes the picture out as a file. A JPEG is saved exactly as it is in the PDF. Any other picture is saved as a PNG.
- **Delete** removes it.

## Tips
- A picture drawn inside the page's own commands (an "inline" picture) is made into a normal picture the first time you change it. One with special decode settings cannot be cropped.
- The **Arrange** section of the panel (To Front, To Back) works on a picture too.
- Every change is one step in Undo. Save the file to keep it.

## Where it is
{{ui:MARKUP › EDIT PDF}}

{{show:edit-image}}
