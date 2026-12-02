---
program: jdcad
area: DRAWING
kind: command
commands: [dw.labelStyle]
keywords: [label style, letter height, text height, label size, hide piece numbers, hide heights, which labels show, duct label settings, numbers inside the duct, numbers beside the duct, throat radius]
related: [cad-guide-duct-labels, cad-dw-renumber, cad-drawing-templates]
order: 29
---
# Label Style

Sets how tall a drawing's duct labels are lettered and which of them show.

## How to use it
1. Open the shop drawing in DRAWING.
2. Click **Label Style**.
3. Pick the **Letter height**: 1/16", 3/32", 1/8", 5/32" or 3/16". It starts at 3/32".
4. Under **Show**, tick the labels you want: Piece numbers, Lengths (inside the duct), Sizes, T= / B= heights, Fittings (TU / TD, FT / CL, 4"R, HEAD, VD / FD), Air devices (type, neck, CFM), VAV box and unit tags.
5. **Piece numbers**: leave **Inside the duct, beside the length, where they fit** ticked to put a straight's number in the duct next to its length when the duct has room for both. Clear it to put every number beside the duct.
6. Set **Size again every** in feet of duct. It starts at 50.
7. Click **OK**.

## Good to know
- It is for every duct plan of the drawing.
- [Save as Drawing Template](cmd:drawing.saveTemplate) keeps it in the template, so your next shop drawing starts with it.
- To turn off all the labels of one duct plan, double-click the plan where there is no duct and clear **Labels**.
- Changing the style is one step in Undo.

## Where it is
{{ui:DRAWING › DRAWING › LABELS}}

{{show:dw.labelStyle}}
