---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.props]
keywords: [properties panel, size box, edit size, fitting properties, type of elbow, scope tags]
related: [cad-guide-takeoff-properties, cad-guide-takeoff-pick]
order: 200
---
# Properties

Shows the PROPERTIES panel for what is picked. It lists what the piece is and lets you change it.

## How to use it
1. Pick a fitting, a duct line, a box, a unit or an air device. The panel opens by itself when you pick.
2. If you closed it, click **Properties** to bring it back.
3. Change a value, then press {{key:Enter}}. One change is one step in Undo.

If nothing is picked, the message is "Pick a fitting or a duct line to see its properties".

## Tips
- Press {{key:Esc}} in a box to put the old value back.
- A box that turns red did not take what you typed.
- The panel is different for each piece. See [The PROPERTIES panel](help:cad-guide-takeoff-properties) for every piece.
- The panel has buttons for Move, Rotate, Disconnect, Delete and more, so you do not need the ribbon.

## Where it is
{{ui:TAKEOFF › MODIFY › EDIT}} (in the menu) · bottom of the right-click list

{{show:takeoff.props}}
