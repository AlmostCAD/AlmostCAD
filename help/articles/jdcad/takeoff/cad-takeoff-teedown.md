---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.teeDown]
keywords: [tee down, drop, bottom tap, round drop, drop to hood, drop to furnace, exhaust drop, spin-in on bottom, duct down to unit, air handler under duct, ahu on floor, unit outlet, discharge up into duct, tap down, drop off the bottom]
related: [cad-takeoff-teeup, cad-guide-takeoff-properties, cad-takeoff-addfitting, cad-takeoff-unit, cad-guide-takeoff-duct-tab]
order: 234
---
# Tee Down (Drop)

Puts a drop on the bottom of a duct where the duct carries on through, such as an air handler standing on the floor with its outlets up into the duct over it. AlmostCAM makes it as a Rising branch straight, turned over.

## How to use it
1. Click **Tee Down (Drop)**.
2. Type the **Drop Size**: across the duct x along it, such as 14x14. A section or the plan's note gives it. A round drop, such as 6Ø to a fume hood or a furnace, is a round collar in the duct's bottom: type its diameter, such as 6Ø.
3. Type the unit it **Goes Down To**, such as AHU-3, or leave it blank.
4. Click on the straight where the drop is. It is one step in Undo.
5. The tool stays on for the next one. Click **OK** to end. **Cancel** takes back every one you put in.

## What you get
- A straight of the duct's size with the drop on its bottom. A piece of straight too short to cut on its own beside it (under 12") goes into it, so no stub is left at a cap.
- The drop goes down from the duct's bottom to the top of the unit. The unit stands on the floor under its drops, on a 4" pad.
- The takeoff list counts the Rising branch straight under Accessories and the drop under Duct as Drop, less the fitting's own 12" branch.
- Send to AlmostCAM sends where the drop is in its straight (Branch position) and notes that its branch goes on the bottom.
- A round drop is listed as a **Tap collar** of its diameter, with the straight it is in as straight duct, and its round duct down as Drop. AlmostCAM gets the straight and a spin-in collar, with a note that the collar goes in the straight's bottom. The duct must be 2" wider than the drop.

## The unit under it
- Its CFM comes from its schedule. When its schedule was not read, the checks say it is not on the schedules: pick the unit and type its **CFM**, **Kind** and **Size** in PROPERTIES. What you type stays.
- With no unit named, the drop is a short stub under the duct, noted in the checks.

## Tips
- Pick the drop or its straight. PROPERTIES shows **Branch** (Up or Down), **Drop size** and **Goes down to**. Branch Up makes it a [Tee Up (Riser)](cmd:takeoff.teeUp) instead.
- The drop can be as wide as the duct, but not wider.
- A duct that turns down at its end is a drop end (the end's **Drop (down)**), not this.

## Where it is
{{ui:TAKEOFF › DUCT › RECT}} menu · {{ui:TAKEOFF › MODIFY › DUCT}} menu · Add Fitting's **Tee down (drop)** tile

{{show:takeoff.teeDown}}
