---
program: jdcad
area: TAKEOFF
kind: guide
commands: [takeoff.props]
keywords: [properties panel, riser size, riser smaller than duct, up the shaft, through the roof, above roof, gooseneck, goose neck, bird screen, insect screen, rain cap, stack cap, roof vent, dryer vent, roof termination, 45 elbow down, change size, change system, drop through floor, bottom of slab, mesh screen, outlet, rename line, line name, damper mark, grille size, face size, neck size, grille cfm, wall of a fitting, end on unit, flex connector, flexible connection, canvas connector, fan connection, tee down, scope tags, end fitting, cap, open end, riser, riser alone, open below, rises to, two floors up, through the floor above, second floor plenum, return riser, riser foot, oed below ceiling, exhaust fan riser, roof curb, damper in riser, louver, wall louver, outside air intake, intake louver, relief ventilator, gravity relief, drop, make it a tee, make it a tap, size box, fed from, flex back, take runout off, put on duct, grille on duct, return grille on duct, register on duct, collar, on duct side, sidewall register on duct, grille on side of duct, diffuser or grille, kind of air device, diffuser on duct, duct mounted diffuser, exposed duct diffuser, duct mounted grille, register not diffuser, other side, under the duct, bottom collar, wall grille, relief grille, transfer grille, grille in wall, fire damper at grille, mounting, transfer air, grille system, wall sleeve, sleeve size, opening size, into vav, out of vav, vav inlet, dual duct, dual duct terminal, cold deck, hot deck, hot deck side, hand of box, mixing box, cav, constant volume box, box cfm, rename box, tap existing, tap into existing, point of connection, existing main, vav discharge, box on wrong side, drops to, diffuser on duct end, drop to diffuser, grille on end, add grille, grill, register, diffuser on duct end, sidewall grille, fabrication, connector, seam, gauge, material, stainless exhaust, material for several lines, slip and drive, tdc, flange, construction, turning vanes, liner, duct liner, liner thickness, clear inside, sheet metal size, lined duct size, left out, leave out, not our work, by others, boiler flue, combustion air, dryer vent, own system, offset in plan, jog, sideways offset, one piece offset, riser on a corner, two elbows riser, height change at a corner, inlet duct, inlet on existing duct, box on existing main, cold deck duct, hot deck duct, open to the plenum, plenum return, return through the ceiling, grille no duct]
related: [cad-takeoff-props, cad-guide-takeoff-pick, cad-guide-takeoff-heights, cad-guide-takeoff-disconnect-delete, cad-guide-takeoff-two-systems, cad-guide-takeoff-duct-tab]
order: 110
---
# The PROPERTIES panel

Pick a piece and its PROPERTIES panel opens on the right. It tells you what the piece is, lets you change it, and has buttons for the common jobs.

## Change a value
1. Pick the piece.
2. Click in the box and type the new value. Sizes are 16x12, 10Ø or 36x28 FO. Lengths take inches. In a round duct's Size row, a bare number is its diameter: type 10 for 10Ø. On a rectangular duct a bare number is not a size.
3. Press {{key:Enter}}. It is one step in Undo.
4. {{key:Esc}} puts the old value back. A box that turns red did not take what you typed.

Closed it? Click [Properties](cmd:takeoff.props).

