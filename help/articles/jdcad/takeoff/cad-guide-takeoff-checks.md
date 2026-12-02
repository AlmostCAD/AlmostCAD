---
program: jdcad
area: TAKEOFF
kind: guide
commands: [takeoff.check, takeoff.next, takeoff.tags]
keywords: [problems, errors, warnings, qa, hangers, hanger spacing, rod through duct, open end, not fed, clash, crash, ceiling, fpm, cfm, duct sizing, undersized, oversized, friction, equal friction, schedule mismatch, what to check, fix problems, find mistakes, neck too small, duct bigger than grille, grille neck, transition to grille]
related: [cad-takeoff-check, cad-takeoff-next, cad-takeoff-tags, cad-guide-takeoff-standards, cad-guide-takeoff-heights, cad-guide-takeoff-pick]
order: 40
---
# Find and fix problems

The checks look at what is built and tell you what the engine may have got wrong. You go to each one, fix it, and the problem goes away.

## What the panel counts
The panel shows "N problems · N to check · N notes".
- A **problem** is something that cannot be built as read.
- **To check** is something to look at.
- A **note** is worth knowing. Notes are things like "R-2 continues off this sheet".

## The nine checks
| Check | What it finds |
| --- | --- |
| Connections | Open ends, taps that miss their main, boxes and diffusers not fed |
| Fits the ceiling | Duct below the ceiling or up into the structure |
| Duct lines crashing | Two separate duct lines in one place |
| Clear of other trades | Once another trade's model is loaded and shown: duct that hits what is shown of it, or comes within the clearance ([Clash Check…](cmd:takeoff.clashCheck)) |
| Air flow adds up | A box against its diffusers, air speed, duct sizing |
| Counts vs schedules | Boxes, air devices and rooms against the schedules |
| Hangers | Once the takeoff has hangers: the spacing, an elbow or branch with no hanger near, hangers past your hanger tables or off their duct, rods through other duct |
| Make-up air | Once you have made zones in [Make-Up Air…](cmd:takeoff.makeup): a zone whose make-up air is outside the band round its exhaust, or exhaust with no make-up air |
| Rated walls | A duct that goes through a fire-rated wall (a loaded model's, or one you marked with [Mark Rated Wall…](cmd:takeoff.markWall)) with no damper of the wall's kind in its line at the wall; the row has an **Add Fire Damper** button |

## Steps
1. Click **Build All**. Some checks wait until everything is built, because a duct may end on something that has not come in yet.
2. Click **Check Now**. The panel opens on the **Problems** list.
3. Click **Next Problem**. The view flies to the first one and the list picks it. The sentence under the list says what is wrong.
4. Fix it. See the table below.
5. The checks run again after every edit. When the problem is fixed, it leaves the list.
6. Click **Next Problem** again. It goes round to the first one after the last.

The list also shows each check that passed with a check mark, for example "Every duct end, tap and runout connects".

## What to do about each problem
| What it says | What to do |
| --- | --- |
| R-2: open end | It ends in the air. Drag its end onto a duct or a box, or [Extend](cmd:takeoff.extend) it, or pick the straight at that end and click **Cap End**, or **Grille on End** when a grille goes there. When it joins existing duct, click **Meets Existing**. When it runs on past the edge of a partial plan, click **Other Sheet**. |
| R-2 meets existing duct | A note, not a problem: the new duct joins existing duct there. |
| R-2 continues off this sheet | A note, not a problem: the duct runs on to another sheet there, and nothing is made at that end. |
| 2 lines left out of the takeoff | A note, not a problem: lines set to **Left out (not ours)** in PROPERTIES, such as a boiler's flue. A problem only about lines left out is not listed. See [Properties](help:cad-guide-takeoff-properties). |
| R-2 misses R-1 | A branch is not on its main. Drag its end onto the main. See [Connectors](help:cad-guide-takeoff-connectors). |
| D-1 is not fed | No flex reaches the diffuser. Use [Flex](cmd:takeoff.flex). If you took the flex off, use Flex Back. |
| D-1 is fed twice | A duct's end drops to the diffuser and a runout from another duct feeds it too. Take one of them off: pick the runout or the flex and delete it, or disconnect the duct's end. |
| D-1 is not connected | A grille has no collar and no drop to it. Drag the end of a duct onto it. That makes a drop (a sidewall grille sits on the duct's end). A return grille with no duct, where the air goes back through the ceiling, is not a problem: set its **Mounting** to **Open to the plenum, no duct** in PROPERTIES. |
| VAV-1 has no inlet duct / no branch | Draw or drag duct to the box's inlet or discharge. A dual duct terminal says which deck has no duct: "has no cold deck inlet" or "has no hot deck inlet". |
| VAV-1's inlet is on existing duct | A note, not a problem: the drawing shows the box on an existing main, so its inlet duct is not in this takeoff. A dual duct terminal says which deck: "cold deck inlet" or "hot deck inlet". Once you draw an inlet duct to the box, the note goes away. If the box's inlet is new duct after all, set its **Inlet duct** to **To draw** in PROPERTIES. |
| R-3 is 12x10, VAV-1's inlet is 8" | The inlet duct should match the box. Resize it or add a transition. A duct of another shape or size that runs right into the box gets its square-to-round (or reducer) by itself, and this does not show. |
| hangs below the ceiling / runs into the structure | Work out heights again, or set Bottom and Top in PROPERTIES. See [Heights](help:cad-guide-takeoff-heights). |
| R-1 crashes into R-2 | Two lines are in one place. Move one up, down or over. "Is tight against" is a smaller overlap. |
| SA-1 16×12 hits W12X26 (beam) | The duct runs into another trade's model, shown in its color. The line under it says how far in. Go over, under or around, or accept it if it is fine as it is. See [Clash Check…](cmd:takeoff.clashCheck). |
| R-1 12x10: N fpm | Too fast for the number in Takeoff Standards. Make the duct bigger, or check the cfm. |
| S-1 8×12: undersized for 1,250 cfm | Duct sizing: the duct loses far more pressure than the design rate in Takeoff Standards (twice it, as standard). The sentence under it names the size of the same depth that carries the air at the rate, for example 12×12. Check the size you took off against the drawing first: a misread size often shows up here. The takeoff never changes a size by itself. |
| S-6 16×10: oversized for 190 cfm | A note, not a problem: the duct loses only a small share of the design rate, so a smaller duct would carry its air. It is only said for a main or branch with two or more air devices on it, and never when its line runs on to another sheet or to existing duct. |
| VAV-1: diffusers add up to N cfm | The diffusers on the box do not add up to its cfm. A diffuser may be on another sheet, or missed. |
| VAV-1: no diffusers fed from it | No diffuser or grille gets the box's air. The note says where it stops: no duct leaves the box, or its discharge duct (ringed with the box) reaches no air device. Connect that duct's end. |
| ... is not on the VAV schedule, ... on the schedule but not on this sheet | The plan and the schedule disagree. Check the drawing. |
| G-1: 12x12 duct on a 12x6 neck | The duct drawn to the grille is bigger than its neck. The shop needs a transition onto it, or the grille is bigger than the schedule says: ask, then set the grille's **Neck** in PROPERTIES. "12x10 fire damper on a 12x6 neck" is the same for a grille in a wall: its opening is bigger than the grille. |
| a transition or offset "needs" more length | There is not enough duct there for it. Make the duct longer, or the fitting steeper. |
| 21'-10" between hangers on SA-1: 8'-0" at most | A gap over the spacing, often after a hanger was deleted or moved. Click **Lay Out Hangers** to lay that line out again (the ones placed by hand stay), or [Add Hanger](cmd:takeoff.addHanger). See [Hangers](help:cad-guide-takeoff-hangers). |
| SA-3 has no hangers | Often a line built after the hangers were laid out, or one whose hangers were all deleted. Click **Lay Out Hangers**. |
| SA-1: no hanger within 2 ft of an elbow | A hanger was moved or deleted near an elbow. "No hanger within 4 ft of the branch", "no hanger within 4 ft of its tee" and "more than 36 in. past its last hanger" are the same for a branch, a tee and a free end. Lay the line out again or add one. |
| H-4 on SA-1: ... | After the colon, why the hanger is past your hanger tables: a very big duct, a trapeze too long, or a load no listed rod or strut carries. Its size is not guessed. Have it sized by special analysis, or hang the duct closer. When it says "it is not on its duct any more", the duct was shortened or moved: move the hanger back, delete it, or lay out the hangers again. |
| The rod of H-4 (SA-1) runs through RA-2 | An error: the hanger's rod goes up through another duct. Move the hanger, widen the trapeze, or hang it from a trapeze over the other duct. |

## Problem tags
Click **Problem Tags** to show or hide the tags on the problems in the view. Turn them off when they are in the way.

## Tips
- To turn a check off, or change a limit, open [Takeoff Standards](help:cad-guide-takeoff-standards).
- If every check is off, the message is "Every check is turned off (SETTINGS > Takeoff Standards)".
- The ceiling check needs a ceiling or structure height. Set them in [Heights](help:cad-guide-takeoff-heights).
- A problem that the engine got wrong is also a correction to record. See [Fix a takeoff](help:cad-guide-takeoff-corrections).
