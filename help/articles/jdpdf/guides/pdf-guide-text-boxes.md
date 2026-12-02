---
program: jdpdf
area: MARKUP
kind: guide
keywords: [text edit, edit text, change text, type on pdf, annotation text, edit words, typewriter]
related: [pdf-text, pdf-callout, pdf-cloud-plus, pdf-note, pdf-replace]
order: 13
---
# Typing text on a drawing

AlmostPDF lets you put words on a sheet and edit them any time. It does not rewrite the drawing's own printed text. To change printed words, mark them out and write the new ones next to them.

## Add words
1. Pick the tool for the job:
   - [Text Box](cmd:text) ({{key:T}}) for plain words.
   - [Callout](cmd:callout) ({{key:Q}}) for words with an arrow.
   - [Cloud with Note](cmd:cloud-plus) ({{key:Shift+C}}) for a revision cloud with a note.
   - [Note](cmd:note) ({{key:N}}) for a sticky note.
2. Click or drag on the sheet as the tool asks.
3. Type right on the sheet. The box looks and wraps the way it will print.
4. Finish with {{key:Ctrl+Enter}}, {{key:Esc}}, or a click outside the box.

If you type nothing, nothing is made. A Cloud with Note with no words keeps just the cloud.

## Edit words later
1. With the Select tool, double-click the text box, callout or Cloud with Note box.
2. Edit. The box stays in place. Finish the same way.
3. If you delete all the words, the text box is removed.

A box made by a click grows downward as you type. A box made by dragging keeps its size.

## Change how the words look
Select the box. In **Properties**, under Text: **Text color**, **Size** (6 to 72 pt), **Align** (left, center, right). The line color, **Fill** and line style are above. To set a default for new text, pick the tool and set it with nothing selected.

## Words that mark changes to the printed text
- [Strikeout](cmd:strikeout): draws a line through printed words.
- [Replace Text](cmd:replace): strikes the words and records the new words. Double-click to edit them.
- [Highlight Text](cmd:highlight-text): highlights words.

These need real text in the PDF. On a scan, drag a band across the words with Strikeout or Replace, or use the [Highlighter](cmd:highlighter).

## Quick edits on other markups
Double-click with the Select tool:
- a **Note** opens it;
- a **Dimension** edits its text (empty = the measured length);
- a **Revision Delta** edits the revision number;
- a **Symbol** with letters (FD, SD, AD, size tag) edits them;
- a **Stamp**'s text is in Properties.

## Tips
- {{key:Ctrl+S}}, {{key:Ctrl+O}}, {{key:Ctrl+P}} and {{key:Ctrl+W}} finish your typing and then run.
- Text boxes are saved as standard PDF text markups, so they open in other PDF programs.
- Copying printed words off a sheet is a different thing. See [Select Text](cmd:text-select).
