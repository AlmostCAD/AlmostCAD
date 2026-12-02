---
program: jdcad
area: DESIGN
kind: command
commands: [sk.text]
keywords: [text, lettering, letters, engrave, emboss text, part marking, font, single stroke, label]
related: [cad-sk-explodetext, cad-extrude, cad-guide-sketch-curves-text]
order: 130
---
# Text

Text writes words in a sketch. The letters are outlines, so they make profiles: extrude them, cut them into a part or emboss them. The holes in letters such as o, e, a and 8 stay open.

## How to use it
1. In a sketch, click **Text**. It is in the menu under **CREATE** in the SKETCH tab. The TEXT dialog opens.
2. Type the words in the **Text** box.
3. Pick a **Type**:
   - **Single Line**: click where the text starts. The text rides on the cursor until you click.
   - **Multi-Line**: click one corner of the text's frame, then the opposite corner.
4. Set the font and sizes (below), then click **OK**.

In a single line, {{key:Enter}} in the Text box is OK. In a multi-line text, {{key:Enter}} starts a new line and {{key:Ctrl+Enter}} is OK.

## The dialog
- **Type**: Single Line or Multi-Line.
- **Text**: the words.
- **Font**: Liberation Sans (it comes with the program), Shop Single Stroke (one-line letters for marking, below), then the TrueType fonts installed on this PC. The web version lists only the first two.
- **Bold** and **Italic**: a font with no bold of its own uses its regular letters; a font with no italic of its own has its letters leaned. The dialog says so.
- **Height**: the height of a capital letter. It takes a parameter or an expression; the height is kept as a parameter of the design ("Text height" in [Change Parameters](cmd:parameters)), so changing that parameter changes the text.
- **Character Spacing**: extra room between letters, as a percent of the height (0 is the font's own spacing).
- **Angle**: turns the text about its first corner.
- **Horizontal Alignment** (Left, Center, Right), **Vertical Alignment** (Top, Middle, Bottom) and **Fit to Frame** (these three show only for a multi-line text): where the lines sit in the frame. With Fit to Frame on, text too big for its frame is made smaller until it fits.

## The frame
Every text sits in a frame of four dashed construction lines with square corners. A single-line text's frame fits its letters and grows or shrinks with them. A multi-line text keeps the frame you drew. Dimension or constrain the frame's lines and points to place the text: make its bottom line horizontal, or dimension its corner from the origin.

A text itself takes no constraints: put them on its frame.

## Changing a text
Double-click the text (or pick it and click **Text**). The dialog opens with its settings. Click OK to keep the change, Cancel to leave it as it was.

## Parameters in the words
Type a parameter's name in braces, such as `P/N {PN}` or `W{Width}`, and the text shows that parameter's value: a text parameter's words, or a number parameter's plain value. When the parameter changes (by hand in [Parameters](cmd:parameters) or with a configuration), the letters change with it and the design is rebuilt from that sketch. A name that is no parameter stays as you typed it.

## Using the letters
- In Extrude and the other commands that take profiles, a click on one letter picks every letter of that text. Click a letter again to let them all go.
- [Explode Text](cmd:sk.explodeText) turns the text into lines and curves to change them one by one.

## Shop Single Stroke
Shop Single Stroke draws each letter as open strokes, one line wide, for marking parts on the plasma table or the laser. It has capitals, digits and shop marks (- . , / : ' " ( ) + = # ° % ?); small letters are drawn as capitals, except x, which stays small for sizes such as 2 x 4. Its letters make no profiles.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.text}}
