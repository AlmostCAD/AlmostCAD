---
program: jdcad
area: DESIGN
kind: command
commands: [motion.study]
keywords: [animate, sequence, timeline of motion, play machine, movement steps, simulation, cycle]
related: [cad-motion-axis, cad-motion-crash, cad-motion-sliders, cad-guide-motion]
order: 151
---
# Motion Study

Motion Study makes your machine axes move one after another. For example, the bar goes into the rack, then the handle swings over.

## How to use it
1. Make the machine axes first with [Machine Axis](cmd:motion.axis). A step can also move a user parameter.
2. Click **Motion Study**. The motion study window opens.
3. Type a **Name**.
4. Set the **Seconds** the whole study takes. It starts at 4. The most is 600.
5. Add steps in the table. Pick the **Axis**, type **From**, **To** and **Time** in the add row at the bottom, and click **Add**. Tick **With Previous** on a step to run it with the one above.
6. Click **OK**. The Sliders panel now has one slider that runs the whole study.

## The steps table
| Column | What it does |
| --- | --- |
| Axis | The machine axis that moves. |
| From, To | Where the axis starts and ends. |
| Time | When the step runs, as a percent of the study. |
| With Previous | Runs this step at the same time as the one above it. The first step cannot be With Previous. |

## Tips
- Press **Play** in the Sliders panel to run the study in the seconds you set.
- Axes that follow other axes move along with them.
- To find parts that run into each other, use [Crash Check](cmd:motion.crash).

## Where it is
{{ui:DESIGN › SOLID › MOTION}}

{{show:motion.study}}
