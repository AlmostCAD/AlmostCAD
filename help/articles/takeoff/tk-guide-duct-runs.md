---
program: takeoff
area: REVIEW
kind: guide
commands: []
keywords: [runout, runout to diffuser, flex at diffuser, spin-in, round runout, neck size, own spin-in, tee at elbow, branch into corner, tee, label on its side, depth label, wall unit, tag beside box, unit tag no leader, indoor unit, dual duct box, vav leader, casing, cold deck, hot deck, hidden branch, branch under duct, flue, breeching, combustion air, cai, pipe past break, pipe label, tag bar, riser size, riser smaller than duct, duct down, DN, existing duct label, (E), existing ductwork left out, wrong scale, scale mislabeled, drawn at another scale, check scale, duct run, shoe tap, shoe, passing under, hidden duct, sidewall grille, duct sizes, supply return exhaust, system, check duct, size carried, run list, length, centerline, change size, wrong system, false duct, unit outline, rooftop unit, air handler, condensing unit, size tag, leader, arrowhead, existing ductwork, duct pen, pipe size, piping, pipe drawn double, dashed line, room tag box, tag box, close call, device tag letters, fan coil, unit box, meets existing duct, taps existing duct, existing main, box on existing main, inlet on existing duct, renovation, dashed pipe, dash, turns into unit, dehumidifier, aluminum, double wall, lined duct, material, SA-AL, DW, liner, liner lines, louver, louver box, condensing units on a pad, refrigerant lines, return fan, inline fan, exhaust fan, system from riser, section view, view title as big as scale line, s-bend, radius offset]
related: [tk-guide-review, tk-edit, tk-guide-layers, tk-guide-send, cad-guide-takeoff-open]
order: 30
---
# Duct runs and what "to check" means

A duct run is a stretch of duct the engine followed on a plan view. It has a system, one or more sizes, a length, and two ends. Open **Duct runs** under **Found on the plans** to see them.

## The list
| Column | What it holds |
| --- | --- |
| Run | Its name |
| Sys | SA supply, RA return, EA exhaust, OA outside air, TA transfer |
| Size | Its sizes along it, for example 12×10 > 10×8 |
| Length | Its length in feet and inches |
| To | What it ends on: a tap on another run, a VAV box inlet or outlet, a grille, the duct turning up or down, an end cap, or an open end |
| Sheet | The sheet and view |

Pick a run. Its centerline is drawn on the sheet. The card also shows the From end.

## How runs and sizes are found
A duct is read as two lines drawn the duct's width apart, in the line weight the drawing uses for ductwork. That is the heaviest line weight that draws a good part of the plan. Ductwork drawn in a lighter weight, such as existing ductwork on many renovation sheets, is usually not read as runs. A run whose size tags all say (E), such as 14x8 EA (E), is existing too, even drawn in the new duct's weight: it is left out, the takeoff's notes count them, and a new duct off it taps existing duct (End **Taps existing duct** in AlmostCAD TAKEOFF). An existing duct with no tag of its own still comes in: delete it in TAKEOFF.

A size tag goes to the duct its leader points at, when the duct is drawn as wide as one side of the size. The leader can end in a dot or an arrowhead. A tag with no leader goes to a duct beside it that is drawn that wide. A pipe size such as 3/4" is not a duct size. A duct drawn as wide as the tag's second number only (a neck drawn on its side) takes the tag only when the tag is written on it or its leader ends on it: a 20"x7" written beside a new 8" duct, inside an existing 20" duct, is not the 8" duct's size.

## A view drawn at another scale than its title says
The size tags also check the view's scale. When the ducts the tags point at are all drawn, for example, twice as wide as their sizes at the scale under the view's title, the view is read at the scale they are drawn at instead. A roof plan titled 1/8" = 1'-0" whose 14" duct is drawn 28" wide is read at 1/4" = 1'-0", so its lengths are not doubled. The view's name in **Which Plan View** says "drawn at 1/4" = 1'-0", titled 1/8" = 1'-0"", the takeoff gets the scale it was read at, and the takeoff's notes say so. Check the sheet's scale against a dimension you know. Two tags or more must agree, and none at the title's scale.

