---
program: jdcad
area: TAKEOFF
kind: guide
commands: [takeoff.standards]
keywords: [air speed, fpm, velocity limits, hangers, hanger spacing, trapeze, strut, threaded rod, smallest rod, duct sizing, friction rate, equal friction, undersized, oversized, transition angle, elbow radius, joint length, clearance, ceiling height, flex length, clash tolerance, takeoff preferences, defaults, smacna, flex connector, flexible connection, canvas connector, vibration isolation, fan connection, offset in plan, jog, one piece offset, liner, liner thickness, clear inside, lined duct size]
related: [cad-takeoff-standards, cad-guide-takeoff-hangers, cad-guide-takeoff-checks, cad-guide-takeoff-heights, cad-ref-takeoff-fittings, suite-preferences]
order: 150
---
# Takeoff Standards

Takeoff Standards are the numbers the takeoff is built and checked with. Open them from {{ui:TAKEOFF › SETTINGS › STANDARDS}}.

> Warning: The starting numbers are design guidance and typical catalog sizes. They are not your shop's numbers. Check each one against your jobs before you rely on it.

## Change a number
1. Click [Takeoff Standards…](cmd:takeoff.standards). **PREFERENCES** opens on the Takeoff Standards page.
2. Click in a row. The empty box shows the standard, for example "2500 fpm (standard)".
3. Type your number. Type sizes the usual way: 2, 1/2 or 5 ft.
4. Click **OK**.
5. To go back to the standard, empty the box.

The longest flex is in feet when you type no unit.

## Checks the takeoff runs
Each has a check box. Clear one to stop that check.
| Check | What it looks at |
| --- | --- |
| Connections | Open ends, taps that miss, boxes and diffusers not fed |
| Fits the ceiling | Under the structure, over the ceiling |
| Duct lines crashing | Two separate duct lines in one place |
| Clear of other trades | Once another trade's model is loaded and shown: duct that hits what is shown of it, or comes within the clearance ([Clash Check…](cmd:takeoff.clashCheck)) |
| Air flow adds up | Boxes against their diffusers, air speed, duct sizing |
| Counts vs schedules | Boxes, air devices, rooms |
| Hangers | Spacing, sizes past your hanger tables, rods through other duct |
| Make-up air | A zone's make-up air against its exhaust (CHECK > AIR > Make-Up Air) |
| Rated walls | A duct through a rated wall with no damper (CHECK > COORDINATE > Rated Walls) |

If all are cleared, the CHECKS list says "Every check is turned off (SETTINGS > Takeoff Standards)".

## Air speed (fpm, highest)
The highest speed a duct is checked against, by where it sits. Above it, the check gives a warning. The rows are Supply ahead of boxes, Supply after boxes, Return, Exhaust, Outside air and Runouts to diffusers.

## Duct sizing (inches of water lost per 100 ft)
The design rate the duct sizing check holds mains and branches to, by equal friction (the ASHRAE duct design method): Supply ahead of boxes (0.2 standard), Supply after boxes (0.1), Return, Exhaust and Outside air (0.08). **Undersized past the rate by** (100% standard) is how far over the rate a duct may lose before it is called undersized. **Oversized under this share of the rate** (0.1 standard) is how small a share counts as oversized, a note. Runouts to one air device and short lines into a box's inlet are not sized here: their neck or the box's inlet sizes them.

