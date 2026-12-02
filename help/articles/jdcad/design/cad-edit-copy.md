---
program: jdcad
area: DESIGN
kind: command
commands: [edit.copy]
keywords: [copy, ctrl c, clipboard, copy body, copy component, copy to another design, duplicate part, reuse part]
related: [cad-edit-paste, cad-edit-pastenew, cad-guide-copy-paste, cad-move]
order: 46
---
# Copy

Copy keeps the bodies or components you picked so you can paste them into this design or another one. It copies the
timeline steps that make them, so the pasted part can still be edited. In the same design, [Paste](cmd:edit.paste)
makes a linked copy of a component; [Paste New](cmd:edit.pastenew) makes a separate one.

## How to use it
1. Pick one or more bodies or components. A picked face or edge counts as its body.
2. Press {{key:Ctrl+C}}, or right-click a body or component and click **Copy**.
3. AlmostCAD says what it copied and how many steps, for example "Copied Plate (4 steps)".

## What comes along
- The sketches, construction planes and other steps the part is built from.
- The parameters those steps use.
- Body names, the physical material and the appearance each body shows.
- Inserted STEP files and the sheet metal rule a sheet metal part was made with.
- Bodies anchored to a copied body, and the components a copied component holds.

## Tips
- Copy works in DESIGN with nothing else open. It does not copy sketch lines inside a sketch.
- What you copied stays ready to paste after File › New or Open, until you copy something else.
- A step that also made a part you did not pick comes along so the part comes out the same. The paste takes those
  extra parts away again with a **Remove** step.

## Where it is
Right-click a body or component · the right-click menu on the canvas · key {{key:Ctrl+C}}
