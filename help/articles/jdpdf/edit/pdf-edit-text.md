---
program: jdpdf
area: MARKUP
kind: command
commands: [edit-text]
keywords: [edit text, change text, edit pdf text, fix typo, change words, replace text in pdf, delete text, edit drawing text]
related: [pdf-guide-edit-pdf, pdf-edit-paragraph, pdf-add-text, pdf-guide-markups, pdf-text, pdf-replace, pdf-troubleshoot-cant-retype]
order: 60
---
# Edit Text

Edit Text changes the PDF's own words. The old words are taken out of the page, not covered, and the new ones are written in their place.

## How to use it
1. Click **Edit Text** in the EDIT PDF group on the MARKUP tab, or press {{key:Shift+X}}.
2. Move over the page: the line of text under the pointer is outlined.
3. Click a line. A box opens on it with its words.
4. Type the new words. Press {{key:Enter}} to keep them, or {{key:Esc}} to leave the line as it was. Clicking away keeps them too. {{key:Shift+Enter}} starts another line, written under it.
   While the box is open, the **Text** section of the Properties panel shows the font, size and color, and changes them as you watch. It also has Style (Bold, Italic), Align and Line Spacing.
5. To take a line out, clear the box and press {{key:Enter}}.

Undo puts the old words back.

## What you get
- The new words start where the old ones did, at the same size, angle and color.
- They use the file's own font when it has every letter you typed. If not, an installed font of the same family is used, then the closest standard font (Helvetica, Times or Courier, bold and italic kept). The note in the Properties panel says which. You can pick another in the **Font** list. A letter no usable font has is written as ?.
- Turned text (a section label up the side, say) is edited along its own line.

## Tips
- It edits one line at a time. A paragraph is several lines.
- Text drawn as lines has no letters to retype: "This text is drawn as lines, not letters: it can be moved or deleted, not retyped" says so. A scan has no text at all. See [This text cannot be retyped](help:pdf-troubleshoot-cant-retype). Use [Text Box](cmd:text) or [Replace Text](cmd:replace) to write over it.
- Text in a block that is used in two places on the page (some title blocks) changes only the place you clicked.
- For a whole paragraph use [Edit Paragraph](cmd:edit-paragraph). For new words use [Add Text](cmd:add-text).
- Save the file to keep the change.

## Where it is
{{ui:MARKUP › EDIT PDF}}

{{show:edit-text}}
