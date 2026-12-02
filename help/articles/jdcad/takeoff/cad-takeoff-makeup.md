---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.makeup]
keywords: [make-up air, makeup air, balance, exhaust, exhaust fan, kitchen hood, zone, zones, make-up unit, MAU, DOAS, heating load, heat the air, btu, mbh, winter outdoor, indoor temperature, short, over, band, tolerance, cfm]
related: [cad-guide-takeoff-checks, cad-takeoff-check, cad-takeoff-pressure, cad-guide-takeoff-standards, cad-takeoff-csv]
order: 316
---
# Make-Up Air…

Sets each zone's exhaust against its make-up air, and shows what it takes to heat the make-up air.

## How to use it
1. Build the takeoff (BUILD › Play, or All).
2. Click **Make-Up Air…**. The **MAKE-UP AIR** window opens.
3. Click **Add Zone…**. A zone is a group of rooms you name, for example a kitchen and its dish room. Type the **Name**, the **Rooms** (the room numbers the takeoff has, separated by commas) and, if the make-up should not equal the exhaust, **Make-up (%)**, the make-up as a percent of the exhaust. Blank is 100: balanced. Click **OK**. Nothing is guessed into zones: a room in no zone is not counted.
4. The table lists every zone: its exhaust, its make-up air, what the make-up should be ("Wanted"), the net, the heat in MBH and the result: **Within the band**, **Short**, **Over**, **No make-up air** or **No air counted**. Pick a zone in **Zone** to see what is counted in it, item by item.
5. To see the heat, type **Winter outdoor (°F)** and **Indoor (°F)**: your jurisdiction's design temperatures. Blank shows no heat.
6. **Edit Zone…** changes the picked zone. **Delete Zone** takes it out. **Save CSV…** saves the table and every item counted.

## What is counted
- **Exhaust**: air devices on exhaust duct that sit in one of the zone's rooms, and exhaust fans that name one of the zone's rooms, or the zone's name, in their **Serves**. A fan counts as exhaust when its tag starts like EF-1, KEF 2 or EXH-3, or its tag or type has the word exhaust, relief or hood, and it has a cfm above 0 (from the fan schedule, or the unit's own). A fan and the grilles on its duct are not counted twice: the fan's air counts.
- **Make-up**: air devices in the zone's rooms that are on the duct of a make-up unit (a unit whose type or tag starts with MAU, MUA, DOAS, DOAU or OAU), and a make-up unit that names the zone in its **Serves** when none of the zone's devices is on its duct (the unit's own air).
- The air is taken as drawn, in cfm.
- A device is in the room the takeoff gives it, else the room whose outline holds it, else the nearest room tag within 25 ft.

## The check
**CHECK › Make-up air** warns when a zone's make-up differs from what it should be, which is its exhaust times its percent, by more than the band. It also warns when a zone has exhaust and no make-up air. It runs once everything is built, and only for zones you made. The row says the numbers, for example "Kitchen: make-up 1,200 cfm, 1,300 cfm short of its exhaust".

The band is the shop's: **Make-up band, either way** in Preferences › Takeoff Standards › Make-up air. It ships as 100 cfm, a neutral number to verify; set it for your jurisdiction. See [Takeoff Standards](help:cad-guide-takeoff-standards).

## The heat
Heat in Btu/h = 60 × the air's density × 0.24 × the make-up cfm × (indoor − winter outdoor). In standard air (0.075 lb/ft³) that is about 1.08 × cfm × the rise. The density follows the altitude and the air temperature you set in [Pressure Drop](help:cad-takeoff-pressure). The 0.24 and the standard density are from the handbook and were not checked here: verify them. The window says so.

## Good to know
- The zones and the two temperatures are saved with the takeoff. Each change is one step in Undo.
- Not in: cooling, humidity, or the building's pressure.
- A zone naming a room the takeoff does not have is refused. A fan that names rooms in two zones counts in the first.

## Where it is
{{ui:TAKEOFF › CHECK › AIR}}

{{show:takeoff.makeup}}
