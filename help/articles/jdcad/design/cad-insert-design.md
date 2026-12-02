---
program: jdcad
area: DESIGN
kind: command
commands: [insert.design]
keywords: [insert linked design, insert design, external reference, linked component, reference another design, shared part]
related: [cad-xref-update, cad-xref-break, cad-derive, cad-guide-moving-parts]
order: 74
---
# Insert Linked Design

Insert Linked Design brings another design file (.ac3d) into this one as a linked component. When that design changes, this one follows.

## How to use it
1. Click **Insert Linked Design** (open the menu under **INSERT**).
2. Pick the design file. AlmostCAD builds it and brings in every body it shows (hidden bodies stay out).
3. It comes in as a component named after the file, at the origin, and Move/Copy opens on it. The components of that design come in inside it, each with its bodies, as they are there. Move it where it goes and click **OK**, or press **Esc** to leave it where it is.

## Linked
- Its row in the browser carries a link mark. Its step is in the timeline and under **Relationships › Linked Designs**.
- You can move it (Move/Copy, joints, constraints) but not change its bodies: a cut or a fillet on them is refused. Change the design itself, or use [Break Link](cmd:xref.break).
- When this design opens, a linked file that changed is read again, as one undo step "Get Latest".
- While this design is open, AlmostCAD looks at the files every few seconds. A changed one is said in a toast and marked on its row; [Get Latest](cmd:xref.update) brings the change in.
- Double-click its step in the timeline to see its file, with **Get Latest** and **Break Link**.

## Good to know
- A design cannot be inserted into itself.
- The bodies are kept in this design, so it opens even where the file is not.
- Body names and physical materials come from the design.

## Where it is
{{ui:DESIGN › SOLID › INSERT}} (open the menu under the group name) · {{ui:DESIGN › UTILITIES › IMPORT}}

{{show:insert.design}}
