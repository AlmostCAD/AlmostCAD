---
program: jdcad
area: RENDER
kind: command
commands: [render.final]
keywords: [render to file, final render, ray trace to file, high resolution render, photo, 4k render, samples, time limit, denoise]
related: [cad-render-gallery, cad-guide-render-lights-decals, cad-render-incanvas, cad-render-capture]
order: 32
---
# Render

Render path traces the scene on the graphics card to a picture at the size you pick (up to 4K), to a quality or for a set time. It runs while you keep working, and the picture goes into the [Render Gallery](cmd:render.gallery).

## How to use it
1. In RENDER, set up the scene ([Scene Settings](cmd:render.sceneSettings), lights, decals) and turn the view the way you want the picture.
2. Click **Render**. The RENDER box opens.
3. Pick the **Size**, when it stops, and the **Format**.
4. Click **Render**. The Render Gallery opens with the render in its queue: a bar, "Rendering 37 of 256 samples · 0:14", and **Cancel**.
5. When it is done it says "Render1 is done: it is in the Render Gallery".

## Options
| Option | What it does |
| --- | --- |
| Size | 1280 x 720 (HD), 1920 x 1080 (Full HD), 2560 x 1440, 3840 x 2160 (4K) or Custom. |
| Width (px), Height (px) | Custom: 16 to 3840 pixels a side. |
| Stop When | **It reaches its quality** or **Its time is up**. |
| Quality | Draft (64 samples), Good (256 samples), Final (1024 samples), Excellent (4096 samples) or Custom. |
| Samples | Custom: 1 to 16384. |
| Time Limit (minutes) | 0.1 to 600 minutes: it renders as many samples as fit. |
| Format | **PNG** or **JPG**. |
| Denoise | When it stops, the picture is cleaned up by the denoiser. |

The line under the options says what it will make, or what to fix.

## Tips
- The picture is the scene as it was when you clicked Render, through the RENDER camera (its lens counts, but not the Aspect Ratio frame: the Size sets the proportions). Changing the design after does not change a render waiting its turn.
- Renders wait their turn: the Render Gallery shows "Waiting (2nd in the queue)".
- A Solid Color background is laid under the picture; a JPG gets white with an Environment background.
- Render needs a graphics card with WebGPU. Without one the render's row says so.

## Where it is
{{ui:RENDER › RENDER › Render}}

{{show:render.final}}
