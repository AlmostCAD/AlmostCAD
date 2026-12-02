---
program: jdcad
area: RENDER
kind: guide
commands: []
keywords: [render, lighting, environment, ground shadow, camera, exposure, lens, background, display settings, graphics preset, quality, performance, presentation picture]
related: [cad-render-scenesettings, cad-guide-render-environments, cad-guide-render-capture, cad-render-capture]
order: 5
---
# Set up a picture in RENDER

RENDER is where you light the design and frame it for a picture: a sales sheet, a quote, a picture of a finished fitting. This guide walks through Scene Settings from top to bottom.

## Before you start
- Model the design in DESIGN. Give the bodies their finishes with Appearance. RENDER lets you use Appearance, Physical Material and Move/Copy too.
- Switch to RENDER from the workspace menu at the top left of the ribbon.
- In RENDER, the browser leaves out the origins, construction, sketches and the other toolsets' folders, and the grid and edge lines are off. They come back when you return to DESIGN.

## Set the scene
1. Click [Scene Settings](cmd:render.sceneSettings).
2. Under **ENVIRONMENT**, pick an **Environment**. Soft Light is gentle. Sharp Highlights (the starting one) shows off sheet metal. Shop Floor puts the part in a shop. See [environments](help:cad-guide-render-environments).
3. Set **Brightness**. 1000 lx is the starting value. Raise it to wash the part with light.
4. Turn **Rotation** until the highlights fall where you want them on the part.
5. Pick the **Background**. **Solid Color** is a flat color you choose. **Environment** shows the environment itself behind the design.
6. Under **GROUND**, leave **Ground Plane** on for a soft shadow under the part. Use **Offset** to lift the shadow, or **Snap to Face** and click a flat face to put the ground there.
7. Under **CAMERA**, choose **Perspective** for a natural look, or **Orthographic** for a flat, no-vanishing-point look. In Perspective, **Focal Length** is the lens: a small number is wide and close, a big number is flat and far.
8. Use **Exposure** to lighten or darken the whole picture. A higher EV number makes it darker.
9. Pick the **Aspect Ratio** for the shape of the picture. A frame appears on screen showing what will be in the picture.
10. Click **Close**.

Every change is an undo step.

## RENDER and Display Settings
They are two separate sets of controls.
- **Display Settings** (the button on the nav bar in DESIGN) controls how DESIGN looks while you model: Visual Style, Environment, Effects, Camera and the Graphics Preset (Performance, Quality or Custom).
- **Scene Settings** controls how RENDER looks. It has its own environment, background, ground and camera.

When you enter RENDER, DESIGN's look, camera and grid are put aside. When you go back, they come back exactly as you left them. In RENDER, the Display Settings button only offers **Scene Settings…** and **Save Named View**, and the ViewCube's camera menu changes the scene's camera.

## Make it the default
If you like a setup, open Scene Settings, click **Defaults** and choose **Save As Defaults**. Designs that have no scene settings of their own will start from it. A design that has been changed once keeps its own.

## See it ray traced
Click [In-canvas Render](cmd:render.inCanvas) to have the graphics card path trace the view: true reflections and soft
shadows, filling in until it is done. Turning the view starts it over.

## Next
Save the picture with [Capture Image](help:cad-guide-render-capture).
