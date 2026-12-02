---
program: jdcad
area: DESIGN
kind: command
commands: [motion.chart]
keywords: [motion chart, graph, plot, axis position over time, speed, velocity, timeline of a motion study, motion graph]
related: [cad-motion-study, cad-motion-crash, cad-motion-sliders, cad-guide-motion]
order: 156
---
# Motion Chart

Motion Chart draws what each axis of a motion study does over the study's seconds, one strip per axis.

## How to use it
1. Make a [Motion Study](cmd:motion.study) first.
2. Click **Motion Chart** (open the menu under **MOTION**), or press **Chart** under the study in the Sliders panel.
3. Pick **Position** (where each axis is) or **Speed** (how fast it goes, per second).
4. Point at the chart to read the values at that moment, below the chart.
5. Click or drag in the chart to move the study to that moment. That is one undo step.

## Tips
- The upright line is where the study stands now. It follows Play and the Sliders panel.
- After a [Crash Check](cmd:motion.crash) of the same study, its crashes show as red bands and its close calls as yellow marks.
- Each axis keeps its color: X red, Y green, Z blue, A orange.

## Where it is
{{ui:DESIGN › SOLID › MOTION}} (open the menu under the group name)

{{show:motion.chart}}
