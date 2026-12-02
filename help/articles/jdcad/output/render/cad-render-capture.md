---
program: jdcad
area: RENDER
kind: command
commands: [render.capture]
keywords: [screenshot, picture, image, png, jpg, transparent background, render image, save picture, snapshot, export image]
related: [cad-guide-render-capture, cad-render-incanvas, cad-render-scenesettings, cad-guide-render-scene]
order: 20
---
# Capture Image

Capture Image saves the picture RENDER shows as a PNG or JPG file, at the size you pick.

## How to use it
1. In RENDER, set up the picture with [Scene Settings](cmd:render.sceneSettings) and turn the design the way you want.
2. Click **Capture Image**. The CAPTURE IMAGE box opens.
3. Pick the **Image Size**, the **Format**, and tick **Transparent** if you want no background.
4. Click **Save…** and choose where to put the file.
5. A message shows "Image saved:" and the path.

## Options
| Option | What it does |
| --- | --- |
| Image Size | **Current View**, then sizes 1280, 1920 and 3840 pixels wide (each shows its width and height, like 1920 x 1080), or **Custom**. On a 16:9 picture those read HD, Full HD and 4K. |
| Width, Height | The size in pixels. Type one and the other follows the frame's shape. This makes the size Custom. |
| Transparent | No background. The soft ground shadow stays, as a see-through shade. PNG only. |
| Format | **PNG** or **JPG**. |

A picture is 16 to 4096 pixels on a side. If you type more, the box says "A picture is 16 to 4096 pixels a side" and shows the size it will save. Your graphics card may allow less. If so you get a message with its limit.

## Tips
- While [In-canvas Render](cmd:render.inCanvas) is on, the picture is its render as it stands, at the render's own
  size. The size boxes grey out. Turn it off to save the view at another size.
- The picture is what is inside the frame that Scene Settings > Aspect Ratio draws. With **Current Viewport** it is the whole view.
- A solid background is laid under the picture. With the **Environment** background, the environment is drawn behind the design.
- JPG has no see-through. Choose PNG for a transparent picture. The Transparent box greys out with JPG.
- The file name starts as the design's name.
- If you stretch the window while the box is open, the sizes update.

## Where it is
{{ui:RENDER › RENDER › IN-CANVAS RENDER}}

{{show:render.capture}}
