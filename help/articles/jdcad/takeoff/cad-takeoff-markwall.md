---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.markWall]
keywords: [rated wall, fire wall, fire rated, smoke barrier, fire damper, smoke damper, combination damper, wall, rating, hour rating, penetration, mark wall]
related: [cad-takeoff-ratedwalls, cad-guide-takeoff-checks, cad-takeoff-loadmodel, cad-guide-takeoff-standards, cad-takeoff-check]
order: 114
---
# Mark Rated Wall…

Marks a fire-rated wall on the sheet, so the checks find the duct that goes through it without a damper.

## How to use it
1. Build the takeoff (BUILD › Play, or All).
2. Click **Mark Rated Wall…**. The hint line asks for one end of the wall.
3. Click one end of the wall on the sheet, then the other end. The length shows as you move. The wall snaps to whole inches and to the sheet's horizontal and vertical. Hold Shift for any angle. Esc stops.
4. The **MARK RATED WALL** window opens. Type the **Rating** as the drawings give it: 1 HR, 1-1/2 HR, 90 min. Blank means rated with the rating not given. Pick the **Kind**: a fire wall (needs a fire damper), a smoke barrier (a smoke damper) or both (a combination fire / smoke damper). **Thickness (in)** blank takes the standard. **Bottom (in)** blank is the floor and **Top (in)** blank is the structure.
5. Click **OK**. It is one step in Undo.

## The cue
The wall you drag shows a red line with a Horizontal symbol when it is exactly level, and a green one with a Vertical symbol when it is exactly plumb, with a dashed line running on past the pointer. Its length and angle sit on a dimension and an arc as words. They are never saved or printed.

## What it does
A duct line that goes through the wall without a damper of its kind in the line at the wall is an error in CHECKS (**Rated walls**), for example "SA-3 20x12 crosses a 1 HR wall with no fire damper". A wall with no rating given is a warning instead. Pick the row and click **Add Fire Damper** (or **Add Smoke Damper**, **Add Combination Fire / Smoke Damper**): the damper goes into the line where it meets the wall, in one step. If the wall falls in an elbow or a transition there is nothing to add the damper to, and the row says so: "The wall is at an elbow: move the wall or the fitting so a straight crosses it" (or "at a transition"). If a damper is already there but is not the kind the wall needs, the row says "The damper at the wall is not the kind it needs: change its Type (PROPERTIES) to a ..." and names the kind.

The walls in a model you loaded with [Load Model…](cmd:takeoff.loadModel) count too, when the model gives them a FireRating. See [Rated Walls…](cmd:takeoff.ratedWalls).

## Good to know
- The walls you mark are listed in the browser's **Rated Walls** folder, one row each ("W1 · 2 HR · fire"). Double-click or right-click › **Edit…** to change one, right-click › **Delete** to remove it; each is one undo step. Each row has an eye that shows or hides the wall in the 3D view (a hidden wall is still checked). A wall from a loaded model stays under its model.
- The thickness and how far a damper may sit from the wall are the shop's: Preferences › Takeoff Standards › Rated walls. They ship as 6 in and 0 in, neutral numbers to verify.
- Nothing about a rated wall is guessed: only walls you mark, and walls a model rates, are checked.

## Where it is
{{ui:TAKEOFF › CHECK › COORDINATE}}

{{show:takeoff.markWall}}
