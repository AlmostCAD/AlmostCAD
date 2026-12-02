---
program: jdcad
area: SHOP
kind: command
commands: [shop.cutPiece]
keywords: [nest piece, cut my part, nest flat pattern, cut the part, blank nesting, cut step]
related: [cad-shop-toolpath, cad-guide-shop-job-flow, cad-guide-shop-toolpath]
order: 150
---
# Cut the Piece

Cut the Piece nests the piece in the bottom bar on a sheet and plays its cutting program on the table.

## How to use it
1. Pick the piece in the bottom bar.
2. Click **Cut the Piece**.
3. The cutting table opens with the piece's blanks laid out on a sheet, written as a program, ready to run.

For sheet metal the blank is the flat pattern. For a duct fitting it is the blanks from AlmostCAM.

## Messages
- "No pieces in this design yet — model sheet metal or duct fittings in DESIGN": there is nothing to cut.
- "... is not cut on the table": that piece does not have a cut step, for example a steel frame member.

## Tips
- If AlmostCAM is not running, a straight duct gets approximate blanks from its sizes, and the panel says so. Start AlmostCAM for the shop's real numbers.
- Parts that do not fit the sheet are listed in a note. Change the sheet size with **Sheet…** in the panel.
- The program here is for checking. Your cutting programs still come from AlmostCAM.

## Where it is
{{ui:SHOP › CUT › TOOLPATH}}

{{show:shop.cutPiece}}
