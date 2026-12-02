---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.unit]
keywords: [add unit, fan coil, fcu, unit ventilator, exhaust fan, unit heater, air handler, condensing unit, accu, equipment, mechanical equipment, connect duct to unit, unit size, unit cfm]
related: [cad-guide-takeoff-duct-tab, cad-guide-takeoff-properties, cad-takeoff-duct, cad-guide-takeoff-connectors]
order: 232
---
# Unit

Puts in a unit the takeoff does not have, such as a fan coil, so the ducts on it have something to end on.

## How to use it
1. Click **Unit**.
2. Pick its **Kind**: Fan coil (FCU), Unit ventilator (UV), Air handler (AHU), Rooftop unit (RTU), Condensing unit (ACCU), Energy recovery unit (ERV), Exhaust fan (EF), Relief ventilator (GRV), Supply fan (SF), Unit heater (UH), Cabinet unit heater (CUH) or Unit.
3. Type its **Tag**, or leave it blank for the next free one, such as FCU-2.
4. Type its **Size**: length x width x height in inches, such as 48x24x12. Blank uses its kind's size.
5. Pick which way it **Lies**: 0°, 45°, 90° or 135°.
6. Type its **CFM**, or leave it blank: a unit whose tag is on a schedule (a fan coil's, a rooftop unit's, a fan's) takes the schedule's.
7. Click where its middle is. Its outline shows where it will go. It is one step in Undo.
8. The tool stays on for the next one, with the next tag. Click **OK** to end. **Cancel** takes back every one you put in.

## Connect ducts to it
- Each end of the unit has a connector. Click one to draw duct from it, or end a [Duct](cmd:takeoff.duct) on it.
- Drag a duct's open end onto a unit's end. The end goes there and is on the unit.
- Move the unit and the duct ends on it go with it.

## Tips
- A rooftop unit stands on the roof, as one read from a riser does. One with nothing rising to it stands on a pad where it is drawn.
- A condensing unit stands outdoors on its pad. It has no duct: its refrigerant lines run to its air handler.
- A tall unit that low ducts come into stands on the floor, not through it.
- Change its kind, size and CFM in PROPERTIES. **Delete** takes it out; the ducts on it are left open.
- A unit the takeoff stands over its risers or under its tee downs keeps what you type on it, such as its CFM and size when its schedule was not read.
- The takeoff list counts it under Units, with its own air system: an exhaust fan's is Exhaust, a condensing unit has none.

## Where it is
{{ui:TAKEOFF › DUCT › EQUIPMENT}} · right-click list with nothing picked

{{show:takeoff.unit}}