## What a duct is made of
The words right after a size and its system say what the duct is made of. For example 24X12 SA-AL is aluminum, 20X20 SA-AL-DW is aluminum and double wall, and 12x10 SA LINED is lined. AL, ALUM or ALUMINUM is aluminum, SS or STAINLESS is stainless, GALV is galvanized, DW is double wall, and LINED is lined. A lined duct drawn with its liner, a thinner line just inside both walls at the same distance from each, is read as one duct its outside size; the liner's lines are not a duct of their own. Only the words right after the size count: a note's "SS MESH SCREEN" further on is not the duct's. The run's card shows it under **Made of**, for example "Aluminum; double wall (piece 1 of 2)". A piece with no tag of its own takes the wall of the tagged piece it runs on from, at the same size. AlmostCAD TAKEOFF gets the material as the line's and the wall as each straight's.

## Runouts to diffusers, the way the shop builds them
A runout to a diffuser goes to AlmostCAD the way the shop drawings build it:
- It is round, the diffuser's neck size from the air device schedule (6" or 8" round), when it is drawn that wide. That holds for a runout passing under a main to the diffuser beneath too.
- It comes off its main on a spin-in, with its volume damper when the drawing or the notes call for one.
- The round pipe stops about 2 ft short of the diffuser's middle, and flex covers the rest. The pipe always keeps at least a 2 ft stick past the main's wall, so a diffuser close to its main gets less flex.
- Every diffuser has its own spin-in. A diffuser right beside a main, with no runout of its own drawn, comes off the main itself, never off the next diffuser's runout.
- A 45° elbow drawn on a runout's end, with its flex into the diffuser, is the runout's end. It is not read as an open-ended duct.

## Offsets
A duct that jogs over between two lengths of the same size, in line, is one run through the jog, with an offset in it. A jog up to one and a half widths over can be drawn as a few angled pieces. A jog up to three widths over is read when it is drawn as two radius elbows back to back, in many short straight pieces.

An offset can have a transition in it: the duct on the far side of the jog is another width. It is still one run through the jog, and the angled piece takes the size it ends at.

## Shoe taps and ducts passing under
Where a branch meets a main, the engine looks at how the drawing joins them.
- A short angled line from the branch's wall out to the main's wall is a shoe. The branch taps the main there. A rectangular branch's tap goes out as **Rect shoe tap (45° entry)**, a round one as **Shoe tap**. The shoe's line starts where the branch's wall stops: a slanted stroke of a damper's or riser's box that only touches a wall running on is no shoe.
- Two branches meeting a main from both sides at one spot, with a shoe at either one, are two taps. They are never read as one duct passing the main.
- A duct whose walls go on across another duct, drawn thin, dashed or with short lines across them there, passes under it: one duct, not two taps. The duct on top is drawn solid.
- A runout that stops at a main's wall, with its walls going on dashed inside the main, passes under it to the air device beneath. It feeds that device, straight on or round the hidden elbow the dashes show, and does not tap the main.
- Where a narrower duct is drawn on the same line as a wider one, with the wider one's ends facing each other on either side of it, the wider duct runs on under the narrower one.
- A branch that runs into the corner of its main's elbow, straight on from one of the elbow's legs, meets it in a tee, not a tap. The main is cut at the corner: the leg in line with the branch keeps the main's name and the other leg becomes a run of its own, named with a b (RA-2 and RA-2b). Taps and dampers on the main stay with the leg they are on.
- A branch that leaves its main's side hidden under a duct running along over it, then turns off that duct to its box, taps the main round its elbow. Its outer wall is drawn on beside the duct over it, to the main's wall. It does not tap the duct it runs under.
- A grille whose schedule line says it is a sidewall one (for example "sidewall", "S/W" or a model ending in FL), drawn at the end of a duct, sits on the duct's end with no drop.

