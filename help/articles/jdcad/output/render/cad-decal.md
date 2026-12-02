---
program: jdcad
area: RENDER
kind: command
commands: [decal]
keywords: [sticker, logo, nameplate, label, picture on face, image on face, decal, png, jpg, wrap, transparent picture]
related: [cad-guide-render-lights-decals, cad-render-final, cad-render-incanvas]
order: 31
---
# Decal

Decal puts a picture on a face of a body, or wraps it across faces: a logo on a unit, a nameplate, a label round a duct. See-through parts of a PNG stay see-through. The decal shows in the view and in renders, and the picture is kept inside the design.

## How to use it
1. Click **Decal** (RENDER › SETUP, or DESIGN › SOLID › INSERT's menu). The DECAL box opens.
2. Click **Choose Picture…** and pick a PNG or JPG.
3. Click the face where the decal goes. It is put where you click, at its Width, the picture's own proportions.
4. Drag the handle to move it across the face (the arrows and the square) or to turn it (the ring). Drag the orange arrow at its side to size it.
5. Click **OK**. Decal1 goes on the timeline as one undo step.

## Options
| Option | What it does |
| --- | --- |
| Picture | **Choose Picture…** reads a PNG or JPG (at most 32 MB). The box shows its name. |
| Faces | The face it goes on. Pick more faces of the same body for it to run onto. |
| Chain Faces | On (the default): faces that run smoothly into the picked ones (round corners, a bend) take it too. |
| Width | How wide the decal is. |
| Keep Proportions | On (the default): Height follows Width by the picture's proportions. |
| Height | How tall the decal is (with Keep Proportions off). |
| Offset X, Offset Y | How far it is moved across and up the face from where you clicked. |
| Rotation | Its turn on the face. |
| Opacity | 1 shows the picture as it is, 0 not at all. |
| Mirror | The picture flipped left to right. |

Width, Height, Offset X, Offset Y, Rotation and Opacity are parameters of the design: type expressions ("W / 2"), and they show in Parameters.

## On a round face
On a cylinder (round duct, a pipe, a tank) the picture wraps round it: its width runs along the curve and its height along the axis, the way a sticker would go on. On a flat face, up is the world's up (Y on a face that looks straight up or down).

## The Decals folder
Decals are listed in the browser under **Decals**. A decal's eye shows or hides it (one undo step). Double-click it, or right-click › **Edit Decal…**, to change it. The right-click menu also has **Suppress** and **Delete**. In DESIGN, the timeline's Decal step edits and suppresses it too.

## Tips
- A decal goes on a flat face or a round one (a cylinder). Other faces are refused with that message.
- If a later step changes the body, the decal stays on its face.
- The picture is saved inside the design, so the design file grows by about the size of the picture.

## Where it is
{{ui:RENDER › SETUP › Decal}}

{{show:decal}}
