---
program: jdcad
area: DESIGN
kind: guide
commands: [joint.origin, constrain, rigidgroup, rigidgroup.dissolve, motionlink, contact.new, contact.enable, contact.disable, insert.design, xref.update, xref.break, derive, interference]
keywords: [moving parts, rigid group, motion link, contact sets, constraints, tangent, center, joint origin, linked design, derive, interference, assembly]
related: [cad-guide-joints, cad-guide-components, cad-joint-origin, cad-constrain, cad-rigidgroup, cad-motionlink, cad-contact-new, cad-insert-design, cad-derive, cad-interference]
order: 15
---
# Moving parts: groups, links and contact

Joints say how one component moves on another. These tools tie the rest of an assembly together: parts that move as one, joints that drive each other, parts that stop where they touch, parts placed by their faces, and parts that come from other designs. This guide walks through a small fixture: a carriage on a base plate, driven by a crank, that must stop at a wall.

## 1. Mark the spot once: Joint Origin
1. Click [Joint Origin](cmd:joint.origin) and click the base plate's top face. Move it with **Offset X** to where the carriage starts.
2. Click **OK**. JointOrigin1 shows as a red, green and blue mark.
3. Make a [Joint](cmd:joint): click the carriage's bottom face for Component 1, then click JointOrigin1's mark for Component 2. Pick **Slider** and the axis it slides along.

## 2. Parts that ride along: Rigid Group
The carriage carries a clamp that is its own component. Click [Rigid Group](cmd:rigidgroup), click the carriage and the clamp, and click **OK**. Now the slider moves both. [Dissolve Rigid Group](cmd:rigidgroup.dissolve) frees them again.

## 3. One joint drives another: Motion Link
The crank turns on a **Revolute** joint and a screw of 1/4 in lead moves the carriage.
1. Click [Motion Link](cmd:motionlink).
2. **JOINT 1**: the crank's joint, **Rotation** 360 deg. **JOINT 2**: the slider, **Distance** 1/4 in.
3. Click **OK**. Turn the crank in [Drive Joints](cmd:joint.drive) or the Sliders panel and the carriage moves; drag the carriage and the crank turns.

## 4. Stop at the wall: contact sets
1. Click [New Contact Set](cmd:contact.new), click the carriage and the wall, and click **OK**.
2. Click [Enable Contact Sets](cmd:contact.enable).
3. Drive the slider past the wall: the carriage stops with its face on the wall's, and a toast names the two parts. [Disable Contact Sets](cmd:contact.disable) lets parts pass through again.

## 5. Place parts by their faces: Constrain Components
- **Tangent** lays a round bar on a face, or a roller against another roller: click [Constrain Components](cmd:constrain), pick Tangent, click the bar's round face, then the face it rests on.
- **Center** puts a part in the middle of a slot or between two walls: pick Center, click a face of the part (or two faces), then the two walls.
- Tick **Limits** to let its **Offset** move between a **Minimum** and a **Maximum**: it shows in the Sliders panel and Drive Joints.

## 6. Parts from other designs
- [Insert Linked Design](cmd:insert.design) brings a whole design in as a component that follows its file. [Get Latest](cmd:xref.update) brings a change in; [Break Link](cmd:xref.break) makes it this design's own.
- [Derive](cmd:derive) brings only the bodies, sketches or parameters you tick, linked the same way.

## 7. Check it: Interference
Click [Interference](cmd:interference), click the parts, and click **Compute**. Each pair that overlaps is listed with its volume and shown in red. Tick **Include Coincident Faces** to see the parts that only touch.

## Where they are
{{ui:DESIGN › SOLID › ASSEMBLE}}
