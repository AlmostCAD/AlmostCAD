---
program: jductcam
area: Takeoff
kind: command
commands: []
keywords: [side a conn, side b conn, connector, slip and drive, s&d, tdc, tdf, pocket, hem, ductmate, drive on, drive side, width sides, depth sides]
related: [cam-end-connectors, cam-drive-slip, cam-property-grid, cam-preview-3d]
order: 28
summary: Pick the connector on each end of an item, and which sides take the drives.
---
# Connectors

The **CONNECTORS** section sets what is done to each end of the duct.

## The boxes

| Box | What it does |
| --- | --- |
| Side A conn. | The connector on the orange end. |
| Side B conn. | The connector on the blue end. Some fittings, such as a square-to-round, have a fixed round end and no Side B list. |
| Drive on | Which pair of sides takes the drives on a Slip & Drive end. The choices are **Auto — shorter side** (a square opening reads **Auto — square: throat & heel**), **Width — 2 sides** and **Depth — 2 sides**. Elbows say Cheeks and Throat & heel. |
| Side A / B flange depth | Shown only when that end is Flange out or Flange in. Pick 1/2, 3/4, 1, 1 1/2 or 2, or type your own. |

## The connector list

Both connector boxes start with **Auto (spec)**, which lets the specification choose. Then they offer these fourteen choices:

- Slip & Drive
- TDC
- TDF
- 2" Pocket
- Pocket Lock
- Bar Slip
- Hammer Lock
- Clinch Lock
- Ductmate
- 1/2" Hem
- 3/4" Edge
- Flange out
- Flange in
- Raw

Your shop can add its own connectors or hide some in the Shop Standards connector library. The list on your screen is the one that counts. Flange out and Flange in are not offered on fittings that cannot take a flange.

What each one adds to the blank is in [Connector reference](help:cam-end-connectors).

## Steps

1. Select the item.
2. Pick **Side A conn.** and **Side B conn.** You can also use the lists on the preview.
3. If an end is Slip & Drive, set **Drive on** or leave it on Auto.
4. Look at the flat patterns: the end strips and notches change with the connector.

## Tips

- Drive on only decides what the labels say and how the end folds. It does not change the cut. See [Drive and slip](help:cam-drive-slip).
- A connector with a VERIFY flag in Shop Standards has not been proven on metal. Cut a first article.
- With both ends TDF or TDC and the construction left at Two L pieces, the piece cuts as a Pinwheel. Pick another construction to override it. See [Seam and construction](help:cam-seam-construction).
- TDC and TDF are two separate connectors with their own allowances.
- A Pittsburgh seam next to a TDC or TDF end starts back from the edge. The preview note tells you.
