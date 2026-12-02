---
program: jdcad
area: RENDER
kind: command
commands: [render.inCanvas]
keywords: [in-canvas render, ray trace, ray tracing, path trace, realistic render, photo real, reflections, soft shadows, gpu render, render preview, denoise, samples]
related: [cad-render-capture, cad-render-scenesettings, cad-guide-render-scene, cad-guide-render-capture]
order: 15
---
# In-canvas Render

In-canvas Render path traces the view on your graphics card. Light bounces between the parts, metal shows true
reflections and the shadows come out soft. The picture fills in, sample by sample, right in the canvas, until it
reaches its samples. Then it is cleaned up by the denoiser.

## How to use it
1. In RENDER, set up the look with [Scene Settings](cmd:render.sceneSettings) and turn the design the way you want.
2. Click **In-canvas Render**. A bar at the top of the canvas says how far it is, for example "Rendering 37 of 256
   samples · 0:14".
3. Watch it fill in. When it says **Done**, the picture is finished and denoised.
4. Click **In-canvas Render** again, or the **×** on the bar, to stop.

## The bar
| Part | What it does |
| --- | --- |
| The words | How many samples are in, out of how many, and how long it has run. **Done** when it has finished. |
| Pause, Resume | Holds the picture as it is, or carries on. |
| The quality list | How far it goes before it stops: **Draft (64)**, **Good (256)** or **Final (1024)** samples. AlmostCAD keeps your pick. |
| × | Stops the in-canvas render. |

## What starts it over
- Turning, panning or zooming the view. While the view moves you see a quick rough picture.
- A change to the design, an appearance, a part shown or hidden, or the exploded view.
- A change in Scene Settings, or the window changing size.

## Tips
- [Capture Image](cmd:render.capture) saves the in-canvas render as it stands, at its own size, while it is on. Turn
  it off to save the view at another size.
- A command with handles, like Move/Copy, shows the normal view while it is open. The render picks up again after.
- The ground plane is a real floor in the render: the parts cast their shadows on it.
- Leaving RENDER stops it.
- It needs a graphics card that works with WebGPU. If this PC has none, AlmostCAD says so and the button stays off.
- If the graphics card stops while the picture is being denoised, AlmostCAD says so. Turn In-canvas Render on again:
  it finishes without the denoiser until you next start AlmostCAD.

## Where it is
{{ui:RENDER › RENDER › IN-CANVAS RENDER}}

{{show:render.inCanvas}}
