---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.airDevice]
keywords: [add diffuser, add grille, missing diffuser, place air device, air terminal, register, count, register on duct, grille on duct, sidewall register, exposed duct]
related: [cad-takeoff-flex, cad-guide-takeoff-duct-tab, cad-guide-takeoff-properties]
order: 231
---
# Air Device

Puts in a diffuser or grille the takeoff does not have.

## How to use it
1. Click **Air Device**.
2. Pick its **Type**. The list has the types on the air device schedule. **A grille of no type** shows a **System** row to pick its system.
3. Type its **CFM**, or leave it blank.
4. Click where it is in the ceiling. It goes in with the next free tag, such as K2-3. It is one step in Undo.
   Or click on a duct: a register or grille goes on the duct itself, the way an exposed duct's registers are, and the hint says which duct, such as "on SA-7". A diffuser stays in the ceiling.
5. The tool stays on for the next one. Click **OK** to end. **Cancel** takes back every one you put in.

## Tips
- One put in the ceiling is fed by nothing yet. Use [Flex](cmd:takeoff.flex), or draw a duct to it with [Duct](cmd:takeoff.duct).
- One put on a duct is fed by that duct. Its system is the duct's when it has no type; a type of another system is not put on it.
- Until it is fed, the checks say so.
- To put a grille on the end of a duct instead, pick the straight at that end and click **Grille on End**.

## Where it is
{{ui:TAKEOFF › DUCT › EQUIPMENT}} · right-click list with nothing picked

{{show:takeoff.airDevice}}