## What each piece shows
| You pick | The panel shows | You can change |
| --- | --- | --- |
| A duct line | Length, Heights | Line (its name), Size (one size for the whole line), System, Takeoff, Wall (and Liner when lined), Offset rise and Offset direction (round duct with a vertical offset), Start, End, Bottom, Top |
| A straight | Line, System, Heights | Size, Length, Wall (and Liner when lined), Bottom, Top |
| An elbow | Line, System, Heights | Size, Angle, Type, Wall, Height change (a riser on a corner), Bottom, Top |
| A transition or an offset | Length, Rise or Drop, Over (an offset in plan) | Size before and after (an offset has one Size), Slope, Type, Wall, Bottom, Top |
| An accessory | Size, and Room if the straight is too short | Mark, Type, Length, Bottom, Top. A tee up or down: Branch, Riser size or Drop size, Goes up to or Goes down to |
| A tee or a cross | Size, Ducts on it | Nothing. Use Make It a Tap. |
| A cap, tap, riser or drop | Line, Size, and what it taps on or goes to | End, Branch size (a tap), Leaves and Angle Round (a tap), Type, Bottom and Outlet (a drop) |
| A VAV box | Heights | Tag, CFM, Inlet, Dual duct (and Hot deck inlet), Inlet duct (until a duct is on its inlet), Bottom, Top |
| A diffuser or grille | Fed from | Tag, Type, CFM, Face, Neck; Move, Rotate, Flex, Disconnect, Delete |
| A flex or a runout | Same as its device | Delete |
| A unit | Tag, Ducts on it | Kind, Size, CFM; Move, Rotate, Duct, Delete |

Several things picked: a **PICKED** section shows only what they all share, such as one size for all, heights and System. Several duct lines also show **FABRICATION**: pick every exhaust line and set **Material** to stainless once, for example. A row says Varies where the lines differ. Several diffusers or grilles show **Type**, **CFM**, **Face** and **Neck**: what you set goes on all of them, and a box says varies where they differ.

## FABRICATION
Open **FABRICATION** to set what AlmostCAM makes the piece with: Side A, Side B, Branch (a tee), a flange's depth (a side set to Flange out or Flange in), Seam, Drive on (rectangular duct), Construction (a duct line or a straight), Pieces (a duct line, or a rectangular transition or offset), Turning vanes (a rectangular elbow), Material and Gauge.

- Pick a duct line, or a straight, to set them for the whole line. A straight takes its line's.
- Pick one fitting to give it its own. Its first choice shows the line's, such as `TDC (the line's)`. Pick that to take its own back off.
- **Shop standard** leaves it to AlmostCAM's shop standards.
- A tee's choices go on every duct at the tee.

Each change is one step in Undo. [Send to AlmostCAM](cmd:takeoff.jductcam) sends them with each piece. The DUCT tab's tools ask the same choices when they place a fitting: see [The DUCT tab](help:cad-guide-takeoff-duct-tab).

## Buttons in the panel
Move, Rotate, Copy, Copy and Move, Disconnect, Delete, and for some pieces Add Fitting, Split, Add Branch, Add Accessory, Extend, Cap End, Meets Existing, Other Sheet, Grille on End, Duct (a unit), Flex, Flex Back, Take Runout Off, Put on Duct, On Duct Side, Other Side, Under the Duct, On Duct End, Drop to Ceiling, Make It a Tee, Make It a Tap and **AlmostCAD Sets Heights**. A button that does not apply is not shown. Their hints tell you what they do.

## End fittings
Pick a cap, a riser or a drop. The **End** row has ten choices: Cap, Open end, Open on purpose, To existing duct, Taps existing duct, To another sheet, At a louver, Riser (up), Riser alone (open below) and Drop (down). The end becomes that. To another sheet is for a duct that runs on past the edge of a partial plan: nothing is made at that end, and it is no problem. Open on purpose is for an end left open, such as a return's open inlet or a drawing's OPEN ENDED DUCT: the checks note it instead of calling it a problem.

An open end has no piece to pick. Pick the straight at that end and click **Cap End**, or right-click it and choose **Cap End**.

A duct line's panel has a **Start** and an **End** row with the same nine choices, one for each end of the line, so you can change an end without picking it. An end tapped or teed on a duct shows what it is on instead, such as On SA-1 (a tap). An end that drops to a grille, such as Drops to A-1, can still be made one of the nine: the grille lets go of it and shows as not connected until you put it on a duct. A riser end has its own **Start goes up to** or **End goes up to** row.

The Start and End rows also list **On** each unit within 30 ft of that end, nearest first, such as On RTU-1. Pick one and the end is on that unit: the duct ends on it, the way the drawing shows a duct running to a unit's side. A tap, a tee or a box's end cannot be put on a unit.

On a supply line they also list each VAV box within 30 ft: **Into** a box (its inlet) and **Out of** a box (its discharge), such as Into VAV-1 (its inlet). Pick one and the end goes to that side of the box, straight in along the box. Use it when a box's duct was read on the wrong side of the box. A dual duct terminal has two inlets: **Into** it **(its cold deck)** and **(its hot deck)**.

They also list **Drops to** each air device within 3 ft of the end, such as Drops to A-4: the duct's end drops to it, hard duct. Use it for a diffuser drawn right on the duct's end, where there is nothing to drag to.

A duct the drawing shows turning down (its box or its X drawn dashed) comes in as Drop (down), not Riser (up). A drop with no grille named on it is noted in the checks.

A drop turns down with an elbow of its own, then runs down to the ceiling, where its diffuser or grille is. Pick the drop (its elbow, its duct or its outlet) to set:
- **Bottom**: where the drop ends, above the floor. A minus goes through the floor: type -10" for a duct that ends at the bottom of a 10" slab, such as a duct down to the level below. Blank puts it back just over the ceiling; with **No ceiling** in Heights, a drop with nothing on it goes down to the floor. A diffuser or grille on the drop sits at its bottom.
- **Outlet**: what its open bottom is made as when no air device is on it, such as **Screen frame** for a mesh screen at the outlet. **Open** makes nothing there.

The checks note it, for example `SA-4 drops down: Down through the floor, 10" below it, screen frame at its outlet`. The takeoff list counts the drop's elbow under Fittings and its outlet by its name.

