---
program: jdcad
area: RENDER
kind: guide
commands: []
keywords: [my environments, hdr, exr, hdri, panorama, polyhaven, attach environment, custom lighting, library, studio, shop, outdoor]
related: [cad-render-scenesettings, cad-guide-render-scene, cad-guide-render-capture]
order: 6
---
# Environments and My Environments

An environment is the light the design sits in. It decides the reflections on the metal, the highlights and the soft light. The Environment Library tab of [Scene Settings](cmd:render.sceneSettings) keeps them all.

## Pick one from the library
1. In RENDER, click **Scene Settings** and open the **Environment Library** tab.
2. The top shows the **Current Environment**. Below it is the **Library**, in folders:
   - **Studio**: Sharp Highlights, Soft Light, Warm Light, Cool Light, Grid Light, Rim Highlights, Photo Booth, Grey Room, Photo Studio, Cyclorama.
   - **Shop**: Shop Floor, Workshop, Warehouse.
   - **Outdoor**: Dark Sky, Tranquility Blue, Infinity Pool, River Rubicon, Open Sky, Field, Plaza.
   - **My Environments**: yours.
3. Double-click a picture, or select it and press {{key:Enter}}, to light the scene with it. You can also drag one onto the canvas.
4. Click a folder's row to fold it open or closed.

A folder is left out if this copy of AlmostCAD does not carry its pictures. My Environments always shows.

## Add your own (My Environments)
You can use any panorama as the light: a photo of your own shop, for example.
1. On the **Environment Library** tab, click **Attach Custom Environment…**.
2. Choose a file ending in .hdr or .exr. Free ones are at polyhaven.com.
3. The file is kept and becomes the current environment. A message shows "... added to My Environments".

The file must be a full panorama twice as wide as it is tall, at least 64 x 32 pixels, and under 256 MB. If it is not, you get a message saying what is wrong. A very wide panorama is halved to a size the program can use.

AlmostCAD keeps a copy in the My Environments folder in your Documents folder, so it is there next time.

## Remove or find one
Right-click a picture under **My Environments**:
- **Show in Folder** opens the folder where the file is kept.
- **Delete** moves the file to the Recycle Bin. You can get it back from there.

If you delete the one in use, the scene falls back to the default light and the library says why. The scene keeps its name, shown as "(missing)", until you pick another or attach the file again.

## Tips
- A design that uses a custom environment needs the file on the PC you open it on. If it is not there you see "... is not in My Environments on this PC: attach it again".
- The Environment list on the Settings tab has the same choices as the library.
- Brightness and Rotation work on any environment.
