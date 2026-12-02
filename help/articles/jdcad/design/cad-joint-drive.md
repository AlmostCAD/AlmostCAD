---
program: jdcad
area: DESIGN
kind: command
commands: [joint.drive]
keywords: [drive joint, move joint, turn joint, set joint angle, joint position, rotate hinge, slide to]
related: [cad-joint, cad-joint-asbuilt, cad-motion-sliders, cad-guide-joints]
order: 65
---
# Drive Joints

Drive Joints moves a joint by typing where it goes: how far it turns, how far it slides.

## How to use it
1. Click **Drive Joints**. If you picked a joint in the timeline first, it is the one shown.
2. Pick the joint in **Joint**.
3. Type a value in each box. A revolute joint has one box, **Rotation**. A cylindrical joint has **Rotation** and **Slide**. A ball joint has **Pitch**, **Yaw** and **Roll**.
4. Click **OK**. The joint moves there smoothly. **Ctrl+Z** puts it back.

## Tips
- A joint with limits stops at them. AlmostCAD tells you which motion stopped.
- A motion written as a formula of other parameters follows them. Its box is grayed out: change those parameters instead.
- A rigid joint has nothing to drive, so it is not in the list.
- The [Sliders](cmd:motion.sliders) panel moves the same motions with a slider.

## Where it is
{{ui:DESIGN › SOLID › ASSEMBLE}}

{{show:joint.drive}}