A riser's **Goes up to** row takes the unit it goes up to, such as RTU-1. The takeoff then stands that unit on the roof over its risers, with its CFM from the schedule, and counts it. Type none to clear it. Its **Riser size** row is for a riser of another size than its duct, such as a 30x14 header that goes up its shaft as 30x12 (a drawing's 30"x12" EA UP): the turn up stays the duct's size and a transition goes up into the riser's. Leave it blank for the duct's size. To make an open end a riser, use [Add Fitting](cmd:takeoff.addFitting): Elbow, Turn **Up**, then click the end.

A tee up (a riser off a duct's top, the duct carrying on) shows **Branch**, **Riser size** (across the duct x along it) and **Goes up to**. Set **Branch** to **Down (drop)** for a unit under the duct, its outlets up into the duct's bottom: the drop goes down to the unit and the unit stands on the floor under it. See [Tee Up (Riser)](cmd:takeoff.teeUp) and [Tee Down (Drop)](cmd:takeoff.teeDown).

## A riser standing alone
Some drawings show a duct that only goes up, such as a return riser to a rooftop unit standing in the ceiling, open at the bottom. Draw a short duct line where the riser is, the way its long side lies across the line, at the riser's size. Pick the line and set its **End** to **Riser alone (open below)**. The line becomes just the riser: on its end's spot, from the ceiling up to the roof or floor above. Its **Start** is the riser's foot: Open on purpose, unless you make it a Cap, To existing duct or To another sheet. The panel shows its **Length (up)**, and **End goes up to** takes the unit, such as RTU-1.

An exhaust fan on a roof curb often drops its duct through the ceiling, open some inches below it. Type where the riser stands open in its **Bottom** row, above the floor, such as 8'-3" for 9" below a 9 ft ceiling. Blank puts it back just in the ceiling. A small unit it goes up to, such as EF-3, stands on the roof at a fan's size, not a rooftop unit's. A **Relief ventilator** (GRV) is a unit kind too, for an exhaust duct up to a gravity relief hood.

To put a damper in the riser, use [Add Accessory](cmd:takeoff.accessory) and click on the riser where it goes. It sits there, and the riser is cut round it. Its **Middle at** row moves it up or down the riser: type its middle's height above the floor. Type foot to put it just over the riser's foot.

## A riser up through the roof
Drawings often send a duct up through the roof and say how to finish it, such as "terminate 24" above roof with bird screen and 45 degree elbow pointing down", or a dryer's duct up to a roof vent. Pick the riser, or the line it ends, and set its **Termination**:

| Termination | What the takeoff makes |
|---|---|
| None (stops at the roof) | The riser stops at the roof or floor above, as before |
| Open, above the roof | The riser stands above the roof, open, with a bird screen unless you say no |
| Gooseneck (two 90° elbows, down) | Two radius elbows over the top, its outlet facing down |
| Elbow down at 45° (a 90° and a 45°) | A 90 over the top and a 45, its outlet 45 degrees down toward the roof |
| 90° elbow (out sideways) | One radius elbow over the top |
| Rain cap | A rain cap on the riser's top |
| Roof vent (by others) | The riser stops at the roof in a roof vent that is bought |

The elbows turn the way the line was drawn on the plan. With a termination, **Above the roof** says how high it stands over the roof (24" unless you type another) and **Bird screen** puts a screen on its outlet or takes it off. The checks note it, for example `EA-7 goes up through the roof`. The takeoff list counts the riser up to its top, the elbows with the fittings, the Bird screen and Rain cap with the accessories, and a Roof vent (by others) with the air devices. A riser that goes up to a unit has no Termination row: the unit is its top.

A small exhaust fan in the ceiling (a ventilator) with its duct straight up through the roof: put the fan in with [Unit](cmd:takeoff.unit), draw a short duct line at the riser's spot, set its **End** to **Riser alone (open below)** and its **Start** to **On** the fan. The riser then stands on the fan's top.

A riser on a lower floor that goes up through the floor above to the roof, such as a first floor dryer duct "through the second floor plenum and up through the roof": set its **End rises to** row (**Start rises to** for a riser at the line's start) to **Two levels up (through the floor above)**. The riser climbs one more level height (set in Heights) and its termination sits on that roof. **The level above** puts it back. A riser that goes up to a unit has no rises to row.

## An intake at a wall louver
An outside air intake is often a short duct from a wall louver to an open end, with a motorized damper in it. Draw the duct from the wall's outside face, where the plan draws the louver, to where it ends. Set its **Start** to **At a louver** and its **End** to **Open on purpose**. The louver is bought by others: it sits in the duct's last 6", the duct stops at its back, and nothing is made at that end. The checks note it, for example `OA-4 is open to a louver`. The takeoff list counts it under Air devices as Louver (by others), by its size. Put the damper in with [Add Accessory](cmd:takeoff.accessory).

## Double wall and lined duct
A duct line and a straight have a **Wall** row: **Single wall**, **Lined** or **Double wall**. A drawing's tag sets it when it says so, for example 20X20 SA-AL-DW (aluminum, double wall). The line's row sets every straight of it; when its straights differ, it says **Mixed**. The material is the line's **Material** under FABRICATION.

A lined line or straight also has a **Liner** row. **The job's** is the job's liner: what [Duct Liner](cmd:takeoff.liner) sets, else your Takeoff Standards. Pick 1/2", 1", 1 1/2" or 2" to give that line its own.

When the drawings' sizes are clear inside (the air's size, as most specs give it), a lined duct's sheet metal is bigger by its liner on every side. A **Sheet metal** row then says what it is made at, for example `26×14 (clear inside + liner)` for a 24x12 with a 1" liner. The 3D, the heights, the takeoff list and AlmostCAM all use the sheet metal size. Set whether the sizes are clear inside in [Duct Liner](cmd:takeoff.liner).

The takeoff list counts double wall, lined and aluminum duct and fittings on rows of their own, for example "Straight duct (aluminum, double wall)" or "Straight duct (lined 1", 24×12 clear inside)" at 26×14. The CSV adds a **Material** and a **Wall** column for each duct line. AlmostCAM gets a lined piece with its liner (1", say), and a double wall piece marked DOUBLE WALL: it cuts the outer shell, and a note says the inner liner is not in the items.

