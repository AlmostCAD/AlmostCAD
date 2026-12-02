---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.design]
keywords: [send to design, takeoff to design, shop drawings from takeoff, duct fittings, model the takeoff, takeoff to solids, design duct, flat patterns from takeoff, update design from takeoff]
related: [cad-guide-takeoff-send, cad-takeoff-jductcam, cad-guide-takeoff-properties, cad-guide-takeoff-pick]
order: 112
---
# Send to Design

Sends the duct of the takeoff to DESIGN as DESIGN's own duct fittings, where TAKEOFF has them. Each duct line becomes a component and each fitting a body of its own, so you can make shop drawings, flat patterns and a parts list from the takeoff.

## How to use it
1. Click **Build All**. Only what is built is sent.
2. To send only some duct lines, pick them first. Click a duct, then press Tab to pick its whole line. Ctrl+click adds more.
3. Click {{ui:TAKEOFF › BUILD › SEND › Send to Design}}. The **SEND TO DESIGN** window opens.
4. In **Send**, pick **The duct lines picked** or **Everything built**. Each choice says how many duct lines and fittings it has.
5. Click **Send**. A message says "Building … fittings in DESIGN…".
6. AlmostCAD goes to DESIGN with the fittings in view. The message says, for example, "Sent to DESIGN: 41 fittings in 5 duct lines".

The whole send is one undo step: Ctrl+Z takes it all out.

## What DESIGN gets
- A component named for the takeoff ("<takeoff name> duct"), with a component in it for each duct line. A diffuser's runout is its own component ("D1 runout").
- A body for each fitting, named by its mark and size, such as "ST-01 Straight 24x14", "EL-01 Elbow 12x10" or "TEE-01 Tee 24x14 / 12x10".
- Straight duct cut at the joint length, as AlmostCAM cuts it. A short piece left over shares the last full joint: two even pieces.
- Radius elbows and gored elbows round the radius TAKEOFF has. A square throat elbow has the shop's 6" throat legs, and the straights on each side stop where it begins.
- Transitions and offsets. A rectangular offset is one piece. A round offset is two gored elbows with the duct between them. A round reducer keeps a flush side when the takeoff has one.
- Tap collars, spin-ins, caps, tees and crosses.
- A damper or access door made in the shop goes as its piece of duct, named for it.
- The connectors, seam, gauge and material set in TAKEOFF's PROPERTIES. What is not set takes DESIGN's DUCT standards.

The sizes are parameters, as with any DUCT fitting. Double-click a fitting in the timeline to change it in its DUCT window. It stays where TAKEOFF put it until you pick something new in **Connect To**.

## Send again
When a takeoff was sent before, the window has **Sent before**:
- **Update it** builds the duct lines you send now again from the takeoff. A fitting that is still in the takeoff keeps its body, so a shop drawing made of it keeps it. A fitting no longer in the takeoff goes. The other lines you sent before stay as they are.
- **Keep it, add another copy** leaves what was sent before alone and adds a new set.

## What stays in TAKEOFF
- What is bought, not made: VAV boxes, air devices, flex, units, and bought dampers and connectors. The window lists how many.
- What DESIGN has no fitting for yet: flat oval duct, splits, a rectangular Y, a branch at an angle that is not square, and end fittings such as boots and hoods. The window lists them; make them in DESIGN by hand.

## Good to know
- A smaller branch on a tee sits in the middle of the tee's side. The drawing may have it flush with the main's top, so check the tee.
- More than 150 fittings take DESIGN a few minutes to build. Pick a few duct lines to send just those.
- The web version has Send to Design too.
