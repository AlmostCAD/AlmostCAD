---
program: jductcam
area: Fittings
kind: reference
commands: []
keywords: [round fittings, flat oval, between shapes, square to round, rect to flat oval, flat blank, panel, tap plate, gored elbow, saddle, collar, coupling, y branch, breeches, reducer, what does it need, fields]
related: [cam-fitting-reference, cam-fitting-catalogue, cam-fitting-library, cam-troubleshoot-fitting]
order: 83
summary: The round, flat oval, between-shape and flat fittings AlmostCAM can cut, and the sizes each one needs.
---
# Round, oval and flat fittings

This continues [Every fitting AlmostCAM knows](help:cam-fitting-reference), which covers the rectangular fittings and the notes that apply to every fitting. Read how to use the tables there. A size in **Needs** must be filled in. A size in **Optional** has a starting value, or 0 lets AlmostCAM work it out.

## Round fittings

| Fitting | Needs | Optional |
| --- | --- | --- |
| Round straight | Diameter, Length | — |
| Round gored elbow | Diameter | Angle, Throat radius |
| Round reducer | Diameter, Diameter 2, Length | — |
| Round end cap | Diameter | — |
| Round tee | Main diameter, Branch diameter | Main length, Branch length |
| Round collar / tap | Diameter | — |
| Round coupling | Diameter, Length | — |
| Eccentric round reducer | Large diameter, Small diameter, Length | — |
| Round cross | Main diameter, Branch diameter | Main length (0 = auto), Branch length (0 = auto) |
| Round lateral | Main diameter, Branch diameter | Main length (0 = auto), Branch angle, Branch length (0 = auto) |
| Round damper blade | Blade diameter | — |
| Shoe tap | Branch diameter | Main diameter (0 = flat wall), Shoe angle, Straight extra |
| Multi tap | Main dia | Tap dia, Tap angle, Main length (0 = auto) |
| Tangential saddle | Main dia, Branch dia | Branch angle, Main length (0 = auto) |
| Helix outlet | Main dia, Branch dia | Branch angle, Main length (0 = auto) |
| Round cap with hole | Cap dia | Hole dia |
| Saddle access panel | Main dia | Opening width, Opening depth, Main length (0 = auto) |
| Round Y branch | Trunk dia | Length (0 = auto), Left leg dia, Left leg angle |
| Round three-way | Trunk dia | Length (0 = auto), Left leg dia, Left leg angle |
| Reducer + tap | Large dia, Small dia, Length | — |
| Conical tee | Branch dia, Main dia | Length (0 = auto) |
| Reducing gored elbow | Dia at A, Dia at B | Turn angle |
| Gored offset | Duct dia | Offset, Bend angle, Straight between |
| Offset reducing bend | Dia at A, Dia at B | Turn angle |
| Split cone with holes | Large dia, Small dia, Length | — |

## Flat oval fittings

| Fitting | Needs | Optional |
| --- | --- | --- |
| Flat oval straight | Width, Depth, Length | — |
| Flat oval elbow | Width, Depth | Angle, Radius |
| Flat oval reducer | Width, Depth, Width 2, Depth 2, Length | — |
| Flat oval end cap | Width, Depth | — |
| Flat oval tee | Main width, Main depth, Branch diameter | Main length (0 = auto), Branch length (0 = auto) |
| Tap on flat oval | Main width, Main depth, Branch diameter | Branch length (0 = auto) |
| Oval cross | Main width, Main depth, Branch dia | Main length (0 = auto) |
| Oval shoe tap | Main width, Main depth, Branch dia | Main length (0 = auto) |
| Oval Y branch | Trunk width, Trunk depth | Length (0 = auto), Left leg angle |
| Oval offset | Width, Depth | Bend angle, Offset |
| Reducing oval elbow | Width A, Depth A, Width B, Depth B | Turn angle |
| Oval reducer offset | Width A, Depth A, Length, Width B, Depth B | Offset down |
| Oval damper | Width, Depth, Sleeve length | — |

## Fittings between shapes

| Fitting | Needs | Optional |
| --- | --- | --- |
| Square to round | Width, Depth, Diameter, Length | — |
| Rect to flat oval | Width, Depth, Oval width, Oval depth, Length | — |
| Flat oval to round | Width, Depth, Diameter, Length | — |
| Box on round | Wall width, Wall depth, Tap diameter | — |
| Eccentric square to round | Base width, Base depth, Round diameter, Height, Offset past the back (0 = flat to the back) | — |
| Oval branch on round | Main dia | Branch major, Branch minor, Branch angle, Main length (0 = auto) |
| Oval to round breeches | Trunk width, Trunk depth | Length (0 = auto), Left leg dia, Left leg angle |
| Round to oval offset | Oval width, Oval depth, Length, Round dia | Offset down |
| Angled square to round | Width, Depth, Length, Round dia | Tilt |
| Right angled square to round | Width, Depth, Length, Round dia | — |
| Shoed square to round | Width, Depth, Length, Round dia | — |
| Twisted offset square to round | Width, Depth, Length, Round dia | Twist, Offset across |
| Elliptical reducer | Width, Depth, Length, Round dia | — |

## Flat pieces

| Fitting | Needs | Optional |
| --- | --- | --- |
| Flat blank / plate | Width, Length | — |
| Panel | Width, Length | — |
| Tap plate | Plate width, Plate length | Hole dia (round) |
