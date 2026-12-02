---
program: jdcad
area: RENDER
kind: command
commands: [render.sceneSettings]
keywords: [lighting, environment, background, ground shadow, camera, lens, focal length, exposure, brightness, aspect ratio, HDRI, studio light, render settings]
related: [cad-guide-render-scene, cad-guide-render-environments, cad-render-capture, cad-guide-render-capture]
order: 10
---
# Scene Settings

Scene Settings sets up the picture RENDER shows: the light, the background, the shadow on the ground and the camera.

## How to use it
1. Switch to the RENDER workspace.
2. Click **Scene Settings**. The SCENE SETTINGS box opens with two tabs: **Settings** and **Environment Library**.
3. Change what you want. The picture changes as you go.
4. Click **Close**.

## The Settings tab
| Group | Option | What it does |
| --- | --- | --- |
| ENVIRONMENT | Environment | The light the design sits in. |
| | Brightness | How strong that light is, in lux. |
| | Rotation | Turns the light around the design, in degrees. |
| | Background | **Solid Color** or **Environment**. With Solid Color a **Color** row shows: type red, green, blue numbers from 0 to 255 or use the picker. |
| GROUND | Ground Plane | A soft shadow under the design. |
| | Offset | How far the shadow sits above the lowest point of the design. Negative goes below. |
| | Snap to Face | Click it, then click a flat face that faces up or down. The ground goes to that face. |
| CAMERA | Perspective / Orthographic | Two buttons. Orthographic has no lens, so Focal Length greys out. |
| | Focal Length | The lens, in mm. |
| | Exposure | How bright the picture comes out, in EV. A higher number makes it darker, like a real camera. |
| | Aspect Ratio | The shape of the picture: Current Viewport, 1:1, 4:3, 16:9, 5:4, 4:5 or Custom. Custom shows **Width** and **Height** boxes. |
| | Depth of Field | Off at first. On: what is nearer or farther than the Focus Distance blurs, in [In-canvas Render](cmd:render.inCanvas) and in [Render](cmd:render.final). Perspective only (it greys in Orthographic). |
| | Focus Distance | How far in front of the camera the picture is sharp. Type a length, or click the button beside it and click the point on the model to keep sharp (that turns Depth of Field on). Greyed while Depth of Field is off. |
| | Aperture | The f-stop, f/0.5 to f/64: a smaller number blurs more around the focus. Type "f/2.8" or "2.8". Greyed while Depth of Field is off. |

Drag a slider, or type in its box and press {{key:Enter}}. A value out of range is marked red and not kept.

## Defaults
The **Defaults** button at the bottom left has three choices: **Save As Defaults** (use these settings for every design that has none of its own), **Restore Saved Defaults**, and **Restore Defaults** (back to AlmostCAD's own starting look).

## Tips
- The settings belong to the design and save with it.
- Every change is one undo step. {{key:Ctrl+Z}} works with the box open.
- The picture you set here is the picture [Capture Image](cmd:render.capture) saves.
- This is separate from DESIGN's Display Settings. See [the RENDER guide](help:cad-guide-render-scene).

## Where it is
{{ui:RENDER › SETUP › Scene Settings}}

{{show:render.sceneSettings}}
