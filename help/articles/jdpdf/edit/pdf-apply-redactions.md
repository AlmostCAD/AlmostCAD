---
program: jdpdf
area: MARKUP
kind: command
commands: [apply-redactions]
keywords: [apply redactions, redact, remove for good, burn in redaction, black out, true redaction]
related: [pdf-guide-content, pdf-mark-redaction, pdf-mark-text-redaction]
order: 92
---
# Apply Redactions

Takes what is under every redaction mark out of the pages for good. It is removed from the file, not covered: the words cannot be found, selected or copied afterwards, by this program or any other.

## How to use it
1. Mark the areas with [Mark for Redaction](cmd:mark-redaction) or [Mark Text for Redaction](cmd:redact-search).
2. Click **Apply** in the REDACT group on the MARKUP tab.
3. The dialog says how many marks there are and on which pages. Choose:
   - **Fill color**: the color each area is filled with: one of the swatches, or any color from the last one. Black at first.
   - **Fill each area with this color**: untick it to leave the areas blank.
   - **Overlay text**: words written on each filled area, for example REDACTED. Leave it empty for none. It is written only when the fill box is ticked.
4. Click **Apply Redactions**.

## What is taken out
- **Text** under a mark, letter by letter. The rest of the line stays where it was. Invisible text (a text layer from Recognize Text) goes too.
- **Lines and shapes**: one wholly under a mark is deleted; one that crosses it is cut where it enters and leaves, and a filled shape loses the part inside.
- **Pictures**: one wholly under a mark is deleted; for one partly under it the pixels under the mark are painted the fill color and the picture is stored again. A picture that cannot be read is removed whole, and a message says so.
- **Markups and form fields** whose box touches a mark, and the page's thumbnail picture.
- A drawing used more than once on the page changes only where it is under the mark.
- On a tagged sheet, the tags' alt text and actual text over what was taken out are blanked, and a tag whose content is all gone is removed.

## The words elsewhere in the file
The words taken out of the pages also leave the rest of the file, so it does not give them away: the document's title, author, subject and keywords (Document Properties), bookmark titles, the comments and text of markups, and notes from other programs that hold them (those notes are deleted). The status line says what was cleaned.

## Undo and Save
Until you save, {{key:Ctrl+Z}} brings everything back in one step. After you save, the removed content is gone from the file and cannot be brought back. Keep a copy of the original if you may need it.

## Tips
- A form field the mark touches is removed whole, even the part outside the mark.
- Other form fields on a redacted page become part of the page: they can no longer be filled in.
- Look at the result before you save: the fill shows where content was taken out.

## Where it is
{{ui:MARKUP › REDACT}}

{{show:apply-redactions}}
