---
program: jdcad
area: DESIGN
kind: command
commands: [joint]
keywords: [joint, mate, assemble, hinge, pivot, pin, revolute, slider, slide, cylindrical, pin slot, planar, ball joint, rigid, snap, joint origin, put together, motion limits]
related: [cad-joint-asbuilt, cad-joint-drive, cad-guide-joints, cad-component-new, cad-motion-sliders, cad-anchor]
order: 63
---
# Joint

Joint puts one component onto another and says how it may move. You snap a joint origin on each component: the centre of a face, the centre of a round edge, or the middle or an end of an edge. Component 1 goes onto component 2 at those points. Then you pick its motion: it can stay put, turn, slide, or do both.

## How to use it
1. Click **Joint**, or press **J**.
2. In **COMPONENT 1**, move the pointer over the part that moves. A small mark with red, green and blue lines shows the snap a click would take. Click the spot you want.
3. In **COMPONENT 2**, click the spot on the part it goes on. The preview puts component 1 there, the two snaps face to face.
4. In **ALIGNMENT**, turn it with **Angle**, shift it with **Offset X**, **Offset Y** and **Offset Z**, or check **Flip** to turn it over.
5. In **MOTION**, pick the **Type** and its axis. Click **Animate** to watch it move in the preview, and click it again to stop.
6. In **JOINT MOTION LIMITS**, type where it stands now. Check **Limits** to give it a **Minimum** and a **Maximum**. **Rest** is where **Go to Rest** in the Sliders panel puts it.
7. Click **OK**.

## The motions
| Type | How component 1 may move | What you pick |
| --- | --- | --- |
| Rigid | It stays where the joint puts it. | Nothing. |
| Revolute | It turns, like a hinge or a wheel on an axle. | **Rotate**: the axis it turns about. |
| Slider | It slides in a straight line, like a drawer. | **Slide**: the axis it slides along. |
| Cylindrical | It turns and slides on one axis, like a pin in a hole. | **Axis**. |
| Pin-Slot | It turns about one axis and slides along another. | **Rotate** and **Slide**. |
| Planar | It slides two ways on a flat face and turns on it. | **Normal**: the axis square to the face. |
| Ball | It turns every way, like a ball in a socket. | **Pitch** and **Yaw**. The third turn is the roll. |

The axes are the joint's own: Z goes straight out of the face you snapped, X and Y lie on it.

## Moving it afterwards
- Each motion is a parameter named after the joint. A revolute joint called Rev1 has the parameter **Rev1**. A cylindrical joint has two, **Cylindrical1_Rotation** and **Cylindrical1_Slide**.
- The [Sliders](cmd:motion.sliders) panel shows every joint's motions under **JOINTS**. Drag the slider, or type a value and press Enter.
- Drag the part in the canvas. It moves only the way its joint lets it, and stops at its limits. A joint with more than one motion drags along its first one.
- Use [Drive Joints](cmd:joint.drive) to type where a joint goes.
- [Motion Study](cmd:motion.study) can run a joint's motion, and Crash Check looks for parts running into each other.

## Tips
- The part that moves must be in a component. If it is not in one yet, AlmostCAD says "Component 1 must be a component: right-click the part and use Create Components from Bodies first".
- Component 2 can be a part at the top level of the design. Then component 1 is joined to the design itself.
- What is joined onto component 1 comes along when it moves. When component 2 moves later (with [Move/Copy](cmd:move), or by its own joint), component 1 goes with it.
- A component that is grounded cannot be moved by a joint. AlmostCAD tells you to unground it first.
- Two joints cannot hold each other in a loop. AlmostCAD says "Component 2 already moves with Component 1 (a joint put it on Component 1): joint them the other way round".
- To join two parts where they already stand, use [As-Built Joint](cmd:joint.asbuilt).
- Double-click the joint in the timeline to change it.

## Where it is
{{ui:DESIGN › SOLID › ASSEMBLE}}

{{show:joint}}
