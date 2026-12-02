---
program: jductcam
area: Patterns
kind: reference
commands: []
keywords: [connectors, ends, slip and drive, s and drive, tdc, tdf, flange, flange out, flange in, pocket, hem, edge, raw, ductmate, bar slip, pocket lock, hammer lock, clinch lock, allowance, cutback, chamfer, neutral]
related: [cam-connectors, cam-shop-rules, cam-notching, cam-drive-slip, cam-specs]
order: 91
summary: Each connector on the list, what it adds to the end of the blank, and how well it is proven.
---
# Connector reference

A connector is what is done to the end of a duct. It adds metal along the end of the blank (an **allowance**) and cuts notches at every bend line so the end can be folded.

The widths and angles are shop rules on the Shop Standards tab. They are not repeated here, so this page never disagrees with your numbers. See [What the shop rules control](help:cam-shop-rules).

## The fourteen connectors

| Connector | What it is |
| --- | --- |
| Slip & Drive | The same fold on all four sides. Which pair is the drive and which the slip is a label and a folding note. |
| TDC | A roll-formed flange, the larger one. Notched with 45° entry chamfers and cut back at plain blank ends. |
| TDF | A roll-formed flange, smaller than TDC. Same notching and cutback. |
| 2" Pocket | A deep standing edge, notched with near-parallel V-notches. |
| Pocket Lock | A 1" pocket-lock edge. |
| Bar Slip | A folded bar-slip edge. |
| Hammer Lock | A 2" hammer-lock edge. |
| Clinch Lock | A 2-1/4" clinch-lock edge. |
| Ductmate | A slide-on frame. No metal is added; the end is a raw edge. |
| 1/2" Hem | A folded hem. |
| 3/4" Edge | A folded edge. |
| Flange out, Flange in | A raw formed flange. The depth is set on each item (Side A and Side B flange depth). The flat pattern is the same either way. Only the fold direction note differs. |
| Raw | A bare cut edge with a tiny witness nick at each bend line. No allowance. |

Your shop can add connectors of its own or hide some of these in the connector library on Shop Standards. The list on your screen is the one that counts.

## Neutral numbers and your numbers

A new install carries neutral starting numbers. Every connector row is flagged VERIFY, and the job bar says NEUTRAL DEFAULTS. They are typical figures, not measured on your table. Cut a first article of each connector you use, measure it, and put the real number in Shop Standards. The flag changes to MEASURED when you do. A shop profile can ship measured numbers. The job bar then reads PROFILE and the name.

## TDC and TDF are different

TDC and TDF are two connectors with their own allowances and their own rows in Shop Standards. Pick the one your table's rollformer makes. They share the seam setback and the entry chamfer.

## On the page

Each connector has a row under **END CONNECTORS** on Shop Standards. Slip & Drive, TDC and TDF also have notching rows: the notch splay, the flange entry chamfer, the relief taper and the witness nick depth.

## Tips

- A flange connector (TDC or TDF) next to a Pittsburgh seam gets a setback so the seam starts back from the edge.
- The preview draws a flange or Ductmate as a frame around the end.
- Ductmate adds hardware, not metal, so it has no allowance.
- Accessories such as cleats and corners are counted per connector end. They are set in the connector library. See [Specs and Auto](help:cam-specs).
