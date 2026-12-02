---
program: jductcam
area: Takeoff
kind: reference
commands: []
keywords: [flat pattern, blank, l piece, wrap, panel, notches, bend lines, blank size, developed, cut shape]
related: [cam-takeoff-screen, cam-notching, cam-seam-construction, cam-fitting-transition-offset, cam-computed-box]
order: 24
summary: The cards under the preview that show the real cut shape of each piece.
---
# The flat patterns

Under the 3D preview are cards showing the flat piece or pieces the selected item makes. The solid outline is the cut. The dashed lines are the bend lines.

## The cards

| Card title | Item | What it shows |
| --- | --- | --- |
| L-PIECE 1 OF 2, L-PIECE 2 OF 2 | Straight duct, Two L pieces | Two identical pieces. The notes say "Pocket top edge · tab bottom · V-notch at bend" and "Identical part — same program, cut twice". |
| WRAP — ONE PIECE | Straight duct, One-piece wrap | One blank with three bends. "Pocket + tab close the seam". |
| PANEL — BTM, RGT, TOP, LFT | Transition or Offset, or a straight duct on 4 panels | Four panels, each a flat panel with no bends. The notes tell you which edge has the pocket and which the tab. |
| BLANK OUTLINES — THIS ITEM | Fittings with a fixed build | The outline of each flat blank the item makes. |

Under each title is the blank size, shown as girth × length.

## Where the shape comes from

The shape is the real notched outline from AlmostCAM's engine, the same outline the nest and the cut program use. It includes the V-notches, the relief tapers and the witness nicks. See [Notches, tapers and nicks](help:cam-notching).

While the engine is still working, the card shows a rough stand-in shape. A Transition says "developing…" until its four panels arrive.

## Reading a card

1. The long direction is the length of the duct, the short direction is the girth.
2. A V-notch on the ends marks each bend line.
3. The strips along the edges are the seam allowances (pocket on one edge, tab on the other) and the connector allowances.

> Tip: To see the exact piece the table will cut, use the Nest tab and click a part with SELECT. The size shown there is the nested blank.
