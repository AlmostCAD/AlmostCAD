---
program: jdcad
area: DESIGN
kind: guide
commands: [edit.copy, edit.paste, edit.pastenew]
keywords: [linked copies, linked components, copies that change together, instances, occurrences, same part many times, repeat a part, change one change all, bracket copies, hanger copies]
related: [cad-edit-paste, cad-edit-pastenew, cad-guide-components, cad-move]
order: 11
---
# Copies that change together

This guide shows how to use one part many times in a design, so a change to it shows on every copy. Use it for parts
you repeat: brackets, hangers, clips, a door that is used twice.

## Make the part a component
1. Model the part inside a component. Activate the component first, so every step goes in it.
2. If the part is already made, right-click its body and click **Create Components from Bodies**.

## Make the copies
1. Right-click the component in the browser and click **Copy**, or pick it and press {{key:Ctrl+C}}.
2. Press {{key:Ctrl+V}}. The copy comes in on top of the first one as Bracket:2, and Move/Copy opens.
3. Drag it where it goes, or type the distances, and click **OK**.
4. Press {{key:Ctrl+V}} again for Bracket:3, and so on.

## Change them
- Change any one of them, the way you would change any part: add a hole, a fillet, a flange. Every copy gets it.
- Double-click a step in the timeline to change it. Every copy follows.
- Move each copy on its own with Move/Copy, by dragging it, or with a joint.
- One step can change several copies at once, like a hole cut through a row of them, when it does the same thing on
  each. If it would do something different on two of them, you get a message and nothing changes: change one copy at a
  time.
- A cut that splits a copy in two makes the new piece a body of the part, so every copy gets both pieces.

## Good to know
- Each copy has its own eye and Ground, so you can hide or fix one without the others.
- Renaming one renames all of them. The parts list counts them as one part with its quantity.
- Delete a copy with **Delete Component**. Deleting Bracket:1 leaves the copies working.
- For a copy that should go its own way, use [Paste New](cmd:edit.pastenew) ({{key:Ctrl+Shift+V}}) instead.
