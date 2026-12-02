---
program: jdcad
area: DESIGN
kind: command
commands: [component.new]
keywords: [new component, assembly, subassembly, group parts, make component, create component from bodies, activate component]
related: [cad-anchor, cad-guide-components, cad-move]
order: 60
---
# New Component

New Component makes a component, a group of parts that move together. It can be empty so you can model in it, or built from bodies you pick.

## How to use it
1. Click **New Component**.
2. Pick the **Type**: **Empty Component** or **From Bodies**. If you picked bodies first, it starts as From Bodies.
3. For From Bodies, click the bodies to put in it in the **Bodies** box.
4. Type a **Name**. Each component needs its own name. If the name is taken, AlmostCAD says "A component named X already exists".
5. Pick the **Parent**, the component it sits inside. The top of the list is your design name with "(top level)". It starts as the active component.
6. Turn on **Activate** to start modeling in it. Click **OK**.

## Tips
- An empty component becomes the active one, so what you build next goes in it. The browser shows a radio next to the active component. Click the radio on another row to switch.
- A component moves as one piece with [Move/Copy](cmd:move).
- A grounded component cannot move. Right-click it and pick **Ground** or **Unground**.
- Right-click a body and pick **Create Components from Bodies** to make one component for each body, or **Move to Component...** to put bodies in another one.
- See [the components guide](help:cad-guide-components).

## Where it is
{{ui:DESIGN › SOLID › ASSEMBLE}}

{{show:component.new}}
