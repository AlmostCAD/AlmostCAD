---
program: jdcad
area: TAKEOFF
kind: guide
commands: [takeoff.layoutHangers, takeoff.addHanger, takeoff.hangersShow, takeoff.hangerSettings, takeoff.hangerTables]
keywords: [hangers, duct hangers, supports, duct supports, hang duct, trapeze, trapeze hanger, strut, unistrut, channel, angle iron, threaded rod, all thread, rod length, band, hanger band, strap, strap hanger, hanger spacing, how far apart, smacna hangers, hanger tables, enter hanger tables, hanger schedule, beam clamp, upper attachment, flex support, special analysis]
related: [cad-takeoff-hangertables, cad-takeoff-layouthangers, cad-takeoff-addhanger, cad-takeoff-hangersettings, cad-dw-hangersshow, cad-dw-hangerschedule, cad-guide-takeoff-checks, cad-guide-takeoff-standards]
order: 155
---
# Hangers

TAKEOFF hangs the duct for you. [Lay Out Hangers](cmd:takeoff.layoutHangers) puts hangers along every built duct line at your shop's spacing, sizes each one from your hanger tables and runs its rods up to the structure. The takeoff list counts them, and a shop drawing can show them and carry a hanger schedule.

AlmostCAD carries no hanger tables. Before the hanger tools work, type your shop's own tables (from your SMACNA book) into [Hanger Tables…](cmd:takeoff.hangerTables), or import a file of them. Until then Lay Out Hangers, Add Hanger and the hanger schedule say so and do nothing. Which hanger you use is set in [Hanger Settings…](cmd:takeoff.hangerSettings).

## Lay them out
0. Enter your tables once in [Hanger Tables…](cmd:takeoff.hangerTables).
1. Click **Build All**. Only built duct lines get hangers.
2. Click [Lay Out Hangers](cmd:takeoff.layoutHangers) in {{ui:TAKEOFF › MODIFY › HANGERS}}. To hang some lines only, pick a piece of each first.
3. A message says how many, for example "37 hangers on 8 duct lines".
4. The hangers show in the 3D view, and the **BROWSER** gets a **Hangers** row with their count.

## Where they go
- A hanger within 2 ft of each elbow, never on the elbow itself.
- A hanger within 4 ft of each branch, never right across from it.
- A hanger within 4 ft of a tee at a line's end.
- At a free end (a cap or an open end), the last hanger at most 36 in. from the end. It goes 12 in. in, unless you change that.
- A branch's start is held by its main, so the first gap on a branch is measured from the main.
- The rest go evenly, so no gap is more than the spacing.
- No hanger goes on an elbow, a tee, a tap collar, a damper or another accessory.

The spacing is 8 ft for rectangular and flat oval duct and 12 ft for round, unless you change it. When the job's spec gives a tighter spacing ([Read Spec…](cmd:takeoff.readSpec)), the spec's is used instead.

## What each hanger is
| Duct | Hanger |
| --- | --- |
| Rectangular or flat oval | A trapeze: two rods and a strut under the duct. Or a pair of straps up its sides, if your shop hangs it that way. |
| Round, up to 36" | A band around the duct and one rod. |
| Round, over 36" | A trapeze and two rods. |

- **Rods**: sized from your tables (rectangular, by half the duct's perimeter and the spacing; round, by the diameter), never smaller than your smallest rod. A rod is made bigger when its share of the load needs it.
- **Trapeze**: the lightest strut that carries the duct it holds, from your trapeze members and struts. With **Angle** picked, the lightest angle. Its rods stand 2" out from each side of the duct, and the strut runs 2" past each rod.
- **Load**: the duct it carries, half the way to the next hanger each side. The duct's weight comes from its gauge and your gauge weights, plus the insulation weight you entered. A duct with no gauge is weighed at the sheet weight you entered.
- **Rod length**: from the structure down to 2" under the strut, or down to the top of a round duct's band.

A hanger past your tables is marked as needing special analysis, and its size is not guessed. That covers a duct larger than your tables go, a load no listed member or rod carries, rods farther out from the duct than your limit, and a structure that is not above the duct.

## Look at one
Click a hanger in the 3D view. Zoom in first: a rod is thin. **PROPERTIES** shows what it is:

| Row | What it shows |
| --- | --- |
| Hanger | Its number, like H-4. The hangers are numbered along each line, in the order of the takeoff's lines. |
| Duct line, Duct | The line it hangs and the duct's size there |
| Trapeze, Band or Straps | The strut (its size and length), the band, or the straps |
| Rods | How many, their size and each one's length |
| Up to | The structure it hangs from |
| Carries | The load, in pounds of duct |
| Spacing | The spacing it was laid out to, and where that comes from: the shop's standard or the spec |
| Placed | By Lay Out Hangers, or by hand |

- Type in **Along the line** to move it along its duct. It is then placed by hand.
- **Delete** deletes it.
- **Lay Out Again** lays out its line's hangers again.

Pick several hangers to see how many and on which lines, with **Delete** and **Lay Out Again** for all of them.

## Hangers you place
- [Add Hanger](cmd:takeoff.addHanger) puts one where you click on a duct.
- A hanger you add or move is placed by hand. Lay Out Hangers keeps it where it is and spaces the others around it.

## When the duct changes
After you edit a duct line (stretch it, move it, add a branch), its hangers are laid out again by themselves. The ones you placed by hand stay. A line drawn after Lay Out Hangers has run on every line gets its hangers too.

## Show or hide them
- The eye on the **BROWSER**'s **Hangers** row hides or shows them. Right-click the row for **Lay Out Hangers**, **Hide** or **Show**, and **Hanger Settings…**.
- **Hangers** in the {{ui:TAKEOFF › MODIFY › HANGERS}} menu and the {{ui:TAKEOFF › SETTINGS › DISPLAY}} menu does the same.
- Hiding a system hides its hangers too.

## The checks
The **Hangers** check runs once the takeoff has hangers, laid out or added by hand. It flags:
- A gap over the spacing, for example "21'-10" between hangers on SA-1: 8'-0" at most".
- An elbow with no hanger within 2 ft, a branch or a tee with none within 4 ft, or a free end more than 36 in. past its last hanger.
- A built line with no hangers, for example "SA-3 has no hangers".
- A hanger past your tables.
- Hangers on the takeoff but no hanger tables entered yet.
- A rod that runs through another duct, and a hanger that is not on its duct any more (the duct was shortened or moved). Those are errors.

Most of them come with Lay Out Hangers as their fix. See [Find and fix problems](help:cad-guide-takeoff-checks).

## In the takeoff list
[Export Takeoff List…](cmd:takeoff.csv) adds a **Hangers** group to the totals: trapezes by member and length, hanger bands, hanger straps in feet, threaded rod in feet by size, one upper attachment a rod (or a strap), and the flex supports: one every 4 ft between a flex's ends. Under the totals comes a row for each hanger: where it is along its line, its duct, its rods and their lengths, its trapeze or straps, and its load.

## On a shop drawing
In DRAWING, [Show Hangers](cmd:dw.hangersShow) draws them on the duct plan, and [Hanger Schedule](cmd:dw.hangerSchedule) puts the schedule on the sheet.

## Tips
- Set the ceiling and structure first ([Heights…](cmd:takeoff.heights)). The rod lengths come from the structure.
- Lay Out Hangers is one step in Undo, and so is each move, add or delete.
- The hangers are kept with the takeoff when you save it.