## A new duct that meets existing duct
On a renovation, new duct often joins duct that is already there. A cap at that end would be made and counted, and an open end shows as a problem. Pick the straight at that end and click **Meets Existing**, or right-click it and choose **Meets Existing Duct**. The end stays open, nothing is made for it, and the checks list it as a note: `SA-27 meets existing duct`.

A new branch that taps into the side of an existing main (the drawing's point of connection to existing) needs its tap. Set its **Start** or **End** to **Taps existing duct**, or right-click its end and choose **Make It Tap Existing Duct**. The list counts a "Tap on existing duct" at the branch's size, and the checks note it: `CD-3 taps existing duct`.

## A VAV box or a dual duct terminal
Pick a box. Change its **Tag** (its ducts keep it), its **CFM** and its **Inlet** (round, such as 10). A dual duct terminal takes a cold deck and a hot deck duct side by side: set **Dual duct** to **Yes**, then its **Hot deck inlet**. Its first inlet is its cold deck's. Drag the hot deck duct's end onto the second inlet, or set the duct's End to **Into** the box **(its hot deck)**. The checks want a duct on each deck, check each one's size against its own inlet, and the list counts a "Dual duct terminal" with both inlet sizes. A box with a hot deck duct on it cannot go back to one inlet until that duct is disconnected.

The hot deck goes on the side its duct comes in on, to the right or the left of the cold deck as the maker builds the box. A duct connected to one deck sets the side for the other, so it goes in straight without crossing over. Until each deck has its duct, **Hot deck side** sets it by hand: **Right of its cold deck** or **Left of its cold deck**, looking the way the air goes.

A box set on an existing main has no inlet duct of its own to make. Until a duct is on its inlet, **Inlet duct** says which: **To draw (no duct yet)**, and the checks say the box has no inlet duct; or **On existing duct**, and the checks only note it. A dual duct terminal has a **Cold deck duct** and a **Hot deck duct** row, one for each deck with no duct. AlmostTakeoff sets **On existing duct** when the drawing shows the box on an existing main.

## A duct that runs on to another sheet
A partial plan cuts ducts at its edge, and the rest of each one is on another sheet. A cap there would be made and counted, and an open end shows as a problem. Pick the straight at that end and click **Other Sheet**, or right-click it and choose **Runs On to Another Sheet**. Nothing is made at that end, and the checks list it as a note: `SA-5 continues off this sheet`.

## Rename a duct line
Type a new name in a duct line's **Line** row, such as SA-1, and press {{key:Enter}}. What hangs on it and what taps on it go with it. A name another line has is not taken. The engine corrections keep what the reading called it.

## A damper's mark
An accessory has a **Mark** row: its mark on the drawing, such as MD-4. The takeoff list counts it on a row of its own, such as "Motorized damper MD-4", and Send to AlmostCAM writes the mark with it. Typed, the reading's "check" on it goes. Type none to take the mark off.

## A diffuser's or a grille's own values
Pick a diffuser or grille.
- **Tag**: type a new tag, such as R-3. It is renamed, and the duct that drops to it goes with it.
- **Type**: the types on the air device schedule, or **None (not on the schedule)**. A type of another system than the duct feeding it is not taken.
- **Kind** (a supply type): **Diffuser** or **Grille or register**, for every device of that type. A type read as a diffuser that is really a duct-mounted supply grille can't go on a duct until it is a grille. The reading already makes a supply type a grille when its model is a sidewall register's (a 300-series FL, say) or its face is wide and low, such as 18x6.
- **CFM**: its air from the plan, such as 450. Type none to take it off.
- **Face** and **Neck**: typed, they are its own, such as a big return grille the schedule does not give. Type `type` to put its type's back.
- **Fed from** says the duct it is on.

## A fitting's own wall
An elbow, a transition or an offset has a **Wall** row of its own: **Its duct's** (it says which), **Single wall**, **Lined** or **Double wall**. Use it where a fitting is not made like the duct beside it, such as a single wall 45 between a double wall riser and a single wall main.

## Leave a line out of the takeoff
Some lines on a plan are not your shop's work, such as a boiler's flue and combustion air. Keep them in the takeoff, but out of what you count: pick the line and set **Takeoff** to **Left out (not ours)**. Pick several lines to set them all at once.

A line left out is drawn faded, and its row in the browser says **left out**. It is not in the takeoff list and it is not sent to AlmostCAM, and the CSV ends with a line naming it, such as `Left out of the takeoff: EA-2, OA-3`. A problem only about lines left out is not listed, and CHECK shows one note instead: `2 lines left out of the takeoff`. Set **Takeoff** back to **In the takeoff** to count it again.

Right-click a line's row in the browser for **Leave Out of the Takeoff** or **Put Back in the Takeoff**. Right-click a folder for **Leave All 3 Out of the Takeoff** (the number is how many lines are in it) or **Put All 3 Back in the Takeoff**.

## A system of its own
A duct line's **System** box lists the air systems, and also **Boiler flue**, **Boiler combustion air** and **Dryer vent**. A line given one of these keeps its words, and goes as the air system it is: a flue or a dryer vent as exhaust, combustion air as outside air. It gets a folder of its own in the browser, under its air system's, such as **Boiler flue (EA)**: show it, put it away or pick all of it from there. AlmostTakeoff tags a boiler's flue and combustion air this way when their labels say so (FLUE, CAI, COMBUSTION AIR). When they are not your work, leave them out of the takeoff.

## An offset in plan
A line that steps sideways and back onto its way, over a short slanted leg, is made one piece: an offset transition, as the shop makes it. Pick it and the panel says **OFFSET** (a transition, when its two sizes differ) with **Over**: how far its outlet is from its inlet, looking along the line, such as `30" to the left`.

**Type** switches it: **Transition (one piece)** is how it is made; **Two-way offset** (one size only) is AlmostCAM's offset; **Two elbows (the duct between them)** makes two elbows and a straight. **One piece (an offset transition)** in the Type of one of those elbows makes it one piece again, on a jog up to 60°. Up to how steep and how long a jog is made one piece by itself is in [Takeoff Standards](help:cad-guide-takeoff-standards). A jog stays two elbows when it is not rectangular, when something is on its slanted leg (an accessory, a branch's tap, an air device), when its elbows were given a type of their own, and on a runout.

