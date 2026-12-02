---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.teeUp]
keywords: [tee up, riser, rising branch, duct up to rtu, riser off the top, tap up, rooftop unit riser, return riser, header, duct up to roof]
related: [cad-takeoff-teedown, cad-guide-takeoff-properties, cad-takeoff-addfitting, cad-takeoff-unit, cad-guide-takeoff-duct-tab]
order: 233
---
# Tee Up (Riser)

Puts a riser on top of a duct where the duct carries on through, such as a rooftop unit's supply riser off a duct that runs both ways. AlmostCAM makes it as a Rising branch straight.

## How to use it
1. Click **Tee Up (Riser)**.
2. Type the **Riser Size**: across the duct x along it, such as 12x24. The drawing's note gives it, for example "12"x24" S/A duct up to RTU-1".
3. Type the unit it **Goes Up To**, such as RTU-1, or leave it blank.
4. Click on the straight where the riser is. The riser rises off the duct's top to the roof. It is one step in Undo.
5. The tool stays on for the next one. Click **OK** to end. **Cancel** takes back every one you put in.

## What you get
- A straight of the duct's size, the riser's depth plus 6" each side, with the riser on top of it where you clicked. A piece of straight too short to cut on its own beside it (under 12") goes into it, so no stub is left at a cap.
- The riser goes up to the roof. The unit it goes up to stands on the roof over it, with its CFM from its schedule.
- The takeoff list counts the Rising branch straight under Accessories and the riser under Duct, less the fitting's own 12" branch.
- Send to AlmostCAM sends where the riser is in its straight (Branch position).

## Tips
- The riser can be as wide as the duct, but not wider. Make the duct wider there first.
- A riser as wide as its duct is a bullhead tee up. Send to AlmostCAM says to make that one by hand, because AlmostCAM keeps 1" of the duct's top each side of the hole.
- A return riser that stands alone in the ceiling: draw a short duct with open ends (a header) and put the tee up on it, the way the shop makes it.
- Click the riser or its straight to pick it. PROPERTIES shows **Branch**, **Riser size** and **Goes up to**. Type none in Goes up to for no unit.
- A unit under the duct, its outlets up into the duct's bottom (an air handler on the floor): set **Branch** to **Down (drop)**, or use [Tee Down (Drop)](cmd:takeoff.teeDown).
- A riser at the end of a duct is an elbow up: the end's **Riser (up)**, not this.
- Delete it and the unit over it goes too, unless you put that unit in yourself.

## Where it is
{{ui:TAKEOFF › DUCT › RECT}} menu · {{ui:TAKEOFF › MODIFY › DUCT}} menu · Add Fitting's **Tee up (riser)** tile

{{show:takeoff.teeUp}}
