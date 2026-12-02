---
program: jdcad
area: RENDER
kind: guide
commands: []
keywords: [lights, decals, final render, render to file, depth of field, gallery, presentation picture, logo, nameplate]
related: [cad-render-light, cad-decal, cad-render-final, cad-render-gallery, cad-render-scenesettings, cad-render-incanvas]
order: 6
---
# Lights, decals and final renders

This guide takes a design from DESIGN to a finished picture file: lights placed in the scene, a logo or nameplate on the parts, depth of field, then a render at full size kept in the design's Render Gallery.

## 1. Set the scene
1. Switch to RENDER and open [Scene Settings](cmd:render.sceneSettings). Pick an environment and a background.
2. If your own lights should do the lighting, turn **Brightness** down (the environment at 1000 lx lights about as much as a sunny room).

## 2. Add lights
1. Click [Scene Light](cmd:render.light) (or pick a type from the SETUP menu).
2. Drag the handle to put the light where you want it; drag the small ball to where it shines.
3. Set its color or temperature (2700 K warm, 4000 K shop LED, 6500 K daylight) and its intensity in lumens.
4. Click **OK**. It is listed under **Lights** in the browser; its eye turns it on and off.

The realistic look shows the lights' light; [In-canvas Render](cmd:render.inCanvas) shows their true shadows and spill.

## 3. Put decals on
1. Click [Decal](cmd:decal), then **Choose Picture…** and pick a PNG or JPG.
2. Click the face where it goes. On a round duct or a pipe it wraps round.
3. Size it with the orange arrow, move and turn it with the handle, set its Opacity.
4. Click **OK**. It is listed under **Decals** and goes on DESIGN's timeline.

## 4. Depth of field
In Scene Settings, CAMERA, tick **Depth of Field**. Type the **Focus Distance**, or click the button beside it and click the point to keep sharp. **Aperture** sets how much blurs around it: f/2 blurs a lot, f/16 little. Depth of field shows in In-canvas Render and in renders, with the Perspective camera.

## 5. Render to a file
1. Turn the view the way you want the picture. Try it with In-canvas Render first.
2. Click [Render](cmd:render.final). Pick the size (up to 4K), the quality or a time limit, PNG or JPG.
3. Click **Render**. It runs in the [Render Gallery](cmd:render.gallery) while you keep working; you can queue more.
4. When it is done, pick it in the gallery and click **Save As…**.

## Tips
- The renders are kept inside the design: they open with it, and undo never takes one away.
- A turntable video of the design: [Publish Video](cmd:anim.publish), Source **Turntable**.
