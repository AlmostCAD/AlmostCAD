---
program: jdpdf
area: MARKUP
kind: command
commands: [add-text]
keywords: [add text, new text, write text on pdf, type on drawing, add words to the drawing, add note to pdf content]
related: [pdf-guide-edit-pdf, pdf-edit-text, pdf-edit-paragraph, pdf-text]
order: 62
---
# Add Text

Add Text writes new words into the PDF itself, as part of the page. It is not a markup: it does not show in the Markups list and cannot be moved as a markup.

To put a note over a drawing that must stay as it is, use [Text Box](cmd:text) instead.

## How to use it
1. Click **Add Text** in the EDIT PDF group on the MARKUP tab, or press {{key:Shift+N}}.
2. On the page, click where the words go. Or drag a box for them to wrap in.
3. Type. Press {{key:Enter}} to keep the text, {{key:Shift+Enter}} to start a new line, or {{key:Esc}} to throw it away.
4. Clicking away also keeps it. Nothing is added if the box is empty.

A click gives one line that runs on as you type. A dragged box wraps the words at its right edge.

## Choose how it looks
Set the **Text** section of the Properties panel before you click, or while you type:
- **Font**: This File, Installed or Standard fonts
- **Size**, **Color**, **Style** (Bold, Italic), **Align** and **Line Spacing**

New text starts as Helvetica, 12 pt, black, left aligned, with a line spacing of 1.2. What you choose is remembered for the next new text.

The note under the controls says which font is written into the file. If it has to use a standard font, or a letter is missing, the note says so.

Undo takes the text out again. It is one step.

## Tips
- On a turned sheet, the text is written the way the sheet looks on screen.
- Save the file to keep the text.
- See [Editing the PDF itself](help:pdf-guide-edit-pdf) for how the font is chosen.

## Where it is
{{ui:MARKUP › EDIT PDF}}

{{show:add-text}}