## Fittings
| Row | What it sets |
| --- | --- |
| Transition getting bigger, Transition getting smaller | The steepest side, in degrees off the duct |
| Radius elbow, rectangular (x width) | The radius of a radius elbow, times the width |
| Radius elbow, round (x diameter) | The same, times the diameter |
| Offset (going up or down) | The slope of an offset, in degrees |
| Offset in plan, one piece up to | A line stepping sideways and back is one piece (an offset transition) when its slanted leg is no steeper than this off the line's way (45° standard). Steeper: two elbows and a straight. |
| Offset in plan, one piece as long as | The same, when its slanted leg is no longer than this along the line (96" standard). PROPERTIES **Type** changes one. |
| Straight duct between joints | How long the lengths are. A takeoff that gives its own length keeps it. Not less than 12". |
| Volume damper (along the duct) | Its length |
| Fire damper sleeve | Its length |
| Straight with an access door | Its length |
| Straight with a splitter | Its length |
| Flex connector at a fan | Its length (6" standard): the fabric and the metal bands each side |
| A flex connector where a duct meets a fan or an air handler | On: every rectangular duct end on a fan, an air handler, a rooftop or energy recovery unit or a fan coil gets a flex connector in the duct right where it leaves the unit, listed under Accessories. Not at a heater, a condensing unit or a gravity ventilator, and not on round duct. An end's own **Flex connector** row in PROPERTIES says otherwise for that end. |

The fittings drawn in the 3D view use these numbers too.

## Fitting losses (C, blank = calculated)
| Row | What it sets |
| --- | --- |
| Elbow, Size change, Run past a tee, Branch off a tee, Run past a tap, Branch off a tap | A loss coefficient C (times the velocity pressure) your shop uses for every fitting of that kind in [Pressure Drop](cmd:takeoff.pressure), instead of a calculated one. Blank (the standard) lets Pressure Drop calculate it. None is filled in for you. |

## Make-up air
| Row | What it sets |
| --- | --- |
| Make-up band, either way | How many cfm a zone's make-up air may differ from what it should be before [Make-Up Air](cmd:takeoff.makeup) warns (100 shipped, to verify) |

## Rated walls
| Row | What it sets |
| --- | --- |
| Walls rated at least (0: every one) | The smallest rating, in minutes, that needs a damper where a duct goes through (0 shipped, to verify: every rated wall; a wall with no rating given always counts) |
| Damper may sit from the wall | How far along the duct a damper may sit from the wall and still be the wall's (0 shipped, to verify: in the wall's thickness) |
| Wall marked by hand: thickness | How thick a wall is when you mark it with [Mark Rated Wall…](cmd:takeoff.markWall) and give no thickness (6" shipped, to verify) |

## Duct liner
| Row | What it sets |
| --- | --- |
| Liner (when the job says none) | How thick a lined duct's liner is (1" standard) when neither its line nor the job's [Duct Liner](cmd:takeoff.liner) gives one |
| Duct sizes on drawings are clear inside | On (standard): the sizes on the drawings are the air's, and a lined duct's sheet metal is bigger by its liner on every side - a 24x12 with a 1" liner is made 26x14. Off: the sizes are the sheet metal's. The job's Duct Liner says otherwise for one job. |
| Faced liner roughness, Spray-coated liner roughness | How rough the air side of a lined duct is, in mm (1.5 and 4.5 shipped, both to verify). Pressure Drop uses it for a lined duct when Fittings is on Formulas. The job's Duct Liner picks which face. |

## Room and limits
| Row | What it sets |
| --- | --- |
| Duct bottom over the ceiling | Room kept between the duct and the ceiling under it |
| Duct top under the structure | Room kept under the structure |
| Between two duct lines that cross | Room kept between two lines |
| Ceiling (no height given) | The ceiling height when the takeoff does not say |
| Ceiling to structure (no height given) | The space above the ceiling when the takeoff does not say |
| Duct over ceiling (no height given) | How far the duct bottom sits over the ceiling when no height is given |
| Box against its diffusers (%) | How far a box and its diffusers may differ before it is flagged |
| Longest flex | The longest flex run |
| Overlap left out under | Two lines overlapping by less than this are left out of the checks |
| Overlap that is a crash | At this overlap or more, it is a crash |

## Hangers
What your shop hangs duct with. Your [Hanger Tables…](cmd:takeoff.hangerTables) size each hanger; these are the choices the tables leave to the shop. [Lay Out Hangers](cmd:takeoff.layoutHangers) uses them.
| Row | What it sets |
| --- | --- |
| Rectangular and flat oval duct | A trapeze (two rods and a strut or angle under it, standard) or a pair of straps up its sides |
| Rectangular spacing | 10, 8, 5 or 4 ft (8 ft standard); your rectangular table needs a column for it |
| Round duct | A band and a rod (over 36": two rods on a trapeze, standard) or straps |
| Round spacing (12 ft at most) | 12 ft standard |
| Trapeze | The lightest strut that carries it (standard) or the lightest angle |
| Smallest rod | 1/4" (standard), 3/8" or 1/2" |
| Rods out from the duct (6" max) | 2" standard |
| Strut past each rod | 2" standard |
| Rod past the strut | 2" standard |
| Strap past the structure | 2" standard |
| Last hanger in from a free end | 12" standard (36" at most) |
| What holds a rod up | The word the takeoff list counts, one a rod: Upper attachment (standard), or your own, like Beam clamp |

A tighter spacing from the job's spec ([Read Spec…](cmd:takeoff.readSpec)) wins. See [Hangers](help:cad-guide-takeoff-hangers).

## Tips
- The same numbers go to AlmostCAM with the fittings.
- Ceiling and structure heights for one takeoff are set in [Heights…](help:cad-guide-takeoff-heights).
