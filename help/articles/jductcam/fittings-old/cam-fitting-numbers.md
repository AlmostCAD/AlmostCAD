---
program: jductcam
area: Fittings
kind: reference
commands: []
keywords: [shop fitting number, shop fitting #, fitting number, 101, legacy numbers, s plus number, old duct program numbers, fitting codes]
related: [cam-old-numbers, cam-fitting-reference, cam-from-almostcad]
order: 120
summary: The shop's old fitting numbers, and where AlmostCAD and AlmostCAM use them.
---
# Shop fitting numbers

Your shop's old duct program numbered its fittings. A straight duct was one of the 100s, a transition was another, and so on. Those numbers are still in the shop's heads, so AlmostCAD and AlmostCAM use them.

## Where you see them

- In AlmostCAD, type **S** and a number in the command search, such as a straight duct's number. That fitting's dialog opens. {{key:Ctrl+K}} works too and has a row per number, marked "Shop fitting # …".
- A duct fitting dialog in AlmostCAD has a **Shop fitting #** pick at the top when the shop has numbers for that fitting. It remembers your last pick for each type of fitting.
- The Duct Fittings list has a **Shop fitting #** column.
- Ribbon tips for the duct buttons list the numbers, such as "Shop fitting # 120, 121, 125, 126, 127, 128…" on the Transition / Offset button.

## What they map to

The list has 290 Shop fitting numbers. 71 of them map to a fitting AlmostCAD and AlmostCAM can make. A number AlmostCAD cannot make yet shows grayed in the search, so you know you did not mistype it.

The map is the same one AlmostCAM uses.

## What they change

Nothing about the cut. The number is only a quick way to pick the fitting. The sizes, geometry and the hand-off to AlmostCAM are the same either way.

## Steps: open a fitting by its shop fitting number

1. In AlmostCAD, press {{key:S}} and type the number. Or press {{key:Ctrl+K}} and type it.
2. Pick the row. It reads "Shop fitting # …" followed by the fitting's name.
3. The fitting's dialog opens. Fill in the sizes.

> Note: The number picks a fitting, not an exact size. A straight duct has several numbers because shop fitting kept several straight-duct styles.

See [AlmostCAD's duct tools in the hub](help:cam-from-almostcad) and [How AlmostCAM relates to the old shop numbers](help:cam-old-numbers).
