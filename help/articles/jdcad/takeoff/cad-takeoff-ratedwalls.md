---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.ratedWalls]
keywords: [rated walls, fire rating, FireRating, fire wall, smoke barrier, damper, model walls, list of walls, edit wall, delete wall]
related: [cad-takeoff-markwall, cad-takeoff-loadmodel, cad-guide-takeoff-checks, cad-guide-takeoff-standards]
order: 115
---
# Rated Walls…

Lists the fire-rated walls the check looks at, and how many ducts go through each without its damper.

## How to use it
1. Click **Rated Walls…** (TAKEOFF › CHECK › COORDINATE, in the menu). The **RATED WALLS** window opens.
2. The table shows each wall: its name, **Where** (a model's name, or "marked by hand"), its **Rating**, **Needs** (Fire damper, Smoke damper or Combination fire / smoke damper) and **Through it with no damper**.
3. Pick a wall you marked and click **Edit Wall…** to change its rating, kind, thickness or heights, or **Delete Wall** to take it out. Each is one step in Undo.

## Where the walls come from
- **Walls you marked** with [Mark Rated Wall…](cmd:takeoff.markWall).
- **Walls in a loaded model** whose FireRating says a rating (the IFC property FireRating, on the wall or on its wall type). "None", "0" and "n/a" mean not rated. A rating in hours or minutes is read as that long. Any other text is rated with the rating not given, a warning. A wall named a smoke barrier needs a smoke damper.
- Hiding a trade in the Models folder does not stop its rated walls being checked.
- A model's wall is cut for its doors and sleeves, but the check uses the whole wall, because a duct goes through its sleeve.
- A Revit (.rvt) model's walls come in with a rating only when the Revit reader found one on the wall's type. If a model has walls and none is rated, the window says so. The rating of a Revit wall has not been checked against a real model here: verify it on your own file.

## Settings
Preferences › Takeoff Standards › Rated walls: **Walls rated at least** (0 = every rated wall; a wall with no rating given always counts), **Damper may sit from the wall** (0 = in the wall's thickness) and the thickness of a wall marked by hand. They ship as neutral numbers to verify; set them for your jurisdiction.

## Where it is
{{ui:TAKEOFF › CHECK › COORDINATE}}

{{show:takeoff.ratedWalls}}
