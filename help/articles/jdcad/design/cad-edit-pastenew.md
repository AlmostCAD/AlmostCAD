---
program: jdcad
area: DESIGN
kind: command
commands: [edit.pastenew]
keywords: [paste new, separate copy, independent copy, unlinked copy, ctrl shift v, paste from another design, copy with its steps]
related: [cad-edit-copy, cad-edit-paste, cad-guide-copy-paste, cad-move]
order: 48
---
# Paste New

Paste New puts what you copied at the end of the timeline as steps of its own: a separate copy you can change without
changing the one you copied. It works in the same design or in another one. Move/Copy then opens so you can put it
where it goes.

## How to use it
1. Copy bodies or components with [Copy](cmd:edit.copy).
2. Open the design to paste into, or stay in the same one.
3. To paste into a component, activate it, or right-click it in the browser and click **Paste New**.
4. Press {{key:Ctrl+Shift+V}}. Right-clicking the design's name in the browser and clicking **Paste New** puts it at
   the top level.
5. Move/Copy opens with the pasted part picked. Drag it or type the distances and click **OK**. Press {{key:Esc}} to
   leave it where it came in.

## What you get
- The steps, named in this design's numbering (Sketch4, Extrude5 ...).
- Parameters: each model parameter gets a new name here. A user parameter with the same name and value is shared. One
  with the same name and another value comes in as name_2.
- A copy of a linked copy comes in where that copy stood.
- In the same design you get the part as it is when you paste: a hole cut or a name changed since you copied it comes
  along. In another design you get it as it was when you copied it.
- A change made on one of its linked copies was made where that copy stood, so its steps cannot make it again. In the
  same design such a part comes in as it stands, as one **Move/Copy** step with Create Copy, without the steps that
  made it, and a message says so. In another design those changes are left out, and the message says how many.
- Paste New and the extra **Remove** or **Move** steps it may add are one undo step. {{key:Ctrl+Z}} takes it back.

## Tips
- If a pasted step cannot be built here, AlmostCAD says so and the timeline marks it. Move/Copy does not open.
- {{key:Ctrl+Shift+V}} is AlmostCAD's own key for Paste New.

## Where it is
Right-click the design's name or a component in the browser · the right-click menu on the canvas · key
{{key:Ctrl+Shift+V}}
