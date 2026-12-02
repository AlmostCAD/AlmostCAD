---
program: jdcad
area: DESIGN
kind: guide
commands: [component.new, toggleVis]
keywords: [assembly, subassembly, parts tree, activate, ground, isolate, move to component, create components from bodies, hide component, root, group, organize, component tree, drag and drop, drag into component, linked copy]
related: [cad-component-new, cad-anchor, cad-move, cad-togglevis, cad-guide-move-copy, cad-guide-joints, cad-guide-linked-copies]
order: 8
---
# Components

A component is a group of parts that move and hide together. Use components to organize a design into assemblies, like a frame, a door and a hinge.

## Make a component
1. Click [New Component](cmd:component.new).
2. Pick **Empty Component** to model inside, or **From Bodies** and pick the bodies to put in it.
3. Type a **Name**. Each name must be new, or AlmostCAD says "A component named X already exists".
4. Pick the **Parent**. The top level is the root.
5. Turn on **Activate** if you want to model inside it now, then click **OK**.

You can also do it from a body. Right-click the body and pick **Create Components from Bodies** to get one component for each, or **Move to Component...** to put it into one you already have.

## The active component
The active component is where new features go.
1. In the browser, click the radio button next to a component to activate it.
2. Click the radio on the **root** row to go back to the top level.
3. Right-click a component and pick **Activate Component** to do the same thing.

## The component menu
Right-click a component in the browser:
| Item | What it does |
| --- | --- |
| Activate Component | Makes it the one you model in. |
| New Component... | Makes one inside this one. |
| Move/Copy... | Moves or copies it. See [Move/Copy](cmd:move). |
| Copy | Keeps it to paste. See [Copy](cmd:edit.copy). |
| Paste, Paste New | Puts what you copied inside this component: a linked copy, or a separate one. Shown after a Copy. |
| Ground, Unground | Fixes it in place, or lets it move again. |
| Hide Component, Show Component | Turns it off or on in the canvas. |
| Isolate, Unisolate | Shows only this one, or brings the rest back. |
| Rename | Changes the name. |
| Properties | Shows its properties. A component's weight is figured as steel. |
| Appearance | Changes how it looks. |
| Delete Component | Removes it. AlmostCAD asks first. |

A grounded component cannot move. AlmostCAD says "<name> is grounded: unground it to move it".

## The body menu
Right-click a body: **Hide Body** or **Show Body**, **Isolate**, **Show All**, **Rename**, **Properties**, **Physical Material...**, **Create Components from Bodies**, **Move to Component...**, **Anchor To...**, **Release Anchor**, **Export STEP...** and **Delete Body**.

## Isolate and hide
1. Select a body or component and press {{key:V}} ([Toggle Visibility](cmd:toggleVis)), or click the eye in the browser.
2. To work on one part, right-click it and pick **Isolate**. **Show All** brings the rest back.

## Move to Component
1. Right-click the bodies and pick **Move to Component...**.
2. Pick the **Component** from the dropdown. The top level is on the list, too.
3. Click **OK**. Hardware anchored to the bodies goes with them.

## Drag and drop in the browser
1. Drag a body's row, or a component's row, onto a component's row. The row it would go into lights up.
2. Let go. It goes into that component and stays where it is in the canvas. Drop it on the design's name to put it at
   the top level.
3. Bodies or components you picked go along with the row you drag. Press {{key:Esc}} while dragging to let go of
   nothing.

A row with a dashed outline will not take it: a component cannot go inside itself, and a linked copy holds what its
component holds. AlmostCAD says why when you let go there.

## Linked copies
Copy a component and press {{key:Ctrl+V}} to get a linked copy: the same part at another place, numbered Bracket:2,
Bracket:3. A change to one changes all of them. See [Copies that change together](help:cad-guide-linked-copies).

## Join components
[Joint](cmd:joint) puts one component onto another and says how it may move: turn like a hinge, slide like a drawer, or stay put. See [Joining components so they move](help:cad-guide-joints).

> Tip: Name components after what they are in the shop, like "Frame", "Door" or "Hinge".