## Pants, bullhead tees, laterals and 45° taps
Some branches have no tap collar. The engine reads what the drawing shows and sends the fitting the shop makes.
- **Pants or Y.** A duct that splits into two legs, one leaning off each way (12° to 75° from the duct's line), is one pants or Y fitting, of the duct's shape: pants for rectangular, a Y branch for round or oval. Each leg is no wider than the duct. The second leg is a run of its own, named with a b after the first's name (SA-2 and SA-2b).
- **Bullhead tee.** A duct that ends square in the middle of the side of a duct of the same shape that is no wider than it, with that duct running on both ways, is a tee: the duct that ends feeds the other both ways. The duct it meets is cut there into two runs. A tap collar on the side of a narrower duct is not a tap.
- **Round lateral.** A round branch that enters a round main at an angle (15° to 60° off the main's line, leaning one way) with no shoe drawn is a round lateral. The main is cut at the branch.
- **45° shoe tap.** The same angled entry into a rectangular main, a rectangular or round branch, is a 45° shoe tap, opening the way the branch leans.

## Reducing elbows
A turn of 20° to 100° where the two legs are different sizes, in the same shape, is one reducing elbow, not an elbow and a separate transition. A round duct gets a reducing gored elbow, an oval duct a reducing oval elbow. The two turns of an offset are not read this way. A change of shape at a corner is a transition.

## Which duct is on top
Where two ducts cross on the plan and each runs on well past the other, the engine looks at how the drawing shows which is on top.
- The duct drawn solid right across is on top. The one under has its walls broken there.
- A duct drawn hidden, with its walls fine or dashed inside the other's, is under it.
- A bottom of duct note (BOD) or a top of duct note (TOD) close beside each duct gives its height. When the two ducts' bottoms are at least 1" apart, the higher one is on top.
- Both ducts drawn solid right through each other says nothing.

The order goes to AlmostCAD with the takeoff. When AlmostCAD works out the heights, the duct on top stays up and the other drops under it, as the drawing shows. See [Heights](help:cad-guide-takeoff-heights).

Where the drawing does not say, the smaller duct goes under the bigger one, as before. The message after reading says how many places there are, and the smaller duct's run is marked to check. Its card says "crosses another duct: the drawing does not say which is on top (it goes under the bigger one unless set)".

## Vertical offsets on round duct
A vertical offset is drawn on round duct as two short arcs across the duct, bulging toward each other like )(. It is read on round duct only. An UP or DN (DOWN) note beside it says which way. The drawing never gives the rise, so:
- The run is marked to check, with a note such as "a vertical offset up: the drawing does not give the rise - to check".
- AlmostCAD builds the offset with a rise of one duct diameter, going down when the drawing does not say, and lists it for you to check against the drawing.

To set the rise yourself, open the takeoff in AlmostCAD TAKEOFF and pick the duct line (or the straight the offset is on). Its PROPERTIES panel has two rows:
- **Offset rise**: type the rise in feet and inches, such as 1'-6". Blank means the drawing did not give it, and the offset stays at one duct diameter and stays marked to check.
- **Offset direction**: **Up** or **Down**.

A rise you set is used as typed, and the check warning for that offset goes away. Each change is one Undo step and is saved with the takeoff. If a line has more than one offset, the rows are numbered (Offset rise 1, Offset rise 2).

To add an offset to a round duct, pick a straight and click **Add Vertical Offset** in PROPERTIES, then click where it goes. To take one off, pick the line or the straight and click **Remove Vertical Offset**. The heights are worked out again each time. A line whose heights you set by hand has to be handed back first (**AlmostCAD Sets Heights**). AI control can do the same.

## Ends that turn up or down
A box at a duct's end with a slash (return or exhaust) or an X (supply) is the duct turning there. Drawn solid, it turns up: a riser. Drawn dashed, or in short strokes with gaps, it turns down: a drop. A round duct's end with an X across its round reads the same way. The box can be as deep along the duct as the duct is: a 24"x10" duct turning down is often drawn 24" across and 10" along. It can also be a smaller closed box on the duct's end, such as a 14"x16" riser off a 28"x8" duct: the riser goes to AlmostCAD with that size of its own. When the size label at the turn says UP or DN (for example 24"x10" EA DN), that says which way it turns, whatever the box looks like. So does the riser's own label beside the box, its leader ending on the box (for example 12"x14" EA DN on a roof plan whose duct is labelled 14"x12" EA).

## Notes at a duct's end
A keynote or drawing note at a duct's end says where the duct goes. A note such as "12"x24" S/A DUCT UP TO RTU-1 ON ROOF" makes that end a riser up to RTU-1. The note's number can be in a hexagon or in a circle, under a KEYNOTES, KEYED NOTES, SHEET NOTES, DRAWING NOTES or PLAN NOTES heading.
- With a leader, the note goes to the end the leader points at.
- With no leader, it goes to the nearest end beside its number, a duct of the system the note names first (S/A supply, R/A return). An end that meets existing duct, or that another note went to, is left as it is.
- A note that is not at an end goes on the duct it is beside, as the run's note.
- A note about piping, such as "RS, RL PIPING UP TO ...", is not put on a duct.
- Check each riser a note made in AlmostCAD: a riser box drawn on its own can be read as a short duct, and the note then lands on it.

## Why a run is "to check"
A run is marked ! when the engine was not sure of it. The card says why. For example, a size was carried from a neighbor, or the duct was drawn without a size label.

## Fix a run
1. Pick the run and press {{key:F2}}.
2. **System**: pick SA, RA, EA, OA or TA.
3. **Sizes**: type one size for the whole run, or one for each change along it. Use 12x10, 10Ø or 24x12 FO. Write changes with a ">" between them: 12x10 > 10x8.
4. Click **Save**.

If you type the wrong number of sizes, the message tells you how many the run has.

## Units drawn as boxes
An air handler, a rooftop unit or a condensing unit is often drawn as a box in the same pen as the duct. Its two sides can look like a wide duct. Some boxes are left out of the runs: a box with no duct size that has the unit's tag inside it, such as RTU-1, AHU-1 or ACCU-1. So are the lines of a pad or curb drawn around it. Condensing units (ACCU, ACU, CU, CCU or ODU) set side by side on one pad can read as one long box across them all, 8 to 30 ft long and 12" or wider: it is left out when there is one such unit's tag within 3 ft of it, or a leader ending within 1 ft of it, for each 8 ft of it.

Such a box goes to AlmostCAD as a unit, as big as its schedule says when the schedule gives a size, else as big as it is drawn, and lying the way it is drawn.

A unit's size comes from the schedule first: a column for its casing, its dimensions or its unit size, written as 36 x 20 x 12, or separate length, width and height columns. Each must be between 2" and 600", and the card says when a cell is not dimensions. Only a unit with no size on its schedule is measured off the plan. A unit drawn as boxes inside boxes, such as a roof fan drawn as two or three squares, is measured whole: the box is grown out through the rectangles that close round it, each within a few inches of the last, and the outermost is its casing. A fan drawn between flexible connectors is measured without them: the flex is not part of its length. A unit drawn a few degrees (up to 4°) off a line of the sheet is set square to the sheet. A unit drawn at 45° stays at 45°. A duct that ends on the box ends on the unit. A fan coil (FCU) takes its ducts on its long sides.

A unit's tag can also be written beside its box, with no leader, such as a mini split's wall unit with its tag under it. The box is that unit when:
- the tag is within 3 ft of the box;
- the tag names a unit set in the space, such as a fan coil (FCU), a unit heater, a split system's indoor unit, an air handler, an energy recovery unit, or an inline fan (a tag such as VF-1, IF-1, SF-1, RF-1, CF-1 or TF-1). An inline fan's own box beside its tag is the fan, and its ducts run to it. An exhaust fan (EF) up on the roof keeps its older reading, by its tag and ducts. A rooftop unit's tag beside a box does not count: what the plan draws by it is its ducts;
- the box is closed at both ends, with no size of its own, 1 1/2 ft to 8 ft long, at least 12" wide, and no longer than four times its width.

The box, and the short lines drawn on it, are left out of the runs. Its ducts end on it. A long closed box that nothing joins, such as a unit ventilator along a wall, is left out of the runs too, and takes a unit's tag written beside it the same way. The takeoff's notes name the units found this way.

A duct that stops just past a unit's corner, with the unit beside its way (no more than 2 ft to one side, no further on than the duct is wide), turns into the unit there, such as a dehumidifier's ducts drawn with only the outside of the elbow into its side. It ends on the unit. A duct whose other end is on that unit already is left as it is.

A duct whose end points straight at a unit's box no more than 2 ft away runs to the unit, such as the ducts on both sides of an inline return fan with the transitions drawn only as tapered lines.

## VAV and dual duct boxes
- A box's tag with a leader puts the box where the leader ends, also when the leader bends off the tag's bar.
- Some drawings show a box's controls as small closed boxes, in the same pen as the duct, hung on the side of the casing and sharing its wall: 1 ft to about 2 ft 8 in long along the casing and about 3 1/2" to 9 1/2" deep. When the tag's leader ends on one, or the tag is written within 7 ft of one, that box sets where the VAV box is, in its casing.
- A box faces along its casing. In AlmostCAD TAKEOFF it is set square to its ducts, not at an angle, when it is drawn within 20° of their way.
- A box's casing size comes from the VAV schedule first (its casing or dimensions column). A box with none is measured off the plan, with its hatched reheat coil, when that gives a believable box (12" to 8 ft long, 6" to 5 ft wide, and no narrower than its inlet), else the catalog's casing for its inlet is used.
- A box's casing is no smaller than its inlet. A dual duct box's casing is about as big as its two inlets side by side, or bigger.
- The boxes drawn on a casing are not ducts. Ducts that face a casing's long side join the box there.
- A dual duct box with one duct at it: the duct is its discharge, unless it is round or labelled with its deck (CD or HD). Then it is an inlet.

## Where new duct meets existing duct
On a renovation, new duct often joins duct that is already there, drawn in a lighter weight. Where two lighter lines carry on from a new duct's end, one each side of it and about a duct's width apart, the new duct meets existing duct there. That end goes to AlmostCAD as meeting existing duct: nothing is made for it, and it is not a problem to fix.

A new branch often comes off the side of an existing main that runs across its end. Where two solid lighter black lines run across a new duct's end, square to it, 4" or more apart and no more than twice the duct's width and a foot apart, with the end between them or no more than 4" short of the nearer one, the new duct taps existing duct there. The nearer line must run across the duct's whole width and past both sides. Gray lines (the walls, casework, the ceiling grid) and fine lines (leaders, dimensions) do not count, and a capped end stays capped. That end goes to AlmostCAD as **Taps existing duct**: its tap collar is made, on the existing duct.

A VAV box whose casing ends on existing duct the same way, across its end or carrying on from it, is set on existing mains. Each inlet with no duct of its own goes to AlmostCAD as on existing duct, a dual duct box's cold and hot deck alike. AlmostCAD notes it instead of saying the box has no inlet duct.

## Pipes and tag boxes drawn like duct
Some double lines are drawn in the same pen as the duct but are not duct. A double line with no duct size of its own is left out of the runs when:
- A pipe label is written on it or just beside it, or a leader points from one to it. A pipe label is a size with a pipe service, such as 3/4" HWR, 1 1/2" CHWS or 2" HWS; a fraction of an inch alone, such as 3/4"; or a pipe service alone from a short list, such as HWR, CHWS or RL. CW, HW or GAS alone is not enough.
- One of its two lines is dashed and the other is solid. That is usually two pipes drawn side by side, such as a supply and its return.
- It is a small box closed at both ends, no longer than 5 ft and no wider than 30", with a short room number or tag inside, such as K2, KT3 or 214 (7 characters at most). A unit's or a VAV box's tag inside a box does not count.
- A pipe's service is written on its two lines just past the double line's end, within 4 ft, such as DTR.
- It is the same pipe on past a break, or round a turn, from a double line left out for its pipe label: the same width, on its line or turning off its end. Not from one left out only for its dashed line.
- It is made with a labelled duct's wall and a line beyond it, into a "duct" more than a quarter wider than the labelled one.
- It is narrower than 10", its two lines neither start nor end together, and no line runs across it anywhere: lines side by side, such as refrigerant lines from a condensing unit each turning on its own. A duct's walls end together, or a line runs across it.
- It lies wholly inside a wider duct, along it: that duct's own inner lines, such as its liner.
- It is narrower than 12" and a louver note's leader ends on it: the louver drawn as a thin box at the wall. The plenum behind it is the duct.
- A note naming a pipe points at it, such as RS/RL UP TO LEVEL 2, REFRIGERANT PIPING or 1" CD.
- It is a small box, 8" wide or less and 3 ft long or less, that an instrument's tag points at, such as AFMS-1, T-4, SD or D-3-1.
- It is no longer than one dash of a dashed line, across from another line, and the dashed line carries on past it both ways with the same gap on each side. That is a dashed pipe's dash, not a duct: a duct's wall is one line along it.

A tag's bar drawn in the duct's pen, such as the line under a unit's tag or the line between a tag and its CFM, is not a duct's wall.

A double line with a duct size on it is never left out this way. With layers on, the lines left out show under **Piping and other lines** or **Tags and labels**, not under **Not read as a run**.

## A boiler's flue and combustion air
A size whose label says FLUE or BREECHING is a boiler's flue, read as exhaust. CAI, C.A.I. or COMBUSTION AIR is its combustion air, read as outside air. The run is tagged with what it is: in AlmostCAD TAKEOFF its line's System is Boiler flue or Boiler combustion air, in a folder of its own, so you can leave it out of the takeoff there when it is not your work.

## How the system is found
A run takes its system from the first of these it has:
1. Its own size tag, when the tag names the system, such as 12x10 RA.
2. A VAV box: a box's inlet or outlet is supply.
3. The main it branches off, up the chain of taps to the first run whose own size tag names the system, or a VAV box.
4. The air device at its end, by the air device schedule. When the schedule has no line for the device's tag, the tag's letters say: S supply, R return, E exhaust, T transfer, as in S3 or RG-1.
5. A vote of the air devices on all the runs tapped together with it, and of the systems carried along them. A device with a schedule line or tag letters counts twice as much as a symbol. A run on its own has no vote.
6. A system carried along the joined ducts from a run with its own size tag.
7. Its device's symbol: an X is supply, one diagonal is return.
8. With nothing at all, it is supply.

When that vote is split nearly evenly between two systems (the second has three quarters of the first's votes or more), it does not decide. The run is to check, and the card says its tree's system is a close call.

One more case: a run that is supply only weakly (by default, from a neighbor, from a symbol or from a small vote) takes the system of a return, exhaust or transfer grille counted from its tag, when the grille is within 2 1/2 ft of one of the run's plain open or capped ends, or within 3 ft of a small box with a slash at its end (a grille drawn like a riser). The run's note then names the grille; its card shows it when the run is to check.

A run whose system is weak in that way (by default, from a neighbor, from a symbol or from a small vote) can also take it from:
- the label of the riser at its end, such as 26" x 24" RA UP;
- a louver at its end, by the louver's note (the tip of the note's leader, or the note itself, within 3 ft of the run's end): a plain or intake louver makes it outside air, a relief or exhaust louver exhaust;
- an inline fan it ends on: the air of the run on the fan's other side, since a fan does not change the air. An air handler does;
- a fan it ends at, or whose tag is within 3 ft of its end: an exhaust fan (EF) makes it exhaust, a return fan (RF) return, a supply fan (SF) supply.
When this changes its system, its note says where the system came from. Runs that branch off it with nothing of their own follow it.

## Take a false duct out
Edit the run and tick **Leave it out of the takeoff (not really there, or not new work)**. It is not sent. A run that tapped into it now ends open, with a note such as "taps into SA-2, left out".

## Tips
- Tag sizes read along a run by OCR that were not certain also put the run to check. See [OCR on scanned sheets](help:tk-guide-ocr).
- Turn on layers to see which lines were read as duct. See [Layers](help:tk-guide-layers).
- After you send a takeoff to AlmostCAD you can fix the duct further there. See [Opening a takeoff](help:cad-guide-takeoff-open).
- What you fix here is sent on. [Send it](help:tk-guide-send).
