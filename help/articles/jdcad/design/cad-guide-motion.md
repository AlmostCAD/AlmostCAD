---
program: jdcad
area: DESIGN
kind: guide
commands: [motion.axis, motion.study, motion.sliders, motion.crash, motion.chart, motion.record, motion.home]
keywords: [machine axes, slides, gantry, ram, carriage, rotary table, jog, travel, motion, mechanism, linkage, animation, simulate machine, collision, travel limits, sliders]
related: [cad-motion-axis, cad-motion-study, cad-motion-sliders, cad-motion-crash, cad-motion-chart, cad-motion-record, cad-motion-home, cad-guide-exploded-build]
order: 13
---
# Sliders, machine axes and mechanisms that move

You can make parts of your design slide or turn, run them one after another and check that nothing runs into anything. This guide takes a machine from a model that sits still to a model that moves.

## 1. Make a machine axis
1. Click [Machine Axis](cmd:motion.axis).
2. Click the bodies that move in **Moving Bodies**.
3. Click the **Axis** they move along or turn about. It starts as the X axis.
4. Pick the **Type**, **Linear** or **Rotary**.
5. Type an **Axis Name**. Use X, Y or Z for a slide and A, B or C for a rotary. It must start with a letter and cannot be a name the design already uses. AlmostCAD picks a free one for you.
6. Set **Position** (it is called **Angle** for a rotary), **Travel Min**, **Travel Max** and **Home**. A slide starts at -12 in to 12 in. A rotary starts at -180 deg to 180 deg.
7. Click **OK**.

Do this again for each axis. If one axis rides on another, put the riding bodies in the moving bodies of the first axis too.

## 2. Jog with the sliders
1. Click [Sliders](cmd:motion.sliders). The panel opens.
2. Under **MACHINE AXES**, drag a slider to move an axis. The model follows live.
3. **Home** sends every axis to its home position and **Center** puts every axis in the middle of its travel.
4. Right-click an axis for **Go Home** (that one axis), **Set Home Here** and **Edit Feature**.
5. You can also send all axes home with [Home Axes](cmd:motion.home).

## 3. Pin a parameter
Any parameter can have a slider.
1. In the **PARAMETERS** section, click **Pin Parameter** and pick one.
2. Drag the slider. The model changes live.
3. Right-click the pinned parameter for **Slider Range...** to set the limits, or **Unpin** to remove it.

## 4. Make a motion study
1. Click [Motion Study](cmd:motion.study).
2. Type a **Name** and the **Seconds** for the whole study. It starts at 4. The most is 600.
3. Add a step for each move: pick the **Axis**, then **From** and **To**. Set **Time** as a percent of the study.
4. Turn on **With Previous** for a step that runs at the same time as the one above. The first step cannot.

Now the **MOTION** section of the sliders panel has one slider over the whole study, with **Play** and **Pause**.

## 5. Check for crashes
1. Click [Crash Check](cmd:motion.crash). It runs the study.
2. The window lists **Parts**, **When** and **How much**.
3. Click a row to select both parts and jump to that moment. Double-click to zoom in on it.
4. Fix the design, then click **Re-check**.

It checks 61 positions along the study. Parts that only touch are not counted as crashes.

The same window lists close calls: parts that pass closer than the **Clearance** (1/4" to start). **Export CSV…** saves the list.

## 6. Chart it, drag it, record it
- [Motion Chart](cmd:motion.chart) draws each axis over the study's seconds. Click in it to jump to that moment.
- Drag a moving part in the canvas: it goes only along its axis and stops at its travel.
- [Record Animation…](cmd:motion.record) saves the study as a looping GIF to send.

> Tip: Name your axes the same as the machine's, so a number in a program lines up with an axis in the model.
