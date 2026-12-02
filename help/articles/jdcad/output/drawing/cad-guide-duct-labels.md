---
program: jdcad
area: DRAWING
kind: guide
commands: [dw.renumber, dw.labelStyle, dw.showLabels, drawing.editItem]
keywords: [duct labels, piece numbers, circled numbers, ringed numbers, throat radius, 4"r, item numbers, lengths, duct sizes, top of duct, bottom of duct, t= b=, tu td, ft cl, flat on top, centered, head, end cap, vd, fd, volume damper, fire damper, cfm, neck size, renumber, label style, move label, retype label, hide label, shop drawing labels]
related: [cad-guide-fix-duct-on-sheet, cad-guide-shop-drawings-takeoff, cad-dw-legend, cad-dw-piecelist, cad-dw-renumber, cad-dw-labelstyle, cad-dw-showlabels, cad-drawing-edititem, cad-guide-takeoff-send]
order: 3
---
# Duct labels on a shop drawing

Every duct plan labels itself from the takeoff. You do not type sizes, lengths or heights. When the takeoff changes, the labels change with it.

## What the labels say
| Label | Where | What it means |
| --- | --- | --- |
| A number in a ring | Inside a straight, next to its length, when both fit; else beside the piece | The piece's number. The shop and AlmostCAM know the piece by it. |
| 59" | Inside the duct | The piece's length between its joints. A piece too narrow to write in has its length after its number. |
| 24x14, 10ø | Beside each stretch of duct | The size. Round and flat oval sizes end in ø. |
| T=10'-4" and B=9'-2" | Under the size | Top and bottom of the duct above the floor. |
| TU6, TD6 | Beside an offset | The duct goes up (TU) or down (TD) that many inches. |
| FT, FB, CL | Beside a transition | Flat on top, flat on the bottom, or centered. |
| 4"R | Inside a rectangular radius elbow's turn | Its throat radius, the one AlmostCAM makes. |
| HEAD | After an end cap's number | The end is capped. |
| VD, FD, SD, FSD, BDD | After a damper's number | Volume, fire, smoke, fire/smoke or backdraft damper. |
| B, 10"ø, 350CFM | Beside an air device | Its type, its neck and its airflow. |
| VAV-1, RTU-1 | Beside a box or a unit | Its tag. |

A size is written once for each stretch of one size and height, and again every 50 ft of duct. A riser or a drop has one label with its numbers, its size and UP or DN.

Labels sit clear of the duct, the background's words and each other. When there is no room beside a piece, its label goes farther out with a leader to the piece.

## Piece numbers
- Numbers start at 1 on each sheet.
- They go in the order the air goes: each main from where its air comes, all of it, then its branches in the order they leave it.
- A number stays with its piece. When you change the takeoff, a new piece takes the next number on its sheet. The other numbers do not move.
- A piece you delete takes its number with it. No other piece gets that number, in case the shop has cut it already.
- A piece that runs onto two sheets has its number on the sheet that holds its middle.
- Bought dampers, flex, boxes and air devices have no number. Neither does a straight too short to cut on its own.

To number a sheet in order again, use [Renumber Pieces](cmd:dw.renumber). To give one piece another number, double-click its number.

## Change a label
- **Move it:** drag it. The labels round it make room when you let go. It stays where you put it, next to its piece, when the piece moves.
- **Retype it:** double-click it. Type the words and click **OK**. A new size, T= or B=, or a straight's length changes the duct itself, in the takeoff: see [Fix duct on the sheet](help:cad-guide-fix-duct-on-sheet). Other words stay as you typed them. **Reset to the Takeoff's** puts the takeoff's words back. If the takeoff later changes what the label should say, your words stay and the label turns orange on the screen. It prints black.
- **Turn it:** right-click it and choose **Rotate 90°**.
- **Put it back:** right-click it and choose **Reset Label**.
- **Hide it:** click it and press Delete. [Show Hidden Labels](cmd:dw.showLabels) brings back every hidden label of the sheet.

A label outlined in orange on the screen found no clear spot. Drag it somewhere clear.

## What shows and how big
[Label Style](cmd:dw.labelStyle) sets the letter height (3/32" to start), which labels show, and whether a straight's number goes inside the duct next to its length. It is for the whole drawing. [Save as Drawing Template](cmd:drawing.saveTemplate) keeps it for your next shop drawing.

To turn off every label of one duct plan, double-click the plan where there is no duct and clear **Labels**.

[Label Legend](cmd:dw.legend) puts a legend of these words on the sheet, and [Piece List](cmd:dw.pieceList) a list of the sheet's numbered pieces.

## The same numbers in AlmostCAM
[Send to AlmostCAM](cmd:takeoff.jductcam) sends the shop drawing's numbers with the takeoff. Each numbered piece goes as its own item. Its piece is its number, its drawing is its sheet's drawing number, and its name is both, for example SD-101-12 ST. The tickets AlmostCAM prints say what the sheet says. A piece sent as two items, such as a round offset's two elbows, is lettered 12A and 12B.

## In the PDF and the DXF
[Export PDF…](cmd:dw.exportPdf) prints the labels black. [Export Sheet DXF…](cmd:dw.exportDxf) puts them on their own layer, DUCT-LABELS.

> Note: Everything here works without the internet. Nothing is sent anywhere, so you can use it on controlled drawings.
