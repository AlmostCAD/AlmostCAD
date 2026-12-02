---
program: jdcad
area: DESIGN
kind: guide
commands: [edit.copy, edit.paste, edit.pastenew]
keywords: [copy between designs, reuse a part, bring a part into another design, copy component, ctrl c ctrl v, library part, paste new]
related: [cad-edit-copy, cad-edit-paste, cad-edit-pastenew, cad-guide-linked-copies, cad-move, cad-guide-components]
order: 10
---
# Copy a part into another design

This guide shows how to bring a part you already modeled into another design, with its sketches and parameters, so
you can still change it there.

## Copy it
1. Open the design that has the part.
2. Click the part, or right-click its component in the browser.
3. Press {{key:Ctrl+C}} (or click **Copy** in the right-click menu).

## Paste it into the other design
1. Open the other design with File › Open, or start one with File › New.
2. If the part should go in a component, activate that component.
3. Press {{key:Ctrl+V}}.
4. Move/Copy opens on the part. Drag it into place, or type the distances, and click **OK**. {{key:Esc}} leaves it
   where it was in the first design.

## Change it
- The part's steps are at the end of the timeline. Double-click one to edit it.
- Its parameters are in Change Parameters. If this design already had a user parameter of the same name with
  another value, the part's one is called name_2.

## Good to know
- In another design, {{key:Ctrl+V}} brings a separate copy. In the same design, {{key:Ctrl+V}} on a component makes a
  linked copy that changes with the first one (see [Copies that change together](help:cad-guide-linked-copies)); use
  [Paste New](cmd:edit.pastenew), {{key:Ctrl+Shift+V}}, for a separate one.
- The part keeps its name, physical material and appearance.
- Hardware anchored to a copied body comes along.
- You can paste the same copy more than once. Each paste is a new part.
