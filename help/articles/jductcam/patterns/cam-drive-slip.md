---
program: jductcam
area: Patterns
kind: guide
commands: []
keywords: [drive on, slip, drive, drive ears, s cleat, longer side, shorter side, hem, labeling only, auto, width sides, depth sides]
related: [cam-connectors, cam-end-connectors, cam-piece-label, cam-preview-3d]
order: 92
summary: Which sides take the drive and which slip on a Slip & Drive end, and why it never changes the cut.
---
# Drive and slip

On a Slip & Drive end, the same fold is cut on all four sides. In the shop, two opposite sides become **drive** sides and the other two become **slip** sides. AlmostCAM does not cut them differently. The choice changes the labels, the folding notes and the cleat counts. It does not change the cut.

## What the Drive on box does

| Choice | Result |
| --- | --- |
| Auto — shorter side | The pair of sides with the smaller dimension takes the drives. On a square opening it reads **Auto — square: throat & heel**. |
| Width — 2 sides | The sides that are the width take the drives. |
| Depth — 2 sides | The sides that are the depth take the drives. |

Elbows say Cheeks and Throat & heel instead of width and depth.


## Where you see the result

- The orange bands on the 3D preview mark the drive sides. The other two sides are grey.
- A note under the preview says, for example, "Drives on 12" sides (auto) · slips on the other pair — labeling + folding only".
- The printed piece labels say which sides take the drives.

## Steps

1. Pick Slip & Drive for the end.
2. Leave **Drive on** at Auto, or choose **Width sides** or **Depth sides**.
3. Check the note under the preview.

## Tips

- The shop's rule of thumb is the shorter side takes the drives. That is what Auto does.
- The flat pattern, the nest and the cut program are the same for every choice.
- The slip and drive cleat feet on the SHOP TICKET follow the choice.
- The setting is kept in a preset. See [Specification presets](help:cam-presets).
