---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.accessory]
keywords: [damper, volume damper, fire damper, access door, access panel, splitter, add damper, backdraft]
related: [cad-guide-takeoff-add-fitting, cad-guide-takeoff-properties, cad-ref-takeoff-fittings]
order: 270
---
# Add Accessory

Puts a damper, an access door, a splitter or another accessory in a straight at the spot you click.

## How to use it
1. Click **Add Accessory**.
2. Click on a straight where it goes.
3. If more than one accessory fits the duct (or the straight is at a free end), a list opens where you clicked. Pick what goes there: every accessory AlmostCAM has for the duct's shape, and the bought ones (a fire damper, a backdraft damper, an access door). When you clicked the straight at an open or capped end, the list ends with **Grille on End**: it puts a grille, register or diffuser on that end (see the PROPERTIES guide).
4. It is picked. In PROPERTIES you can change its **Type** or its **Length**.

## A volume damper goes in its joint
A volume damper has no piece of its own. It sits in the joint of straight it falls in, as the shop builds it: the damper needs the damper length from Takeoff Standards (12" unless you changed it) of straight around it, not a piece of its own that long. A branch's damper ends up in its tap's straight. A main's ends up in a full joint.
- If that joint is shorter than that, the job sent to AlmostCAM says so.
- Type a **Length** to make it a piece of that length instead.
- A fire damper, a door or a splitter is a piece of its own length (Takeoff Standards).

An accessory never sits in a transition. It stays clear of the transition at the end of its straight.

## Tips
- Click a straight only. Anywhere else the message is "Click on a straight duct".
- If the straight is shorter than the accessory, PROPERTIES shows a "Room" row to warn you.
- The same accessories are in [Add Fitting](cmd:takeoff.addFitting), IN A STRAIGHT, with more Types.
- Right-click while you choose the spot: **Cancel** stops.

## Where it is
{{ui:TAKEOFF › MODIFY › DUCT}} (in the menu)

{{show:takeoff.accessory}}
