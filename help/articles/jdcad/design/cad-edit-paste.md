---
program: jdcad
area: DESIGN
kind: command
commands: [edit.paste]
keywords: [paste, ctrl v, clipboard, linked copy, linked component, instance, occurrence, copies that change together, paste component, paste from another design]
related: [cad-edit-copy, cad-edit-pastenew, cad-guide-linked-copies, cad-guide-copy-paste, cad-move]
order: 47
---
# Paste

Paste puts what you copied into the design that is open. A component you copied in this same design comes in as a
linked copy: the two are the same part, so a change to one changes both. Bodies, or anything copied in another design,
come in the way [Paste New](cmd:edit.pastenew) brings them: as a separate copy. Move/Copy then opens so you can put it
where it goes.

## How to use it
1. Copy a component with [Copy](cmd:edit.copy).
2. To paste into a component, activate it, or right-click it in the browser and click **Paste**.
3. Press {{key:Ctrl+V}}. Right-clicking the design's name in the browser and clicking **Paste** puts it at the top level.
4. Move/Copy opens with the copy picked. Drag it or type the distances and click **OK**. Press {{key:Esc}} to leave it
   on top of the one you copied.

## Linked copies
- The copy shows in the browser with the same name and the next number: Bracket:2, Bracket:3. The one you copied is
  Bracket:1. A link mark next to a copy says which component it shows.
- A change made on any of them changes all of them: a hole, a fillet, a new body, a part moved inside it.
- Each one has its own place. Move one with Move/Copy or drag it, and the others stay where they are.
- Each one has its own eye, Ground and joints.
- Renaming one renames them all. An appearance put on a body of one shows on all of them.
- The parts list counts them: two linked brackets are a quantity of 2.

## Tips
- A linked copy cannot go inside the component it copies, or inside another linked copy.
- To delete a linked copy, right-click it and click **Delete Component**. If you delete Bracket:1, its copies stay and
  keep working.
- Unfold and Refold a copy's sheet metal part in the original, and joint a component inside a copy in the original:
  every copy follows.
- To get a copy you can change by itself, use [Paste New](cmd:edit.pastenew).
- Paste is one undo step. {{key:Ctrl+Z}} takes it back.

## Where it is
Right-click the design's name or a component in the browser · the right-click menu on the canvas · key {{key:Ctrl+V}}
