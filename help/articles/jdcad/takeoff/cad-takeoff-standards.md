---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.standards]
keywords: [air speed, fpm, velocity, hangers, hanger spacing, trapeze, gauge schedule, gauge by width, pressure class, transition angle, clash tolerance, flex length, ceiling clearance, takeoff settings, preferences, offset in plan, liner, clear inside]
related: [cad-guide-takeoff-standards, cad-takeoff-check, cad-takeoff-heights, cad-takeoff-liner, cad-takeoff-hangersettings]
order: 330
---
# Takeoff Standards…

Opens the Preferences page with the numbers the takeoff is built and checked with.

## How to use it
1. Click **Takeoff Standards…**. The **PREFERENCES** window opens on the Takeoff Standards page.
2. Tick or clear the checks you want to run.
3. Type a number over any row. A row left blank uses the standard shown in the box.
4. Click **OK**.

## What is on the page
- **Checks the takeoff runs**: Connections, Fits the ceiling, Duct lines crashing, Clear of other trades, Air flow adds up, Counts vs schedules, Hangers, Make-up air, Rated walls.
- **Air speed (fpm, highest)**: supply ahead of boxes and after boxes, return, exhaust, outside air, and runouts to diffusers.
- **Duct sizing (inches of water lost per 100 ft)**: the equal friction design rate for each kind of line, and how far off it a duct is called undersized or oversized.
- **Fittings**: transition angles, elbow radius, offset angle, how steep and long a jog in plan is made one piece, straight duct between joints, the lengths of dampers, fire damper sleeves, access doors, splitters and flex connectors, and whether a flex connector goes where a duct meets a fan.
- **Duct liner**: the liner when the job says none, and whether the sizes on drawings are clear inside.
- **Room and limits**: clearances, ceiling heights, box against diffusers, longest flex, overlap left out and overlap that is a crash. A job whose spec gives a longest flex ([Read Spec](cmd:dw.readSpec)) is checked against the spec's instead.
- **Hangers**: the hanger your shop uses on rectangular and round duct, their spacing, strut or angle, the smallest rod, how far the rods stand off the duct and what holds a rod up. See [Hanger Settings…](cmd:takeoff.hangerSettings). The tables that size the hangers are your own: [Hanger Tables…](cmd:takeoff.hangerTables).
- **Gauge by duct width (Shop Drawing Check)**: your shop's gauge for each pressure class, by a duct's longest side or a round's diameter. Type it like 24 to 30, 22 to 54, 20 with your shop's own numbers: a gauge up to a width in inches, then the next, and a last gauge alone for anything wider. Blank: that class is not checked. See [Shop Drawing Check](cmd:dw.check).

See [Takeoff Standards](help:cad-guide-takeoff-standards) for each row.

## Tips
- The standards are design guidance and typical catalog sizes. Check them against your jobs and your shop.
- The same numbers go to AlmostCAM with the fittings.

## Where it is
{{ui:TAKEOFF › SETTINGS › STANDARDS}}

{{show:takeoff.standards}}
