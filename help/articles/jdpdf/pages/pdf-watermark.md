---
program: jdpdf
area: PAGES
kind: command
commands: [watermark]
keywords: [watermark, preliminary, not for construction, for review only, void, draft, as-built, diagonal text, stamp every page, logo on every page]
related: [pdf-guide-stamps, pdf-update-stamps, pdf-remove-stamps, pdf-header-footer, pdf-stamp]
order: 88
---
# Watermark

Puts words such as PRELIMINARY or NOT FOR CONSTRUCTION, or a picture, across the pages. The watermark is written into the page itself, so it prints and every PDF program shows it.

## How to use it
1. Click **Watermark** in the STAMPS group on the PAGES tab.
2. In **Watermark**, pick **Text** or **Picture**.
   - Text: pick one from **Preset** (PRELIMINARY, NOT FOR CONSTRUCTION, FOR REVIEW ONLY, VOID, DRAFT, AS-BUILT and more) or type your own in **Text**. {{key:Enter}} starts a second line. **Save as Preset** keeps your text in the list under "Your own"; **Delete Preset** takes it off.
   - Picture: click **Choose Picture…** and pick a PNG or JPEG file. **Width (% of the page)** sizes it, or tick **Fit to Page**.
3. Set **Font** and **Size (pt)**, or tick **Fit to Page** to make the words as big as the page allows. Pick the **Color** and the **Opacity**.
4. **Rotation**: **Diagonal (each page's own)** runs corner to corner on every page, whatever its size. Or pick Level, Up 45°, Down 45°, Up the page (90°), or **Degrees…** and type an angle (counterclockwise as the page is shown).
5. **Position** puts it in the center, a corner or the middle of an edge. **Margin** is how far it stays from the edge (1/2", 0.5 or 12mm).
6. **Layer**: **On top of the drawing**, or **Behind the drawing** (the drawing's lines stay on top of it).
7. **Apply to**: All pages, This page, Pages… (type 1-3, 7 or sheet numbers), Odd pages or Even pages.
8. The watermark shows on the pages while the box is open. Click **Apply**.

Undo takes it off again in one step.

## What you get
- On a turned sheet the watermark reads the right way up as the sheet is shown.
- The file marks it as a watermark the standard way, so AlmostPDF finds it again ([Update Stamps](cmd:update-stamps), [Remove Stamps](cmd:remove-stamps)) and so do other PDF programs that read that mark.
- AlmostPDF remembers the last font, color, opacity and placement you used.

## Tips
- A sheet that is one scanned picture covers a watermark behind it. Put it on top, with a low opacity.
- To change a watermark later, use [Update Stamps](cmd:update-stamps).
- Save the file to keep it.

## Where it is
{{ui:PAGES › STAMPS}}

{{show:watermark}}
