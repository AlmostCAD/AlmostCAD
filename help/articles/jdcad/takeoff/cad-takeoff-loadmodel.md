---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.loadModel]
keywords: [load model, revit width height diameter, other trades, architect model, structural model, plumbing model, electrical model, fire protection model, ifc, revit, rvt, coordination, see-through, link model, background model, steel, beams, revit duct size, duct at an angle, box only]
related: [cad-guide-takeoff-coordinate, cad-takeoff-clashcheck, cad-takeoff-modelplacement, cad-takeoff-ifc, cad-guide-takeoff-checks]
order: 112
---
# Load Model…

Brings in another trade's model, such as the architecture, the structure, the piping, the fire protection or the electrical, from an IFC (.ifc) or Revit (.rvt) file. It shows see-through over the takeoff, so you can see what the duct runs into, and [Clash Check…](cmd:takeoff.clashCheck) checks the duct against it.

## How to use it
1. Open a takeoff first.
2. Click {{ui:TAKEOFF › CHECK › COORDINATE › Load Model…}}. You can also right-click the takeoff's name at the top of the browser, or the browser's **Models** folder.
3. Pick the file. A message says "Reading" and the file's name while it reads. A big model takes a while, and you can keep working.
4. When it is in, a message gives the model's name and how many elements it has, by trade. From a Revit (.rvt) file it also says how many of its ducts are drawn at their Revit size, for example "; 8 of 9 ducts at their Revit size, 1 from its box only". The model shows in the 3D view and in the browser's **Models** folder.

## What you see
- Each trade has its own color, see-through: Structure, Architecture, Piping, Fire protection, Electrical, Mechanical and Other.
- In the browser, the **Models** folder has a row for each model, with how many elements it has. Open the row to see its trades. Each row has an eye: click it to hide or show that model or that trade. What is hidden is not checked.
- **Mechanical** starts hidden. It is usually another drawing of the duct itself, such as the engineer's model. Click its eye to show it when you want to compare.
- A building you opened in BUILDING is the first row, **Building:** and its name, with its own eye. It needs no loading. Load Model… is for the other trades.
- Double-click a model's row to fit it in the view.
- The model lands where [Model Placement…](cmd:takeoff.modelPlacement) says, the same placement [Export IFC…](cmd:takeoff.ifc) uses. If it does not line up with the takeoff, set the placement.
- You can load several models, one for each trade.

## The model's right-click
| Item | What it does |
| --- | --- |
| Hide / Show | Hides or shows the whole model |
| Fit | Fits the model in the view |
| Reload… | Reads the file again, after the other trade sends a new one. If the file is not where it was (or in the web version), it asks for the file. |
| Model Placement… | Opens **MODEL PLACEMENT** |
| Clash Check… | Opens **CLASH CHECK** |
| Remove Model | Takes the model out of the takeoff. Undo brings it back. |

Loading, removing, hiding and showing are each one step in Undo.

## What comes in
- Every element with a shape: beams, columns, slabs, walls, ceilings, pipes, conduit and cable tray, sprinklers, lights, equipment, and another drawing of the duct.
- Openings cut in walls and slabs stay open, so a duct through a sleeve or a shaft is no clash.
- Spaces, openings, grids and notes are left out.
- A shape it cannot read exactly comes in simpler, often as a box. The message says how many.

## Good to know
- The model's file is not saved in the design (models are often very big). On the desktop, the design remembers where the file is and reads it again when you open the design. If the file has moved, the model's row says "not open": use **Reload…** to find it.
- In the web version, the design remembers the model but not its file. Its row says "not open" until you pick the file again, with Load Model… or the row's **Reload…**: the model comes back in its own row, as it was.
- Loading a file of the same name again reads it again in place of the one already in.
- A Revit (.rvt) file is read without Revit, the way [Open Takeoff…](cmd:takeoff.openTakeoff) reads one: Revit 2023 to 2025 files read best. The Revit reader keeps many shapes, ducts and duct fittings among them, as the boxes Revit keeps for them, square to the building. Its ducts are drawn at their real size: between their connectors where the file places them, at the size that fills Revit's box along that line, round, flat oval or rectangular as Revit says. So a duct at an angle is checked as itself, not as the bigger box round it. Where the file has the numbers Revit saved for a duct, the duct is drawn at Revit's own Width and Height (a round duct its Diameter); which saved number is which is learned from the ducts put back together from their connectors. A duct whose file places neither of its connectors, and gives no length or size for it, stays its box, and the message counts it "from its box only". Duct fittings stay boxes.
- A file in which nothing has a shape to show gives "(file): nothing in it has a shape to show", and nothing is loaded.
- "Load Model reads IFC (.ifc) or Revit (.rvt) models" means the file is another kind.

## With AI control
An AI app connected through AI control can load a model by its path (on the desktop), show and hide its trades, and run the clash check. For a Revit (.rvt) model it is also told how many ducts are drawn at their Revit size, how many from their box only and how many took Revit's own size. See [AI control](help:suite-ai-control).

## Where it is
{{ui:TAKEOFF › CHECK › COORDINATE}}

{{show:takeoff.loadModel}}
