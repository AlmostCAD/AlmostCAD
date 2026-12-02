---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.sheetShow]
keywords: [hide sheet, show sheet, hide pdf, underlay on off, turn off background]
related: [cad-takeoff-opensheet, cad-takeoff-lineup]
order: 50
---
# Sheet

Shows or hides the sheet under the takeoff.

## How to use it
1. Click **Sheet** in the SETTINGS tab (DISPLAY group), or in the menu of the SHEET group.
2. A tick shows in the menu when the sheet is showing.

## Tips
- You can also click the eye next to the sheet's name in the browser, under the takeoff's "Sheets" folder.
- Hide the sheet when you want to see only the duct you built. Show it again to compare against the drawing.
- It only works when a sheet is open. Open one with [Open Sheet…](cmd:takeoff.openSheet).
- Hiding the sheet does not remove it. [Remove Takeoff…](cmd:takeoff.remove) takes it out of the design along with the takeoff.

## Where it is
{{ui:TAKEOFF › SETTINGS › DISPLAY}} · also {{ui:TAKEOFF › SHEETS › SHEET}} (in the menu)

{{show:takeoff.sheetShow}}
