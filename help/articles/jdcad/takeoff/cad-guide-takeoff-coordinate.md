---
program: jdcad
area: TAKEOFF
kind: guide
commands: [takeoff.loadModel, takeoff.clashCheck, takeoff.modelPlacement, takeoff.ifc, building.toTakeoff]
keywords: [coordination, clash check, other trades, architect model, structural model, mep coordination, clashes, beams in the way, sleeves, shafts]
related: [cad-building-totakeoff, cad-takeoff-loadmodel, cad-takeoff-clashcheck, cad-takeoff-modelplacement, cad-takeoff-ifc, cad-guide-takeoff-checks, cad-guide-takeoff-heights]
order: 162
---
# Check the duct against other trades' models

Before the duct is built, check it against the building and the other trades: the steel, the walls and ceilings, the pipes, the sprinklers and the lights. TAKEOFF shows their models see-through over the duct and lists every place the duct runs into something.

## The building
If you opened the architect's model in BUILDING ([Open Building Model…](cmd:building.open)), or drew a building there ([Draw a building](help:cad-guide-building-draw)), it is already in the **Models** folder as the first row, **Building:** and its name. It has its own eye, and its walls, doors, windows and ceilings count as architecture, its floors, roof, stairs, columns and beams as structure, the way Load Model sorts an IFC. Clash Check and Rated Walls see its walls, and a wall's fire rating counts as a rated wall, one you drew too (type it in the wall's Fire Rating box). You do not load it again.

[Use Rooms in Takeoff](cmd:building.toTakeoff) puts the building's rooms, with their real edges and ceiling heights, into the takeoff. See [Use Rooms in Takeoff](help:cad-building-totakeoff).

## Steps
1. **Get the models.** Ask each trade for an IFC file of their model. A Revit file (.rvt) works too.
2. **Load them.** Click [Load Model…](cmd:takeoff.loadModel) for each one. The building you opened in BUILDING needs no loading. Each trade shows in its own color, see-through.
3. **Line them up.** Models land on the takeoff by [Model Placement…](cmd:takeoff.modelPlacement). A takeoff opened from an IFC model is lined up from the start. A takeoff read off a PDF sheet needs its Move X and Move Y set once.
4. **Hide what you do not need.** In the browser's **Models** folder, click the eye of a model or a trade. What is hidden is not checked. Mechanical starts hidden, since it is usually another drawing of the duct itself.
5. **Check.** Click [Clash Check…](cmd:takeoff.clashCheck). Set a clearance if you want room around the duct, then click **Check**.
6. **Rated walls.** Walls of the model with a fire rating, and walls you mark with [Mark Rated Wall…](cmd:takeoff.markWall), must have a damper where a duct goes through. See [Rated Walls…](cmd:takeoff.ratedWalls).
7. **Fix them one by one.** Each clash is in CHECKS. Click one to go there: what the duct hits lights up red. Move the duct up, down or around ([Heights](help:cad-guide-takeoff-heights) and MODIFY's tools). The check runs again after every edit, so a clash you fixed leaves the list.
8. **Accept what is fine.** A clash that is fine as it is, such as a duct through a sleeve drawn as solid, can be accepted: pick it and click **Accept**. It stays as a note.
9. **Send it on.** [Export IFC…](cmd:takeoff.ifc) writes the duct as an IFC file, placed the same way, so it lands on the same models in any clash-check program.

## Good to know
- An overlap of 1/8" or less only touches, and is no clash.
- Openings cut in walls and slabs stay open, so a duct through a sleeve or a shaft is no clash.
- The design remembers each model's file on the desktop and reads it again when you open the design. The web version needs the file picked again each time (Load Model…, or the model's **Reload…**).
- Turn the check off in [Takeoff Standards](cmd:takeoff.standards): **Clear of other trades**.
