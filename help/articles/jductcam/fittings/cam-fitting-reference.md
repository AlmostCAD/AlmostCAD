---
program: jductcam
area: Fittings
kind: reference
commands: []
keywords: [fitting list, all fittings, tee, cross, wye, y branch, boot, cap, hood, plenum, damper, access door, curb, round, oval, gored elbow, saddle, tap, collar, coupling, square to round, ogee, pinwheel, fire damper, reducer, what does it need, fields]
related: [cam-fitting-catalogue, cam-fitting-library, cam-fitting-straight, cam-fitting-transition-offset, cam-troubleshoot-fitting]
order: 80
summary: The rectangular fittings AlmostCAM can cut, the sizes each one needs, and notes that apply to every fitting.
---
# Every fitting AlmostCAM knows

This is the list of fittings AlmostCAM can cut, with the size boxes each one asks for. AlmostCAD and AlmostTakeoff use the same list when they send a fitting to AlmostCAM.

**How to read the tables.** A size in **Needs** must be filled in. A size in **Optional** has a starting value, or 0 lets AlmostCAM work it out.

> Note: Which of these your copy of AlmostCAM can cut depends on its version. The fitting library on the Takeoff screen shows them as tiles, and also shows some that are priced only (tagged EST). If a fitting cannot be cut yet, the job says "fitting type '…' is not built yet - it shows in the takeoff but no cut program can be made for it". See [A fitting that will not generate](help:cam-troubleshoot-fitting).

The round, flat oval, between-shape and flat pieces are in [Round, oval and flat fittings](help:cam-fitting-reference-round). Sizes are inside dimensions in inches. See [Choosing a fitting and entering sizes](help:cam-fitting-catalogue).


## Rectangular fittings

| Fitting | Needs | Optional |
| --- | --- | --- |
| Rect straight | Width, Depth, Length | — |
| Radius elbow | Width, Depth | Angle, Throat radius |
| Square throat elbow | Width, Depth | Angle |
| Ogee offset | Width, Depth, Length, Offset (vertical jog) | — |
| Rect transition | Width, Depth, Width 2, Depth 2, Length | — |
| Boot | W1 (base wide), D1 (base back), W2 (collar wide), L (height) | D2 (collar back), STR |
| Rect end cap | Width, Depth | — |
| Rect tee | Width, Depth, Length, Branch width (along the run) | Branch height (across), Branch length |
| Rect tap | Tap width, Tap depth, Insertion depth | — |
| Roof curb | W (fold line), D (fold line), Wall height | — |
| Curb adapter | W1 (outer, skirt), D1 (outer), W2 (inner, collar), D2 (inner) | — |
| Drop cheek elbow | Width at A, Depth, Width at B | Angle, Throat radius |
| Rect cross | Run width, Depth, Trunk length, Branch width (along the run) | Branch height (across), Branch length |
| Flex connector | Width, Depth | — |
| Screen frame | Opening width, Opening height | — |
| Pinwheel offset (TDC) | Width, Depth, Length, Offset (along the depth) | — |
| Y branch | Trunk width, Depth | Trunk straight, Left leg width, Leg length, Left leg angle |
| Three-way branch | Trunk width, Depth | Trunk straight, Left leg width, Leg length, Left leg angle |
| Junction twin bend | Trunk width, Depth | Trunk straight, Left leg width, Leg length, Leg bend angle, Throat radius |
| Reducing elbow | Width A, Depth, Width B | Throat radius (radius), Turn angle (radius) |
| Radius throat tee | Run width, Depth, Trunk length | Branch width, Branch length, Throat radius |
| Square elbow, angled back | Width A, Depth, Width B | Turn angle |
| Radius elbow, angled front | Width A, Depth, Width B | Throat radius, Turn angle |
| Radius elbow, adjustable back | Width, Depth | Throat radius, Turn angle |
| Octagonal elbow | Width, Depth | Turn angle |
| Offset-branch tee | Run width, Depth, Trunk length | Branch width, Branch length, Branch offset, Offset length |
| Radius transition | Width A, Depth, Width B, Length | Offset across |
| Angled transition | Width A, Depth A, Width B, Depth B, Length | Tilt |
| Twisted transition | Width A, Depth A, Width B, Depth B, Length | Twist |
| Taper, unequal straights | Width A, Depth A, Width B, Depth B, Overall length | — |
| Two-way offset | Width, Depth, Length | Offset across depth |
| Double offset | Width, Depth | First offset, Straight between |
| Plenum box | Width, Depth, Height | Collar diameter |
| Grille box | Width, Depth, Height | Collar diameter |
| Filter box | Width, Depth, Height | Collar diameter |
| Slotted plenum | Width, Depth, Height | Collar diameter |
| Skip box | Width, Depth, Height | — |
| Pyramid hood | Base width, Base depth, Neck width, Neck depth, Height | — |
| Canopy hood | Base width, Base depth, Neck width, Neck depth, Height | — |
| Weather skirt | Width, Depth, Band height | Apron slope |
| Rectangular cowl | Width, Depth | — |
| Twin roof hood | Width, Depth, Wall height | Roof pitch |
| Straight, access door | Width, Depth, Length | — |
| Rect cap with hole | Width, Depth | Hole dia (round) |
| Rect damper sleeve | Width, Depth, Sleeve length | — |
| Rect damper box | Width, Depth, Box length | — |
| Straight with splitter | Width, Depth, Length | — |
| Rising branch straight | Width, Depth, Trunk length | Branch width, Branch depth, Branch length, Branch position |
| Perforated tray | Width, Depth, Fold height | — |
| Rect multi tap | Width, Depth | Main length (0 = auto), Tap width (rect), Tap depth (rect) |
| Branch on rect duct | Width, Depth | Main length (0 = auto), Branch major, Branch minor, Branch angle |
| Branch plate | Width, Depth | Hole dia |

## Notes

- Fittings with two ends, such as a transition, call the ends A and B, or give each end its own width and depth.
- The Pinwheel offset (TDC) starts with TDC on both ends.
- A fitting AlmostCAM has never run on your table is flagged VERIFY in the job notes. Cut a first article. See [What the shop rules control](help:cam-shop-rules).
- Bought items, such as a fire damper, a backdraft damper, a diffuser or a bought access door, are not cut. They arrive in a job as special lines marked as purchased. You can also tick **Bought out** on any item.
- A part you drew yourself can come in as a **Custom part (DXF)** with **LOAD DXF**. Its outer and inner outlines are read from the file. See [The fitting library](help:cam-fitting-library).
