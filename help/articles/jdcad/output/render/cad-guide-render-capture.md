---
program: jdcad
area: RENDER
kind: guide
commands: []
keywords: [save picture, export image, png, jpg, transparent png, 4k, hd, screenshot, send picture, sales sheet image]
related: [cad-render-capture, cad-render-scenesettings, cad-guide-render-scene]
order: 7
---
# Save a picture with Capture Image

[Capture Image](cmd:render.capture) saves what RENDER shows as a picture file. Use it to send a customer a picture, to drop the part into a quote, or to put a clean part on a colored page.

## Take the picture
1. Switch to RENDER and set up the look with [Scene Settings](cmd:render.sceneSettings). See [the RENDER guide](help:cad-guide-render-scene).
2. Orbit the design to the angle you want. The frame on screen is what you will get.
3. Click **Capture Image**.
4. Pick the **Image Size**:
   - **Current View** is the frame as it is on screen.
   - **1280**, **1920** and **3840** are widths in pixels. On a 16:9 frame they read HD, Full HD and 4K.
   - **Custom** takes your own width and height.
5. Pick the **Format**: **PNG** or **JPG**.
6. Click **Save…**, choose a folder and name, and click Save.
7. A message shows "Image saved:" and where.

## A custom size
Type a **Width** or a **Height** in pixels, like 2400. The other box fills in to keep the frame's shape. Press {{key:Enter}} or leave the box to keep the pair. The biggest picture is 4096 pixels a side and the smallest is 16. A number outside that is brought in, and the box tells you.

## A transparent picture
1. Pick **PNG**.
2. Tick **Transparent**.
3. Click **Save…**.

There is no background in the file, so you can put it on any color. The soft ground shadow stays as a see-through shade. If you do not want a shadow, turn **Ground Plane** off in Scene Settings first.

JPG can not be see-through, so the Transparent box is grey while JPG is picked.

## The shape of the picture
The Aspect Ratio in Scene Settings decides the shape. **Current Viewport** follows the shape of your window. 1:1, 4:3, 16:9, 5:4 and 4:5 are fixed shapes. **Custom** takes any shape up to ten times as wide as tall. Set it before you capture.

## How it relates to Display Settings
Capture Image works in RENDER only. It uses the scene's environment, background, ground and camera, not DESIGN's Display Settings. If the picture looks different from DESIGN, that is why. Build the look in Scene Settings.

## If it fails
- "Export failed" with a reason: try a smaller size. A graphics card draws at most a limited size, and the message says what it is.
- If you cancel the save box, the CAPTURE IMAGE box stays open so you can try again.
