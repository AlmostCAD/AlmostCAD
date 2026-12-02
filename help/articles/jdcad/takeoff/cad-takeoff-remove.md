---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.remove]
keywords: [close takeoff, clear takeoff, unload, get rid of takeoff, start over with a new takeoff]
related: [cad-takeoff-opentakeoff, cad-guide-takeoff-open]
order: 20
---
# Remove Takeoff…

Takes the takeoff and its sheet out of this design, and the other trades' models loaded into it.

## How to use it
1. Click **Remove Takeoff…**.
2. The window "Remove takeoff" asks: "Take the takeoff and its sheet out of this design? (Undo brings them back.)" When models are loaded ([Load Model…](cmd:takeoff.loadModel)), it asks: "Take the takeoff, its sheet and the models loaded in out of this design? (Undo brings them back.)"
3. Click **Remove Takeoff** to go on, or **Cancel**.

## Tips
- Undo brings the takeoff and its sheet back, and the models.
- It only works while a takeoff is open. Otherwise the button is grayed out.
- The takeoff is only taken out of this design. The .json file on disk is not touched.
- Want to keep your edits? Use [Save Takeoff…](cmd:takeoff.save) first.

## Where it is
{{ui:TAKEOFF › SHEETS › TAKEOFF}} · also in the right-click list of the takeoff's name in the browser

{{show:takeoff.remove}}
