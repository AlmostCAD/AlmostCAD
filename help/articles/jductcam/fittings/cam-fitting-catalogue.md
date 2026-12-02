---
program: jductcam
area: Fittings
kind: guide
commands: []
keywords: [pick a fitting, choose fitting, enter sizes, fitting families, rectangular round oval, groups, categories, how to size, what size means, inside dimensions, a and b ends]
related: [cam-fitting-reference, cam-fitting-library, cam-dimensions, cam-fitting-straight, cam-fitting-transition-offset]
order: 79
summary: How AlmostCAM groups its fittings, how to pick one, and how to enter its sizes.
---
# Choosing a fitting and entering sizes

AlmostCAM groups its fittings by the shape of the duct they join. Pick the group, then the fitting, then fill in the sizes it asks for.

## How the fittings are grouped

| Group | What is in it |
| --- | --- |
| Rectangular | Straights, elbows (radius, square throat, octagonal and more), offsets, transitions, boots, caps, tees, crosses, taps, branches, plenums, hoods, dampers, access doors and curbs. |
| Round | Straights, gored elbows, reducers, tees, laterals, crosses, collars, couplings, caps, saddles, multi taps and Y branches. |
| Flat oval | Straights, elbows, reducers, tees, taps, caps, shoes, crosses, offsets, Y branches and dampers. |
| Between shapes | Square to round and its variants, rect to flat oval, flat oval to round, breeches, and boxes on round. |
| Flat pieces | A flat blank or plate, a panel, a tap plate. |

The full list, with every size each fitting needs, is [Every fitting AlmostCAM knows](help:cam-fitting-reference).

The Takeoff screen's fitting library has a tile for each of them, grouped into families. See [The fitting library](help:cam-fitting-library).

## Steps: pick a fitting and size it

1. Select the item in JOB ITEMS, or press **+ ADD** and pick from the **CHOOSE A FITTING** window.
2. Click its tile in the fitting library. The item changes to that fitting. **UNDO** brings the old one back.
3. Fill in the size boxes it shows. A box marked as needed must have a value.
4. Pick the gauge, material, connectors and lock.
5. Read the flat patterns and the COMPUTED box.

## How to read the sizes

- All sizes are **inside** dimensions in inches. Type a decimal or a fraction.
- **Width** is the dimension across the face you look at in the preview. **Depth** is the other one.
- **Side A** is the orange end and **Side B** is the blue end. Fittings with two different ends have a width and depth for each (Side A width, Side A depth, Side B width, Side B depth, or Width 2 and Depth 2).
- **Length** runs along the airstream.
- On a branch, **Branch width** runs along the main and **Branch height** (or depth) runs across it. AlmostCAM maps sizes by direction, not by the name of the box.
- A box that says "0 = auto" lets AlmostCAM pick a length for you.

## Tips

- Start from the fitting that looks closest. A Transition with equal ends is an Offset.
- A fitting AlmostCAM has never run on your table is marked VERIFY. Cut a first article.
- A fitting that cannot be built for the sizes you typed is left out of the nest, and its row in JOB ITEMS says why. See [A fitting that will not generate](help:cam-troubleshoot-fitting).
