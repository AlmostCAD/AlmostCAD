---
program: jdcad
area: DESIGN
kind: command
commands: [contact.new]
keywords: [contact set, collision, stop at touch, parts touching, contact]
related: [cad-contact-enable, cad-contact-disable, cad-guide-moving-parts]
order: 71
---
# New Contact Set

New Contact Set picks the components or bodies that may touch. With contact sets on, they stop where they touch while a joint moves them or you drag their component in the canvas, instead of passing through each other.

## How to use it
1. Click **New Contact Set** (open the menu under **ASSEMBLE**).
2. Click the parts. A part in a component picks its component; a part on the top level is picked as a body.
3. Click **OK**. ContactSet1 goes in the timeline and in the browser under **Relationships › Contact Sets**.
4. Turn the sets on with [Enable Contact Sets](cmd:contact.enable). The dialog says whether they are on.

## Good to know
- Only members of one set stop each other. Two bodies of the same component do not.
- Parts that already overlap when you start moving (a pin in its bore) are no contact: only a new overlap stops the motion.

## Where it is
{{ui:DESIGN › SOLID › ASSEMBLE}}

{{show:contact.new}}
