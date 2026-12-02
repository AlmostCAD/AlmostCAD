---
program: jdcad
area: DESIGN
kind: command
commands: [motion.record]
keywords: [gif, animation, record, video, export motion, animated picture, send motion, movie]
related: [cad-motion-study, cad-motion-chart, cad-guide-motion]
order: 157
---
# Record Animation

Record Animation saves a motion study as an animated GIF that loops. You can send it, put it in an email or show it on a phone.

## How to use it
1. Make a [Motion Study](cmd:motion.study) first.
2. Turn and zoom the model the way the picture should show it.
3. Click **Record Animation…** (open the menu under **MOTION**), or right-click the study in the Sliders panel.
4. Pick the **Study**, the **Width**, the **Frame Rate** and the **Background** (**White** or **As on screen**). **Pause at the end** holds the last frame 1 second before it starts again.
5. Click **Record**. A RECORDING window counts the frames; **Cancel** stops it.
6. Pick where to save the .gif file.

## Tips
- The line under the fields says how many frames and how big, for example "21 frames of 480 × 300, 2 s, looping".
- The model moves on screen while it records and goes back where it was after. Nothing is added to undo.
- More frames per second play smoother but make a bigger file. At most 400 frames.

## Where it is
{{ui:DESIGN › SOLID › MOTION}} (open the menu under the group name)

{{show:motion.record}}
