---
program: jductcam
area: Fittings
kind: command
commands: []
keywords: [straight duct, straight rect, rectangular duct, joint, section, two l, wrap, rect straight, standard duct, cut duct, pinwheel, four panels, face seam, standing seam, coil line, cut on]
related: [cam-fitting-library, cam-seam-construction, cam-connectors, cam-flat-patterns, cam-seams, cam-job-items]
order: 81
summary: What the Straight duct fitting makes and the choices that shape it.
---
# Straight duct

**Straight duct** is a plain rectangular duct joint. It is the fitting a fresh AlmostCAM opens with. To add a whole run at once, use **+ RUN…**. See [The JOB ITEMS list](help:cam-job-items).

## What it needs

- **Width**, **Depth** and **Length**, all inside dimensions in inches.
- **Quantity**.
- A gauge and material, a connector on each end, a lock and a construction.

## What it makes

It depends on the Construction box:

| Construction | Pieces | How it closes |
| --- | --- | --- |
| Two L pieces | 2 identical L-shaped pieces, one bend each | Each piece carries the pocket on one end and the tab on the other. The two seams sit on opposite corners, so every pocket meets a tab. |
| One-piece wrap | 1 blank with three bends | The seam closes the fourth corner. |
| 4 panels (tab + pocket) | 4 flat panels | Each panel has a tab on one edge and a pocket on the other. |
| Pinwheel (4 broke panels) | 4 broke panels | They lock around in a pinwheel, with no long seam. |

With both ends TDF or TDC, a new item cuts as a Pinwheel. Pick One-piece wrap or 4 panels yourself to override that.

Both pieces of a Two L pair are the same part, so the nest cuts the same program twice.

## Steps

1. Click the **Straight duct** tile.
2. Type Width, Depth, Length and Quantity.
3. Pick the connectors, lock and construction.
4. Check the flat patterns. The solid outline is the cut. The V-notches mark each bend.

## Questions the program asks

The engine does not change a construction on its own. It asks.

- A Two L piece too long for the table: **CUT AS 4 PANELS**, **KEEP AS IS** or **WHY…**. Until you pick, the item is not cut.
- On 4 panels, a face wider than the coil: the **W face seam** and **D face seam** rows join the face from two or more sheets with a standing seam. Pick **Centered** for equal sheets, **Full sheet + filler** for full-width sheets with the rest on the last, or **At…** and type each seam's distance from the left corner, with commas between. **Seam stands** says which side of the duct the seam stands on. It changes the label and the 3D only, not the cut.

## Cut on

**Table (nest + cut)** nests the piece for the plasma table. **Coil line (shear to length)** puts it on the coil line list instead.

## What the pattern does with the sizes

- The sizes are inside dimensions. The blank is the sum of the sides plus the seam allowances. With the shop's setup, the girth is laid out at the nominal duct dimensions, with no bend deduction.
- The length of the blank is the duct length plus the connector allowance on each end.
- Each connector and the lock add their own allowance, notches and tapers. See [Connector reference](help:cam-end-connectors), [Seams and locks](help:cam-seams) and [Notches, tapers and nicks](help:cam-notching).

## Errors

- "side too small for the bend radius": the smaller side is too small for the metal thickness. Make the duct larger, or check the gauge.
- **OVER COIL — SPLIT** or **OVER STOCK — SEE NOTES** in the COMPUTED box: the piece is wider than the coil or stock.

## Tips

- The seam is chosen once for the item, even if the two ends differ.
- A wide duct as a One-piece wrap may not fit the coil. See [A job that will not nest](help:cam-troubleshoot-nest).
