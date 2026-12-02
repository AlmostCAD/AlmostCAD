---
program: jductcam
area: Takeoff
kind: reference
commands: []
keywords: [3d preview, iso, front, back, view buttons, side a, side b, orange, blue, dimension boxes, seam line, rotate, zoom, drive ears, notes]
related: [cam-takeoff-screen, cam-connectors, cam-drive-slip, cam-seam-construction]
order: 23
summary: The 3D picture of the selected item, its view buttons and the boxes you can type in on it.
---
# The 3D preview

The middle of the Takeoff tab is titled **PREVIEW — ITEM** followed by the item and its size. It shows the selected item as a shaded duct.

## What you see

- **Side A** is marked with an orange A on its end face. **Side B** has a blue B. These two colors mean the same thing everywhere in AlmostCAM.
- A dashed red line shows each longitudinal seam.
- Connector bands show on the ends. On a Slip & Drive end, the sides that take the drives are orange and the other two are grey. Flange connectors (TDC, TDF) and Ductmate show as a frame around the end.
- A Transition or an Offset is drawn tapered or shifted, so you can see it.

## View buttons

| Button | What it does |
| --- | --- |
| ISO | Isometric view |
| FRT | Front, with Side A toward you |
| BCK | Back, with Side B toward you |
| LFT / RGT | Left side / right side |
| TOP / BTM | Top / bottom |
| ↺ / ↻ | Turn the view 15° left / right |
| + / − | Zoom in / out |
| DIMS | Show or hide the dimension boxes on the picture |

## Boxes on the picture

Some settings sit right on the preview, so you can change them where you look:

- The three **dimension boxes** (width, depth, length). The hover text says "Inches — fractions OK".
- **SIDE A** and **SIDE B** connector lists.
- The **SEAM** list.
- A construction chip. A straight duct shows **TWO L PIECES**, **ONE-PIECE WRAP**, **4 PANELS** or **PINWHEEL**. A Transition shows **4 PANELS · TAB PAIR + POCKET PAIR**, **WRAP W/ BREAKS**, **PANELS + CHEEKS** or **4 PANELS · BOOK**. Other fittings show a fixed label.

They are the same settings as the right-hand property boxes.

## Chips that warn you

- **EST — DISPLAY ONLY**: the fitting is priced but cannot be cut.
- **PREVIEW ONLY — NOT CUT YET**: the engine has no cut for this fitting yet.
- **SHAPE NOT DRAWN YET**: the 3D view is a plain box. The cut is still right.

If an item cannot be cut, a banner above the picture says "<id> cannot be cut" and gives the reason. The item is left out of the nest and the cut programs until you fix it. A Two L piece that is too long for the table asks a question instead: **CUT AS 4 PANELS**, **KEEP AS IS** or **WHY…**.

## The note strip

A strip of notes under the picture tells you what the choices mean. For example:

- On a Slip & Drive end: which sides take the drives and which slip, "labeling only, no cut change".
- Where a Pittsburgh seam meets a flange end: how far the seam starts from the edge.
- On a two-piece duct: that both L pieces are identical, with the pocket on one end and the tab on the other.
- On a Transition or Offset: the seams on each pair of panels, and that the corner details must be proven on the first article (VERIFY).

> Tip: Use FRT and BCK to check which end is which before you pick connectors. Side A is the end toward you in FRT.
