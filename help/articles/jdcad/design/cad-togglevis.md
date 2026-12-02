---
program: jdcad
area: DESIGN
kind: command
commands: [toggleVis]
keywords: [hide, show, hide body, show body, visibility, eye, V key, unhide]
related: [cad-guide-components, cad-guide-selecting]
order: 90
---
# Toggle Visibility

Toggle Visibility hides the bodies you picked, or shows them again if they were hidden.

## How to use it
1. Pick one or more bodies. Pick them in the canvas or in the browser.
2. Press {{key:V}}. You can also right-click and pick **Toggle Visibility** from the marking menu list.

If nothing is picked, AlmostCAD says "Select bodies to show/hide".

## Tips
- If you pick no bodies, [Export STEP](cmd:export.step) and [Export STL](cmd:export.stl) leave out hidden bodies.
- The eye in the browser does the same thing for a body or a component.
- To show only one body, right-click it and pick **Isolate**. **Show All** brings everything back.

## Where it is
Keyboard: {{key:V}}. Also the right-click marking menu.

{{show:toggleVis}}
