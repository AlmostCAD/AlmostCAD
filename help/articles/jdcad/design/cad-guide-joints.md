---
program: jdcad
area: DESIGN
kind: guide
commands: [joint, joint.asbuilt, joint.drive]
keywords: [joints, assemble, mechanism, hinge, linkage, door swing, damper blade, pivot arm, put parts together, joint motion, how parts move]
related: [cad-joint, cad-joint-asbuilt, cad-joint-drive, cad-guide-components, cad-guide-motion, cad-motion-sliders]
order: 14
---
# Joining components so they move

Joints put components together the way they go together in the shop, and say how each one may move. A damper blade turns on its shaft, a door swings on its hinge, a carriage slides on its rail. This guide joins two parts and makes one of them turn.

## 1. Make the parts components
A joint moves components, not loose bodies. Right-click a body and use **Create Components from Bodies**, or make one with [New Component](cmd:component.new).

## 2. Join them
1. Click [Joint](cmd:joint), or press **J**.
2. Click the spot on the part that moves: the centre of a face, the centre of a hole's edge, or the middle or an end of an edge. A small red, green and blue mark shows the snap before you click.
3. Click the spot on the part it goes on. The first part jumps there in the preview, the two spots face to face.
4. Turn or shift it in **ALIGNMENT** if it went on the wrong way.

## 3. Say how it moves
1. In **MOTION**, pick a **Type**. **Revolute** turns, **Slider** slides, **Rigid** holds it still.
2. Click **Animate** to see it move.
3. In **JOINT MOTION LIMITS**, check **Limits** and type how far it may go.
4. Click **OK**. The joint is a step in the timeline, named after its type: Rev1, Slider1, Rigid1.

## 4. Move it
- Open the [Sliders](cmd:motion.sliders) panel. The joint's motions are under **JOINTS**, named like the joint.
- Or drag the part in the canvas. It only goes the way its joint lets it.
- Or type where it goes with [Drive Joints](cmd:joint.drive).
- A [Motion Study](cmd:motion.study) can run joints and machine axes one after another, and Crash Check finds parts that run into each other.

## Parts that are already in place
When you modeled the parts where they belong, use [As-Built Joint](cmd:joint.asbuilt). It joins them where they stand.

## How joined parts follow each other
- What is joined onto a component moves with it. Turn a shaft, and the blade jointed to it turns too.
- Move the part underneath later, with [Move/Copy](cmd:move) or by its own joint, and what is joined onto it comes along.
- Joints cannot go round in a loop: if A is joined onto B, B cannot be joined onto A.
