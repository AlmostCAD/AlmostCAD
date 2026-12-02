---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.pressure]
keywords: [pressure drop, altitude, air temperature, air density, loss coefficient, formulas, rounded values, liner roughness,  static pressure, external static, esp, tsp, total pressure, friction loss, inches of water, in. w.g., critical path, index run, longest run, farthest diffuser, balancing, damper, fan pressure, box discharge, velocity pressure, fittings loss]
related: [cad-guide-takeoff-checks, cad-takeoff-check, cad-guide-takeoff-standards, cad-takeoff-csv, cad-takeoff-liner]
order: 315
---
# Pressure Drop…

Shows how much pressure the duct as built loses, system by system: to every air device, to the farthest one, and what each balancing damper has to take up.

## How to use it
1. Build the takeoff (BUILD › Play, or All).
2. Click **Pressure Drop…**. A window opens on the first system.
3. Pick a system in **System**. Each one starts where its air comes in: a box's discharge, a unit, or a riser. The list says each one's air and its loss, for example "Supply · VAV-1's discharge · 1,000 cfm · 0.06" w.g.".
4. Set the air if the job is not at sea level or the air is not 68°F: **Altitude (ft)** and **Temperature (°F)**. Blank is standard air. The line under them says what the air is, for example "Air 0.062 lb/ft³, 82% of standard air" (standard air reads "Standard air (0.075 lb/ft³: sea level, 68°F)"). Thinner air loses less per fpm; hotter air is thinner too. These figures are worked from the standard atmosphere, ideal gas and Sutherland's viscosity: verify them.
5. Pick **Fittings**: **Formulas (verify)** works each fitting's loss coefficient out from its own size, turn and flow; **Rounded values** gives each kind of fitting its one typical figure. A new takeoff starts on Formulas. A takeoff made before 0.104.0 keeps Rounded values and gives the same numbers it always did until you change it.
6. Read the farthest device and the loss to it at the top. The table lists that critical path piece by piece, then every air device with the loss to it and what its damper takes up.
7. Click **Show Path** to pick the critical path's duct lines and its device in the view. Click **Save CSV…** to save every system's pieces and devices.

## What it counts
- Each piece of duct: the air it carries (added up from the devices past it), its air speed, its friction per 100 ft and its length. Flex counts as rough duct.
- Each piece's fittings: its elbows, the tee it leaves (as the run or as the branch), and a size change, as a loss coefficient C times the velocity pressure. The table **Fittings on the path** lists each one with its C and where the C came from. The Save CSV file has a row for every fitting.
- Where a C comes from: **Shop table** (a number you typed in Preferences › Takeoff Standards › Fitting losses; it wins), a **Formula** (a published correlation: Idelchik for elbows and tees, Crane for size changes), or **Typed: rounded default** (the one figure of Rounded values). A tap, a collar, a shoe tap or a round elbow is always typed: its entry shape or its gore count is not known. Every formula value shows "(verify)": the books are not in the program and the figures were not checked against them. None of it comes from the ASHRAE fitting database.
- A lined duct (Formulas only): the air runs in the clear size, over the liner's face. The face's roughness comes from Takeoff Standards › Duct liner (1.5 mm faced, 4.5 mm spray-coated, both verify). Set the face in [Duct Liner…](help:cad-takeoff-liner).
- A runout is its round pipe, then its flex to the device.
- The loss to a device is everything from the system's start to it. The farthest device is what the box or the fan has to make up. Every other device's damper takes up the difference.

## Good to know
- The answers are in inches of water (" w.g.). The altitude and the air temperature are saved with the takeoff, and so is the Fittings choice; each change is one step in Undo. They also set the air the friction check uses.
- A round elbow shows its rounded figure on Formulas too, because the drawings do not say how many gores it has.
- The boxes', coils', filters' and devices' own losses are not in. Add them from their schedules.
- A line with no size counts nothing, and the window names it.
- An air device on duct that starts at no box, unit or riser is not measured. The window lists it.
- A main from a unit to the boxes is its own system. Each box's inlet is a device on it.

## Where it is
{{ui:TAKEOFF › CHECK › AIR}}

{{show:takeoff.pressure}}
