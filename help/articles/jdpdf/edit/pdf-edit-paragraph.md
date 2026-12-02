---
program: jdpdf
area: MARKUP
kind: command
commands: [edit-paragraph]
keywords: [edit paragraph, retype paragraph, rewrap text, change notes, general notes, edit pdf text block, wrap text]
related: [pdf-guide-edit-pdf, pdf-edit-text, pdf-add-text, pdf-troubleshoot-cant-retype]
order: 61
---
# Edit Paragraph

Edit Paragraph retypes a whole paragraph of the PDF's own text. It keeps its box. The words wrap inside it as you type.

## How to use it
1. Click **Edit Paragraph** in the EDIT PDF group on the MARKUP tab, or press {{key:Shift+P}}.
2. Move over the page. The paragraph under the pointer is outlined in orange. A gray outline means it cannot be retyped.
3. Click it. A box opens on it with its words, all selected.
4. Type the new words. They wrap at the edge of the paragraph's box as you type.
5. Press {{key:Enter}} to keep them, or {{key:Esc}} to leave the paragraph as it was. Clicking away keeps them too. {{key:Shift+Enter}} starts a new line.
6. To take the paragraph out, clear the box and press {{key:Enter}}.

Undo puts the old words back. It is one step.

## Change how it looks
While the box is open, the **Text** section of the Properties panel changes the new words as you watch:
- **Font**, **Size** and **Color**
- **Style**: Bold and Italic
- **Align**: Left, Center, Right or Justify
- **Line Spacing**: a number from 0.8 to 3

The note under the controls says which font the words are written in. See [Editing the PDF itself](help:pdf-guide-edit-pdf).

## Tips
- The program works out the alignment and the line spacing from the old lines. Four or more lines that end at the same edge are taken as Justify.
- A paragraph with bold or italic in the middle of a line is written in the style of its first words.
- A table's cells or a list's rows that share a line can join into one paragraph. Use [Edit Text](cmd:edit-text) for one line of them.
- Text drawn as lines has no letters to retype. See [This text is drawn as lines](help:pdf-troubleshoot-cant-retype).
- Save the file to keep the change.

## Where it is
{{ui:MARKUP › EDIT PDF}}

{{show:edit-paragraph}}
