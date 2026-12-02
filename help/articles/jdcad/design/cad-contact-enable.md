---
program: jdcad
area: DESIGN
kind: command
commands: [contact.enable]
keywords: [enable contact sets, contact on, collision on, stop at touch]
related: [cad-contact-new, cad-contact-disable, cad-guide-moving-parts]
order: 72
---
# Enable Contact Sets

Enable Contact Sets turns the contact sets on. While a joint moves parts in a contact set (a drag in the canvas, the Sliders panel, Drive Joints, a value typed in the Parameters window, a motion study played), the motion stops where they touch. A component dragged freely in the canvas (Component Drag) stops where its parts touch too.

## How to use it
Click **Enable Contact Sets** (open the menu under **ASSEMBLE**). A toast says they are on. When the design has a contact set, the browser's **Contact Sets** folder reads "(on)".

## Good to know
- The setting is saved with the design and is one undo step.
- A long move is checked in short steps, so a thin part cannot pass through unseen. The part stops touching; a toast names the two parts.
- Checking contact rebuilds the design at every step, so a drag is slower with contact sets on.
- It is grayed out while contact sets are on already.

## Where it is
{{ui:DESIGN › SOLID › ASSEMBLE}}

{{show:contact.enable}}
