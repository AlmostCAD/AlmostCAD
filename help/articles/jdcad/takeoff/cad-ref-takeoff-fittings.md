---
program: jdcad
area: TAKEOFF
kind: reference
commands: []
keywords: [fitting list, every fitting, elbow types, tee types, transition types, square to round, oval, round duct, rectangular duct, spin-in, shoe tap, damper types, smoke damper, motorized damper, sound attenuator, duct coil, heating coil, duct heater, what fittings can I add]
related: [cad-guide-takeoff-add-fitting, cad-takeoff-addfitting, cad-guide-takeoff-properties]
order: 400
---
# Every fitting you can add

ADD FITTING offers every tile on every duct. The **Type** list changes to the duct under the pointer: that duct's own shape comes first, then the rest. This page lists the Types for each tile, by the duct shape each is made for.

When you pick a Type made for another shape, the duct is changed to that shape for it. On an end, a transition goes in before the fitting. In a straight, a transition goes in before it and another one after it. The hint line tells you, for example "(a transition to 10Ø for it)".

The names are the ones AlmostCAM uses for the same fittings. Fittings the takeoff does not draw itself go to AlmostCAM with their own start values. You can change those in PROPERTIES.

> Note: The first Type in the list is what a click places when you do not pick another. The tile's other rows (Turn, End, Legs, Angle, Branch size, Size after, Up / down) are in [Add fittings](help:cad-guide-takeoff-add-fitting).

## ON AN END

### Elbow

| Made for | Types |
| --- | --- |
| Rectangular | Radius; Mitered (square throat); Octagonal elbow; Radius elbow, adjustable back; Radius elbow, angled front; Square elbow, angled back |
| Round | Round gored elbow |
| Flat oval | Flat oval elbow |

### Reducing elbow

| Made for | Types |
| --- | --- |
| Rectangular | Reducing elbow; Drop cheek elbow |
| Round | Reducing gored elbow; Offset reducing bend |
| Flat oval | Reducing oval elbow |

### Cap / End

The **End** row picks Cap, Open, Riser or Drop. Cap uses the Type list below. An open end, a riser (up) and a drop (down) have no Type.

| Made for | Types |
| --- | --- |
| Rectangular | Rect end cap; Rect cap with hole |
| Round | Round end cap; Round cap with hole |
| Flat oval | Flat oval end cap |

### Split (pants / Y)

| Made for | Types |
| --- | --- |
| Rectangular | Y branch; Junction twin bend |
| Round | Round Y branch |
| Flat oval | Oval Y branch; Oval to round breeches |

With **Legs** set to 3: Three-way branch; Round three-way.

### Boot

| Made for | Types |
| --- | --- |
| Rectangular | Boot |

### Plenum / grille box

| Made for | Types |
| --- | --- |
| Rectangular | Plenum box; Grille box; Filter box; Slotted plenum; Skip box |
| Round | Plenum box; Grille box; Filter box; Slotted plenum |

### Hood / cowl

| Made for | Types |
| --- | --- |
| Rectangular | Pyramid hood; Canopy hood; Twin roof hood; Rectangular cowl; Weather skirt |

### Screen / wall plate

| Made for | Types |
| --- | --- |
| Rectangular | Screen frame; Branch plate |
| Round | Box on round; Tap plate |

### Curb / adapter

| Made for | Types |
| --- | --- |
| Rectangular | Roof curb; Curb adapter |

## OFF A STRAIGHT

### Tap / spin-in

| Made for | Types |
| --- | --- |
| Rectangular | Rect tap; Rect shoe tap (45° entry); Spin-in collar; Shoe tap; Branch on rect duct |
| Round | Spin-in collar; Tangential saddle; Helix outlet; Shoe tap; Oval branch on round |
| Flat oval | Tap on flat oval; Spin-in collar; Oval shoe tap; Shoe tap |

**Rect shoe tap (45° entry)** is a rectangular branch's shoe on a rectangular main. AlmostTakeoff picks it when the drawing shows a shoe at the main's wall, and AlmostCAD draws it opening the way the drawing shows. AlmostCAM has no pattern for it yet: it is sent as a rect tap, and the job's notes say to add the shoe by hand.

### Tee

| Made for | Types |
| --- | --- |
| Rectangular | Rect tee; Radius throat tee; Offset-branch tee |
| Round | Round tee; Conical tee |
| Flat oval | Flat oval tee |

### Y / lateral

