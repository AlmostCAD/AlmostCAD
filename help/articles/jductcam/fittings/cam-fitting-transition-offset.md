---
program: jductcam
area: Fittings
kind: command
commands: []
keywords: [transition, offset, reducer, taper, rect to rect, four panels, side b width, offset x, offset y, corner seams, trapezoid, wrap construction, panels and cheeks, book, wrap with breaks, lip]
related: [cam-fitting-library, cam-dimensions, cam-flat-patterns, cam-seams, cam-fitting-reference]
order: 82
summary: The Transition and Offset fittings: sizes, the four constructions, and what to check on a first article.
---
# Transition and Offset

**Transition** joins two different rectangular sizes. **Offset** keeps the same size but shifts the far end to the side or up or down.

## What they need

| Box | Transition | Offset |
| --- | --- | --- |
| Side A width, Side A depth | Yes | Yes |
| Side B width, Side B depth | Yes | Not shown. The far end is the same size. |
| Offset X, Offset Y | Yes | Yes |
| Length | Yes | Yes |

Offset X and Offset Y move the center of the far end away from the near end's center, sideways and up or down. Leave them at 0 for an on-center Transition.

## Wrap construction

The **Wrap construction** list picks how the fitting is built:

| Choice | What it is |
| --- | --- |
| 4 panels (tab + pocket) | Four flat panels, BTM, RGT, TOP and LFT, with no bends in them. The default for a Transition. |
| Wrap w/ breaks | A wrapped build with broken lips. It adds **Lip, start (depth)**, **Lip, start (dir)**, **Lip, end (depth)** and **Lip, end (dir)** boxes. |
| Panels + cheeks | Panels with separate cheek pieces. The default for an Offset of the same size that moves in one direction only and is long enough to fold. |
| 4 panels (book) | Four panels in the book arrangement. |

The preview shows the choice as a chip, such as **4 PANELS · TAB PAIR + POCKET PAIR**.

## The four panels

Each panel is flat with no bends inside, so nothing needs to be brake-formed in a panel. The panels meet at four corner seams. Seams are set **per pair of panels**. Opposite panels match each other, both pocket or both tab. So every corner joins a pocket to a tab. When the two pairs differ in size, the larger pair takes the pocket. The note under the preview names the seam on each panel.

The ends carry the connector strips. A flange connector (TDC or TDF) is cut back from the slant edges.

## Steps

1. Click the **Transition** or **Offset** tile.
2. Type the Side A sizes, the Length, and for a Transition the Side B sizes.
3. Type Offset X and Offset Y if the fitting is off center.
4. Pick the connectors and the lock.
5. Look at the flat pattern cards and the 3D preview.

## Check on a first article

The program warns: "transition corner/taper details are inferred from the straight-duct rules - VERIFY the first cut article." It also warns that seam handedness is per panel, and that the pocket and tab values are placeholders until you check them. The shape is exact, but the corner and taper details on the slant edges have not been proven on your table yet. Cut one and measure it.

## Errors

- "transition needs positive sizes and length"
- "seam … cannot form the transition corners": pick a lock that closes corners.
- "panel …: slant height … too short for the end allowances/setbacks": a panel is too short for its two end strips. Lengthen the fitting.

## Tips

- The pieces count depends on the construction. The COMPUTED box shows it.
- A panel that is too wide for the coil shows OVER COIL in the COMPUTED box.
