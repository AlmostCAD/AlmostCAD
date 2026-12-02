---
program: jdcad
area: DESIGN
kind: command
commands: [motionlink]
keywords: [motion link, gear pair, rack and pinion, screw lead, couple joints, joint ratio, link two joints]
related: [cad-joint, cad-joint-drive, cad-motion-sliders, cad-guide-moving-parts]
order: 70
---
# Motion Link

Motion Link couples two joints' motions. Each time joint 1 moves by its amount, joint 2 moves by its own amount: gears turning together, a rack driven by a pinion, a screw that moves a nut 1 in for every turn.

## How to use it
1. Make the two joints first, each with a motion (Revolute, Slider and so on).
2. Click **Motion Link** (open the menu under **ASSEMBLE**).
3. Under **JOINT 1**, pick the **Joint**, and its **Motion** when it has several. Type how far it moves in **Rotation** or **Distance**.
4. Under **JOINT 2**, the same for the joint that follows.
5. Set the **Offset**: where joint 2 is when joint 1 is at 0. Tick **Reverse** to turn it the other way.
6. The preview moves joint 2 where the link puts it. Click **OK**.

## Examples
| Mechanism | Joint 1 | Joint 2 |
| --- | --- | --- |
| A screw of 1/4 in lead | 360 deg | 1/4 in |
| Two gears, 20 and 40 teeth | 360 deg | 180 deg, Reverse |
| A pinion of 1 in pitch diameter on a rack | 360 deg | 3.1416 in |

## Good to know
- Driving either joint drives the other, in [Drive Joints](cmd:joint.drive), the Sliders panel, a drag in the canvas and the Parameters window (typing joint 2's value turns joint 1 to match, and a message says so).
- A motion study moves joint 1; joint 2 follows it.
- A motion follows one link. A link that would go round in a circle is refused.
- Suppress or delete the link and joint 2 moves on its own again, from its own value.

## Where it is
{{ui:DESIGN › SOLID › ASSEMBLE}}

{{show:motionlink}}