| Made for | Types |
| --- | --- |
| Rectangular | Y branch; Rect tee |
| Round | Round lateral; Round Y branch; Round tee |
| Flat oval | Oval Y branch; Flat oval tee |

### Cross

| Made for | Types |
| --- | --- |
| Rectangular | Rect cross |
| Round | Round cross |
| Flat oval | Oval cross |

### Tee up (riser)

| Made for | Types |
| --- | --- |
| Rectangular | Rising branch straight |

A riser off the duct's top, the duct carrying on through. It asks the **Riser size** (across the duct x along it) and the unit it **Goes up to**. See [Tee Up (Riser)](cmd:takeoff.teeUp).

### Tee down (drop)

| Made for | Types |
| --- | --- |
| Rectangular | Rising branch straight |

A drop off the duct's bottom to the unit under it, the duct carrying on through. It asks the **Drop size** (across the duct x along it) and the unit it **Goes down to**. See [Tee Down (Drop)](cmd:takeoff.teeDown).

## IN A STRAIGHT

### Duct

| Made for | Types |
| --- | --- |
| Rectangular | Rect straight |
| Round | Round straight |
| Flat oval | Flat oval straight |

### Transition

| From → to | Types |
| --- | --- |
| Rectangular to rectangular | Transition (one piece); Radius transition; Angled transition; Twisted transition; Taper, unequal straights |
| Rectangular to round | Square to round; Eccentric square to round; Angled square to round; Right angled square to round; Shoed square to round; Twisted offset square to round |
| Rectangular to flat oval | Rect to flat oval |
| Round to round | Round reducer; Eccentric round reducer; Split cone with holes |
| Flat oval to flat oval | Flat oval reducer; Oval reducer offset |
| Flat oval to round | Flat oval to round; Round to oval offset; Elliptical reducer |
| Round to rectangular | Square to round; Eccentric square to round; Angled square to round; Right angled square to round; Shoed square to round; Twisted offset square to round |
| Round to flat oval | Flat oval to round; Round to oval offset; Elliptical reducer |
| Flat oval to rectangular | Rect to flat oval |

### Offset

| Made for | Types |
| --- | --- |
| Rectangular | Transition (one piece); Two-way offset; Pinwheel offset (TDC); Ogee offset |
| Round | Gored offset; Two elbows (the duct between them) |
| Flat oval | Oval offset; Two elbows (the duct between them) |

A jog in plan, where a line steps sideways and back onto its way, is not added from a tile: TAKEOFF makes it from the line's points. A rectangular jog short and gentle enough is one piece, an offset transition (its Type says Transition (one piece)); any other is two elbows and the duct between them. See [Properties](help:cad-guide-takeoff-properties), An offset in plan. A line that turns and changes height in the same spot can be a riser on the corner, two elbows and the riser between: see A riser on a corner there.

### Offset & return

An offset that goes up (or down) and comes back to the first height.

| Made for | Types |
| --- | --- |
| Rectangular | Double offset |

### Damper

| Made for | Types |
| --- | --- |
| Rectangular | Rect damper sleeve; Rect damper box |
| Round | Round damper blade |
| Flat oval | Oval damper |

### Fire / smoke / backdraft

| Made for | Types |
| --- | --- |
| Any duct | Fire damper; Smoke damper; Combination fire / smoke damper; Backdraft damper; Motorized damper |

### Sound attenuator

| Made for | Types |
| --- | --- |
| Any duct | Sound attenuator |

### Duct coil / heater

| Made for | Types |
| --- | --- |
| Any duct | Duct coil (bought); Electric duct heater (bought) |

A heating coil or an electric heater set in the duct, such as HC-1 in a rooftop unit's supply. It is bought, not cut: the takeoff list counts it, and Send to AlmostCAM lists it with the job. AlmostTakeoff puts one on the duct where the plan tags it HC-1 or EDH-1. Draw the transitions to the coil's face size (its schedule's coil size) on each side of it.

### Access door

| Made for | Types |
| --- | --- |
| Rectangular | Straight, access door |
| Any duct | Access door (bought) |
| Round | Saddle access panel |

### Splitter

| Made for | Types |
| --- | --- |
| Rectangular | Straight with splitter |

### Coupling / flex

| Made for | Types |
| --- | --- |
| Rectangular | Flex connector |
| Round | Round coupling |

### Multi tap

| Made for | Types |
| --- | --- |
| Rectangular | Rect multi tap; Rising branch straight |
| Round | Multi tap; Reducer + tap |

### Perforated tray

| Made for | Types |
| --- | --- |
| Rectangular | Perforated tray |