The takeoff list counts it under Fittings as **Offset in plan** (or **Offset transition**), with how far over it goes, such as `24×12, 30" over`. AlmostCAM gets it as its rectangular transition, the outlet over across the width.

## A riser on a corner
Where a line turns and changes height in the same spot, the shop makes two elbows: one off the run into a riser, one out of the riser into the next leg. TAKEOFF builds it that way when the change of height has no room in the next leg, or when the offset there is as steep as it goes. It does this for round duct, square duct, and a rectangular duct whose next leg is the same duct turned on its side round a square corner; other rectangular duct keeps its elbow in plan and an offset. Pick it and the panel says **RISER ON A CORNER**, how far **Up** or **Down** it goes, and **Height change**: **A riser on the corner (two elbows)**, or **An offset after the turn** (an elbow in plan and an offset after it). An elbow where a riser could go shows the same **Height change** row.

## A line's name follows its system
Change a duct line's **System** and it takes the new system's name: SA-27 made Return is RA-27 (the next free number when RA-27 is taken). What hangs on it follows, and a message says `SA-27 is RA-27 now`. The engine corrections still list it as SA-27 made Return.

## A unit
Pick a unit. Change its **Kind**, its **Size** (length x width x height in inches, such as 48x24x12, the schedule's dimensions) and its **CFM**. The length runs between its two ends, where ducts go on it. **Rotate** turns it in plan where it is, such as a fan coil lying the wrong way; the duct ends on it go round with it. **Duct** draws duct from a free end of it. **Delete** takes it out; the ducts on it are left open.

Every unit has these rows, also one the takeoff stands over its risers or under its tee downs. What you type on it stays. When a unit's schedule was not read, type its CFM and size from the schedule: the checks then stop saying it is not on the schedules.

- A rooftop unit with nothing rising to it, and a condensing unit, stand outdoors on a pad where they are drawn. A condensing unit has no duct and no air system in the list.
- A unit under its tee downs stands on the floor under them.
- A tall unit that low ducts come into stands on the floor, not through it.

A rectangular duct on a fan or an air handler gets a flex connector where it leaves the unit, the way drawings call for flexible connections at fans (Takeoff Standards turns this on or off for every one). Pick the duct line: its **Flex connector** row says **Yes, at** the unit, or **No** to leave that one out (a line on a fan at both ends has **Flex conn. start** and **Flex conn. end**). Clicking the flex connector in the 3D view picks its line.

## Put a grille on a duct's end
Pick the straight at an open or capped end and click **Grille on End**, or right-click it and choose **Grille on End**. A list opens with the air device schedule's types for that duct's system (not the open-ended duct tag). Pick one. A new air device of that type goes on the end, with the next free tag (A-3, D-5). A sidewall type, or a grille of no type, stands on the duct's end; any other type drops down to the ceiling under it. Switch it with **On Duct End** or **Drop to Ceiling**. With no schedule type for that system, the list offers a grille of no type, its neck the duct's size.

**Add Accessory** also offers **Grille on End** at the bottom of its list when you click the straight at a free end.

## On Duct End, Drop to Ceiling
Pick an air device a duct's end drops to.
- **On Duct End** stands it up on the duct's very end, facing out of the duct: a sidewall grille or register.
- **Drop to Ceiling** puts it back in the ceiling, the duct turning down to it.

A sidewall grille or register (its schedule line says "sidewall", "S/W" or "duct mount", or gives a 300-series or 270-series model number ending in F, FL or FS) goes on the duct's end by itself.

## Rotate an air device
Pick a diffuser or grille and click **Rotate**. It turns where it is: its face and neck turn, it does not move. A grille's rectangular neck on a drop is already turned so its long side lies across the duct's end, unless you turned it by hand. A grille standing on a duct's end does not turn.

## Where a tap leaves its duct
Pick a tap, or the collar where a branch meets its main. Its **Leaves** row says which face of the main it leaves: **Side of the duct**, **Top of the duct** or **Bottom of the duct**. Pick another and the tap moves to that face. The branch's heights follow: off the top it rides above the main, off the bottom it hangs below it. A tap off the top or bottom is drawn as a collar on that face, then a turn into the branch. The material list says which face it is on.

A tap that leaves the top or bottom also shows an **Angle Round** row: the degrees round the main where the tap leaves it. On a round main 0 is the top, 90 the left looking along the run, 180 the bottom and 270 the right, and any angle between works. An angle within about 17° of a side is a side tap. Clear the box to put it back on the side. On a rectangular main a tap has only a top, a bottom and its sides, so only 0 and 180 are taken and any other angle is refused: "An angle round the duct is for round duct: a rectangular duct has a top, a bottom and its sides".

A shoe tap on a top or bottom face leans 45° toward its branch. A round collar can go on the top of a rectangular main.

When the drawing did not say whether a branch leaves the top or the bottom of its main (a branch that elbows up or down into the main with no UP or DN in its label), AlmostTakeoff guessed. PROPERTIES says "Guessed: the plan does not say whether SA-2 leaves the top or the bottom of SA-1. Pick Leaves to settle it." CHECK lists it as a warning: "SA-2 taps the bottom of SA-1 (guessed)". Set **Leaves** when you know, and the guess is cleared.

## A vertical offset on round duct
A round duct line that has a vertical offset (the )( the drawing shows) has two more rows in PROPERTIES, on the line and on the straight it is on:
- **Offset rise**: the rise in feet and inches, such as 1'-6". Blank means the drawing gave none: the offset is built at one duct diameter and CHECK lists it ("has a vertical offset with no rise given").
- **Offset direction**: **Up** or **Down**.

Type a rise and the heights are worked out again with it, and the CHECK warning goes away. It is one Undo step and is kept when you save and open the takeoff. With more than one offset on a line the rows are numbered.

Pick a straight of a round duct and click **Add Vertical Offset**, then click where it goes. **Remove Vertical Offset** takes one off. A line with its heights set by hand has to be handed back first (**AlmostCAD Sets Heights**).

## Make It a Tee, Make It a Tap
- Pick a tap, or the branch's whole line, and click **Make It a Tee**. The main is cut at the tap and a tee put in.
- Pick a tee and click **Make It a Tap**. The duct that runs straight through becomes one line again, and the branch is a tap on it.

## Flex Back and Take Runout Off
Pick a diffuser or grille.
- **Flex Back** shows when its flex was taken off. It puts the flex back on its runout.
- **Take Runout Off** takes the runout and the flex off the branch. The device is left unfed.

## Put a grille on a duct
A register or a grille can sit on the duct itself, with no runout and no flex: a return grille in the ceiling right under its duct, or a register on an exposed duct. A diffuser can too: it goes right under the duct on its collar, as an exposed duct's duct mounted diffusers do.
1. Pick the grille and click **Put on Duct** (it is also on the right-click menu).
2. Click the duct where the grille goes. It moves under the duct there, its neck up into it.

Whatever fed it before lets it go. A duct that dropped to it is left with an open end, so you can see it and fix it. The duct must be of the grille's own system, except that a return grille on an exhaust or transfer duct takes the duct's system (an exhaust fan's grille is often a return grille on the schedule). A diffuser on a duct stays under it (it does not stand on a duct's side); to feed one by flex instead, use **Flex**. To put in a new grille on a duct, use [Air Device](cmd:takeoff.airDevice) and click on the duct.

A grille on a duct is in the ceiling under the duct. A sidewall grille or register drawn beside a duct stands on that side of the duct right away, facing out (its type reads as a sidewall one). Any other grille drawn beside a duct can stand on its side too:
- **On Duct Side** stands it on the side of the duct it was drawn on, facing out. A grille drawn right on the duct's line goes on the left of the way the duct runs.
- **Other Side** turns it to the duct's other side.
- **Under the Duct** puts it back in the ceiling.

A register AlmostTakeoff found drawn on a duct's side (a small box against one of its walls) comes in already standing on that side. A grille on a duct's side stays on that side when you join its duct to another or run the duct into a box from its far end.

The material list counts each grille or diffuser on a duct with a tap collar of its neck size, and Send to AlmostCAM sends the collar (a spin-in collar for a round neck, a tap for a rectangular one) as the device's own piece.

## A grille in a wall
A relief or transfer grille in a wall opening has no duct. Pick the grille and set **Mounting** to **In a wall, no duct**, or **In a wall, with a fire damper** when the drawing shows a fire damper (FD) at it. It stands in the wall just under the ceiling. Use **Rotate** to face it the right way. It is not a problem that no duct goes to it, and the material list counts its fire damper under Accessories, by the grille's neck size. Set its **Neck** to the opening the drawing shows (a 12x10 sleeve, say): the damper is that size, and CHECK tells you when the opening is bigger than the grille type's neck. With no duct to take a system from, a grille in a wall has a **System** row: set it to **Transfer** for a grille that passes air from one room to another, and the list counts it as a transfer grille. Set **Mounting** back to **Ducted** to feed it from a duct again.

A return or exhaust grille with no duct, where the air goes back through the ceiling plenum to the unit, is **Open to the plenum, no duct**. It sits in the ceiling with a short neck and nothing over it, and it is not a problem that no duct goes to it. A supply grille cannot be open to the plenum. A takeoff from a building model sets it on a return or exhaust grille that no duct reaches. Drag a duct's end onto the grille, or set **Mounting** to **Ducted**, and it is fed from a duct again.

## Heights
**Bottom** and **Top** are above the floor. Type one and the piece takes a height by hand. See [Heights](help:cad-guide-takeoff-heights).

## SCOPE
The SCOPE section holds the six tags AlmostCAM gets with each item: Drawing, Floor, System, Change order, User 1 and User 2. Click its title to fold it open.
1. Pick the item, or several.
2. Type a tag in a box. With several picked, what you type goes on all of them. A box shows "varies" where they differ.
3. Press {{key:Enter}}. Empty the box to take the tag off.
A gray value is what the item takes from the job, such as the sheet it was read from.

A duct line's System is in the main part of the panel. You can pick Supply, Return, Exhaust, Outside air or Transfer, or type the shop's own name for the system.
