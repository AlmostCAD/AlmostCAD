---
program: jdcad
area: RENDER
kind: command
commands: [render.light, render.light.point, render.light.spot, render.light.area, render.light.directional]
keywords: [lamp, bulb, light, spot light, point light, area light, sun, directional light, lighting, lumens, lux, color temperature, kelvin]
related: [cad-guide-render-lights-decals, cad-render-scenesettings, cad-render-incanvas, cad-render-final]
order: 30
---
# Scene Light

Scene Light puts a light in the scene: a point (a bulb), a spot with its cone, an area (a rectangle: a light panel, a window) or a directional light (the sun). The light shines in the realistic look and in renders, and it is kept with the design.

## How to use it
1. In RENDER, click **Scene Light**. Or open the SETUP menu and pick **Point Light**, **Spot Light**, **Area Light** or **Directional Light** to start with that type.
2. The SCENE LIGHT box opens and the light shows where it starts: above the design, shining down on it.
3. Drag the handle to move it: the arrows and squares move it, the small ball moves where it shines. Or type **X**, **Y** and **Z**.
4. Set its color or color temperature and its intensity.
5. Click **OK**. The light goes in as one undo step.

## Options
| Option | What it does |
| --- | --- |
| Type | Point Light, Spot Light, Area Light or Directional Light. |
| Name | The light's name. A new light's name follows its Type ("Spot Light 1") until you type one. |
| X, Y, Z | Where the light is. |
| Shine At | Optional: click a face, a corner or an edge, and the light shines at that point. Spot, area and directional lights only. |
| Aim X, Aim Y, Aim Z | The point it shines at. Spot, area and directional lights only. |
| Color By | **Color** or **Temperature**. |
| Color | The light's color. |
| Temperature (K) | A color temperature from 1000 to 12000 K. 2700 K is a warm bulb, 4000 K a shop LED, 6500 K daylight. |
| Intensity | In lumens, as a lamp's box says (a shop LED fixture is about 5000 lm). A directional light's is in lux (the scene's environment is 1000 lx at its default). |
| Cone Angle | The spot's whole cone, 1° to 170°. Spot only. |
| Falloff | How much of the cone fades at its edge: 0 is a hard edge, 1 fades across the whole cone. Spot only. |
| Width, Height | The area light's rectangle. Area only. |
| On | Off keeps the light in the design but it does not shine. |

Every box takes a value or an expression with units and parameters ("2 ft", "W / 2").

## The Lights folder
Lights are listed in the browser under **Lights**, in DESIGN and in RENDER. A light's eye turns it on and off. Double-click a light, or right-click it and pick **Edit Light…**, to change it (it opens in RENDER). Right-click › **Delete** takes it out. Every change is one undo step.

## Tips
- Lights show as gizmos only in RENDER: a ball in the light's color, its cone, rectangle or rays.
- Turn the scene's **Brightness** down in [Scene Settings](cmd:render.sceneSettings) to let your lights do the lighting.
- A light that does not shine (Off, or 0 intensity) is left out of renders.
- Lights are the scene's, not the model's: they are never on the timeline.

## Where it is
{{ui:RENDER › SETUP › Scene Light}}

{{show:render.light}}
