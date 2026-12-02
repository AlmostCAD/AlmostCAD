---
program: jdpdf
area: MARKUP
kind: troubleshoot
keywords: [cannot edit text, drawn as lines, not letters, text will not change, outlined text, no text there, gray outline, scan, could not be changed, nothing changed, font licensed]
related: [pdf-guide-edit-pdf, pdf-edit-text, pdf-edit-paragraph, pdf-edit-objects, pdf-text, pdf-replace]
order: 80
---
# This text cannot be retyped

Here are the messages the Edit PDF tools give, and what you can do.

## "This text is drawn as lines, not letters: it can be moved or deleted, not retyped"
The words are not letters in the file. Some programs draw them as outlines, or the font has no letter map. The tool has no letters to change. When you point at it, the line at the bottom says so, or the text shows a gray outline.

What to do:
- Cover it with new words. Use [Replace Text](cmd:replace) or [Text Box](cmd:text), which are markups on top.
- Or take it out with [Edit Objects](cmd:edit-objects): select it and press {{key:Delete}}. Then write the new words with [Add Text](cmd:add-text).
- Or print the drawing again from the program that made it, with its text kept as text.

## "No text there: Edit Text changes the drawing's own text (a scan has none)"
You clicked where the page has no text. A scan is a picture: it has no text to retype. Click on the words, or use the markup tools above. (The message shows the name of the tool you are using.)

## "That text could not be changed here"
The change did not go through, so the text stays as it was. Use a markup instead: [Replace Text](cmd:replace) or [Text Box](cmd:text).

## "The text could not be changed: ..."
Something went wrong while the change was made. The rest of the message says what.

## "Nothing changed: ..." (Edit Objects)
The tool refused the change and says why. Some reasons:
- It has transparency (moving it would lose that).
- The path also sets the clip.
- A picture has no stroke or fill to change.
- An inline picture with decode settings cannot be cropped.

Pick something else, or change it with a markup.

## The panel says some letters could not be written
No font that can be used has every letter you typed. The nearest standard font was used, and a letter it does not have is written as ?.
- Pick another font in the **Font** list of the Properties panel. Fonts under **Installed** have more letters.
- The web version has no installed fonts.

## The panel says a font is licensed for viewing only
The font's maker does not allow it to be put into a PDF. A standard font is used instead. Pick a different font if the look matters.

## "That file is not a JPEG or PNG picture"
Add Image and Replace take JPEG and PNG files only. Save the picture as one of those first.

## See also
[Editing the PDF itself](help:pdf-guide-edit-pdf), [Edit Text](cmd:edit-text), [Edit Paragraph](cmd:edit-paragraph).
