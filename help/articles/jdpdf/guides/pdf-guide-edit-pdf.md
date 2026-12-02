---
program: jdpdf
area: MARKUP
kind: guide
keywords: [edit pdf, edit the drawing, change pdf content, edit lines, edit pictures, retype text, move lines, delete lines, replace picture, font, drawn more than once]
related: [pdf-edit-text, pdf-edit-paragraph, pdf-add-text, pdf-edit-objects, pdf-edit-image, pdf-add-image, pdf-troubleshoot-cant-retype, pdf-guide-markups, pdf-guide-text-boxes]
order: 35
---
# Editing the PDF itself

A markup lies on top of the drawing. **Edit PDF** changes the drawing itself: its words, its lines and its pictures. It works on a PDF made by any program (a drafting program, Word, a scanner's software). The old words and lines are taken out of the page, not covered.

Use a markup when you are reviewing and the drawing must stay as it is. Use Edit PDF when the drawing itself has to change.

## Where the tools are
All six tools are in the {{ui:MARKUP › EDIT PDF}} group. While one of them is on, the markups on the page are dimmed so the drawing is easy to see.

| Tool | Key | What it does |
|---|---|---|
| [Edit Objects](cmd:edit-objects) | {{key:Shift+O}} | Select, move, restyle and delete the drawing's lines, shapes and pictures. |
| [Edit Image](cmd:edit-image) | {{key:Shift+J}} | The same for pictures only, with handles to resize, turn and crop. |
| [Add Image](cmd:add-image) | {{key:Shift+U}} | Put a JPEG or PNG picture into the page. |
| [Edit Text](cmd:edit-text) | {{key:Shift+X}} | Retype one line of the drawing's text. |
| [Edit Paragraph](cmd:edit-paragraph) | {{key:Shift+P}} | Retype a paragraph. It wraps inside its own box as you type. |
| [Add Text](cmd:add-text) | {{key:Shift+N}} | Write new text into the page. |

## Editing text
1. Pick **Edit Text** or **Edit Paragraph**. Point at the page: the line or paragraph under the pointer is outlined in orange. A gray outline means it cannot be retyped.
2. Click it and type. The words wrap live, using the real widths of the font.
3. Press {{key:Enter}} to keep the change. {{key:Shift+Enter}} starts a new line. {{key:Esc}} leaves it as it was.

Clearing the box and pressing {{key:Enter}} deletes the text.

The **Text** section of the Properties panel sets the Font, Size, Color, Style (Bold, Italic), Align and Line Spacing. With **Add Text** and nothing open, it sets how the next new text will look.

### Which font the new words use
The panel says it under the controls ("Written in ..."). The program looks in this order:
1. The font the file already has for that text, if it has every letter you typed.
2. An installed font of the same family and style.
3. A standard font close to it: Helvetica, Times or Courier, with bold and italic kept.
4. Any installed font that has the letters you typed (accents, symbols).
5. The nearest standard font. A letter it does not have is written as ?, and the panel says some letters could not be written.

You can pick a font yourself in the **Font** list. It groups them as **This File**, **Installed** and **Standard**. The web version has no installed fonts: only the file's own and the three standard ones.

A font whose license is for viewing only is never put into the file. The panel tells you, and a standard font is used.

## Editing lines and pictures
With [Edit Objects](cmd:edit-objects), click a line, shape or picture. Drag a box to take several: left to right takes what is wholly inside, right to left takes what it touches. The Properties panel then has:
- **Path**: Line color, Line weight, Line style, Line ends, Corners and Fill.
- **Arrange**: To Front, To Back, Group, Ungroup and Select Same.
- **Image**: for one picture: Replace, Crop, Flip, Rotate and Save Image.

Drag a selected object to move it. The arrow keys nudge it, {{key:Shift}} with an arrow nudges 10 steps. {{key:Delete}} removes it.

## A drawing used more than once
Some drawings are one drawing shown several times on the page (a symbol or a block). When you change one of them, a box called **Drawn More Than Once** asks:
- **Change All** (it shows the count, for example Change All 4): every copy changes.
- **Only This One**: this copy becomes different from the others.
- **Cancel**: nothing changes.

The panel warns you first ("Part of a drawing used 4 times"). Retyped text changes only the copy you clicked, and it does not ask.

## What cannot be retyped
Some text has no letters in it. It was drawn as lines (some programs do this when they print), or it comes from a font with no letter map. You can still select it with Edit Objects, move it or delete it. To write over it, use [Text Box](cmd:text) or [Replace Text](cmd:replace) as a markup. See [This text is drawn as lines](help:pdf-troubleshoot-cant-retype).

A scan is a picture. It has no text to retype.

## Undo and Save
- Every change is one step in [Undo](cmd:undo), however many things it moved.
- The change is in the open file only. [Save](cmd:save) writes it into the PDF.
