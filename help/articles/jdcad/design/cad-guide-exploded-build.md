---
program: jdcad
area: DESIGN
kind: guide
commands: [motion.explode, motion.build, motion.buildPdf, motion.buildPage]
keywords: [exploded view, assembly instructions, build sheets, work instructions, step by step, pull apart, build steps, how it goes together, assembly drawing, print instructions, phone instructions]
related: [cad-motion-explode, cad-motion-build, cad-motion-buildpdf, cad-motion-buildpage, cad-guide-motion, cad-bom]
order: 14
---
# Exploded view and build steps

An exploded view pulls the design apart to show how it goes together. Build steps turn that into a step-by-step guide you can print or open on a phone. The model does not change.

## Make an exploded view
1. Click [Explode](cmd:motion.explode).
2. Leave the **Type** on **Automatic**. Every body comes away from the biggest piece, which stays put, and screws, washers and nuts come out of their holes.
3. Set the **Spacing**, and pick whether **Frame Members** stay **One Piece** or come apart **Separate**.
4. Turn on **Trail Lines** to draw a line from each piece back to where it goes.
5. Click **OK**. The Sliders panel opens.

## Slide it apart and together
In the **EXPLODE** section of the Sliders panel, drag **Amount**, or press **Together** and **Apart**.

## Move pieces by hand
1. Click [Explode](cmd:motion.explode) again. It opens on **Move**.
2. Pick the bodies. Drag the arrows or type the **X Distance**, **Y Distance** and **Z Distance**.
3. To undo a piece, use the **Put Back** type.

**Edit Exploded View** in the panel reopens it, and **Delete Exploded View** removes it.

## Make build steps
1. Click [Build Steps](cmd:motion.build). The panel opens.
2. Click **Make Steps**. AlmostCAD makes the steps from the exploded view. If steps are there already, it asks before it makes them again.
3. Use **Overview**, **Back**, **Play**, **Next** and **Last** to play them.

## Change the steps
Open the step menu on a step:
- **Rename** it.
- **Add/Edit Note...** to add text that prints with it.
- **Move Up** or **Move Down** to change the order.
- **Merge with Previous** to join it to the step before.
- **Move Selected Here** to move the bodies you picked into the step.
- **Delete Step**.

## Print or share
1. Turn the model the way you want the pictures to look. The pictures are taken the way the model is turned now.
2. For paper, click **Build Sheets...**. You get a .pdf of 11 x 17 sheets: a cover with the design pulled apart and the list of steps, the bill of materials, then one page for each step with its picture, parts and note. See [Export Build Sheets](cmd:motion.buildPdf).
3. For a screen, click **Build Web Page...**. You get one page that opens in any browser, on a phone or a PC, with no internet. Turn and zoom the model and go through the steps with **Back** and **Next**. See [Export Build Web Page](cmd:motion.buildPage).

> Tip: Set the Physical Material on every part first. The MATERIAL column in the bill of materials on the build sheets comes from it.
