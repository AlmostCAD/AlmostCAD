---
program: jdcad
area: TAKEOFF
kind: troubleshoot
commands: []
keywords: [takeoff not working, nothing built, cannot send, wrong heights, duct missing, error, message, grayed out, why, problem]
related: [cad-guide-takeoff-open, cad-guide-takeoff-build, cad-guide-takeoff-checks, cad-guide-takeoff-send, cad-guide-takeoff-heights, cad-guide-takeoff-connectors]
order: 900
---
# TAKEOFF: when something goes wrong

Find the message or the symptom, then follow the fix.

## Messages
| You see | What it means | What to do |
| --- | --- | --- |
| "Open a takeoff first (SHEETS > Open Takeoff)" | No takeoff is open. | Click [Open Takeoff…](cmd:takeoff.openTakeoff). |
| "Nothing built yet: build the takeoff first (BUILD > Build All)" | Send needs built duct. | Click [Build All](cmd:takeoff.all), then Send. |
| "Nothing to cut: no duct built" | Only boxes or devices are built. | Build the duct, then Send. |
| "AlmostCAM did not take it" | AlmostCAM did not answer. | Save the job when asked. In AlmostCAM, FILE > IMPORT. |
| "Nothing built yet" (list) | The list is empty. | Build All, then export. |
| "Pick what to move first" | Nothing is picked. | Pick a piece. |
| "Copy takes whole duct lines: Tab picks a whole line" | A single piece was picked. | Press {{key:Tab}} over it. |
| "Click on a straight duct" | Split, Add Branch or Add Accessory needs a straight. | Click a straight. |
| "Click a diffuser or a grille" | Flex starts at a device. | Pick a diffuser or grille. |
| "That is not connected to anything" | Disconnect had nothing to part. | Nothing to do. |
| "A tee joins its ducts: delete it, or make it a tap, to part them" | A tee cannot be disconnected. | Delete it, or **Make It a Tap**. |
| "R-1's end is connected: drag it onto something else, or Disconnect it to draw on from it" | You clicked a connected end. | [Disconnect](cmd:takeoff.disconnect) it first. |
| "A tee stays where its ducts meet" | Tees do not move. | Move a duct on it, or make it a tap. |

## Symptoms
**The duct is in the wrong place on the sheet.** Line the sheet up again. See [Line Up the Sheet](help:cad-guide-takeoff-lineup).

**Nothing is built after I open the takeoff.** It plays by itself. Press {{key:Space}} if it is paused. See [Build](help:cad-guide-takeoff-build).

**The heights look wrong.** Set the ceiling and structure in [Heights…](cmd:takeoff.heights). A height typed by hand shows as "set by hand". Clear **Keep** in Heights… to release them. See [Heights](help:cad-guide-takeoff-heights).

**I cannot connect an end.** Drag it onto a duct, an open end, a box side or a device. Holding {{key:Alt}} only moves the end, so let it go. See [Connectors](help:cad-guide-takeoff-connectors).

**A branch has the wrong system.** Join it to its main. It takes the main's system. See [Two systems joining](help:cad-guide-takeoff-two-systems).

**Send is not there.** The web version has no AlmostCAM.

**Problems will not go away.** Fix what the list says, then press **Check Now**. See [Checks and problems](help:cad-guide-takeoff-checks).
