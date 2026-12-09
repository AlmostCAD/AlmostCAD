---
program: jdcad
area: TAKEOFF
kind: guide
commands: [takeoff.airDevice, takeoff.unit, takeoff.fit.straight, takeoff.fit.radiusElbow, takeoff.fit.sqThroatElbow, takeoff.fit.sqElbow, takeoff.fit.transition, takeoff.fit.boot, takeoff.fit.sqToRound, takeoff.fit.tee, takeoff.fit.cross, takeoff.fit.tap, takeoff.fit.endCap, takeoff.fit.roundStraight, takeoff.fit.goreElbow, takeoff.fit.reducer, takeoff.fit.roundTee, takeoff.fit.lateral, takeoff.fit.roundCross, takeoff.fit.roundCap, takeoff.teeUp, takeoff.teeDown]
keywords: [duct tab, equipment, air device, unit, fan coil, rect, round, radius elbow, square throat, square elbow, transition, offset, boot, square to round, tee, cross, tap collar, end cap, gored elbow, reducer, lateral, connectors, seam, slip and drive, tdc, flange, drive on, construction, pinwheel, material, gauge, turning vanes]
related: [cad-guide-takeoff-add-fitting, cad-guide-takeoff-properties, cad-guide-takeoff-draw, cad-ref-takeoff-fittings]
order: 99
---
# The DUCT tab: one tool for each fitting

TAKEOFF's **DUCT** tab has the same RECT and ROUND tools as the DUCT tab in DESIGN, with the same names and pictures. Each one puts its fitting in the takeoff where you point, connected, and asks what AlmostCAM makes it with.

## The tools
| Group | On the ribbon | Also in the group's menu |
| --- | --- | --- |
| RECT | Straight Duct, Radius Elbow, Square Throat & Heel Elbow, Transition / Offset, Square to Round, Rect Tee | Square Throat Elbow, Boot, Rect Cross, Rect Tap Collar, End Cap, Tee Up (Riser), Tee Down (Drop) |
| ROUND | Round Duct, Gored Elbow, Round Reducer, Round Tee | Round Lateral, Round Cross, Round End Cap |
| EQUIPMENT | Air Device, Unit | Flex |
| ALMOSTCAM | Add Fitting, Send to AlmostCAM | |

[Add Fitting](cmd:takeoff.addFitting) has every fitting the takeoff can place. See [Add Fitting: tiles, rows and types](help:cad-guide-takeoff-add-fitting).

## Place a fitting
1. Click a tool in {{ui:TAKEOFF › DUCT}}. Its window opens with the tool's name on top.
2. Move over the duct. Elbows, boots and caps go on a duct's end. Tees, taps and crosses go on the side of a straight. A tap can also go on its top or bottom: set **Leaves**. Transitions and reducers go in a straight.
3. **Connect To** says what the pointer is on, such as `SA-15's end · 10×12`. The fitting is drawn where it would go.
4. Click to place it. It is one step in Undo, named after the tool: `90° radius elbow on SA-15`.
5. The tool stays on for the next one. Click **OK** to end. **Cancel** takes back everything you placed with it.

A fitting made for another shape still goes on. The duct is changed for it, and the hint says so: `(a transition to 12Ø for it)`.

## The rows
| Row | Tools | What it does |
| --- | --- | --- |
| Turn | The elbows | 90°, 45°, Up or Down. The elbow turns to the side the pointer is on. Up makes a riser, Down a drop. |
| Size After | Transition / Offset, Square to Round, Round Reducer | The size after it. Blank gives 2" narrower (a reducer 2" smaller), or for a Square to Round a round about as big. |
| Up / Down | Transition / Offset | 0 places a transition. Type a rise, with Size After blank, and an offset goes in instead. A minus goes down. Both at once is refused: place one, then the other. |
| Branch Size | The tees, the crosses, Rect Tap Collar | Blank gives half the main's width and as deep for a rectangular tee, a round half the main for a round one, and a square about as big as that round for a tap collar. |
| Leaves | Rect Tap Collar | Side, Top, Bottom or By click: which face of the duct the tap leaves. |
| Angle Round | Rect Tap Collar | On round duct, the degrees round it: 0 top, 90 left, 180 bottom, 270 right. Blank uses Leaves. |

The Square Throat Elbow has a square throat and a round heel. The Square Throat & Heel Elbow is square at both.

## Connectors & Seam
| Row | Shown for | What it sets |
| --- | --- | --- |
| Side A, Side B | Every tool | The connector on each opening. |
| Branch | The tees, the lateral and the crosses | The connector on the branch. |
| Side A Flange Depth, Side B Flange Depth | A side set to Flange out or Flange in | How deep that flange stands. |
| Seam | Every tool | The long seam. |
| Drive On | Rectangular duct | Which sides take the drives. |
| Construction | Straight Duct | How straight duct is made: Two L pieces, One-piece wrap or Pinwheel. |
| Pieces | Transition / Offset | How a rectangular transition is made. |
| Turning Vanes (bought) | Rectangular elbows | How many vanes to list with the elbow. |

Every choice starts at **Shop standard**. Left there, AlmostCAM's shop standards decide, as before. With Slip & Drive on a side, a line under the rows says which sides take the drives and which take the slips.

## Material & Gauge
Open the group to pick a Material and a Gauge. The gauges listed are the material's. Pick another material and a gauge it does not have goes back to Shop standard.

## Straight Duct and Round Duct
They draw new duct as [Duct](cmd:takeoff.duct) does. Start near an open end and the duct carries that line on, at the end's size unless you typed one. Round Duct keeps its round size on a rectangular end. The choices go on a new duct line. A line you carry on keeps its own choices, and a note says so. Set them for the whole line in PROPERTIES.

## Air Device and Unit
[Air Device](cmd:takeoff.airDevice) puts in a diffuser or grille the takeoff does not have. [Unit](cmd:takeoff.unit) puts in a unit, such as a fan coil, so its ducts have something to end on. Each click puts one in, and the tool stays on for the next one.

## Change them later
Pick the fitting, a straight or a whole duct line. Open **FABRICATION** in the PROPERTIES panel. See [The PROPERTIES panel](help:cad-guide-takeoff-properties). [Send to AlmostCAM](cmd:takeoff.jductcam) sends the choices with each piece.
