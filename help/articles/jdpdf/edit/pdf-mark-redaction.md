---
program: jdpdf
area: MARKUP
kind: command
commands: [mark-redaction]
keywords: [redact, redaction, black out, hide a name, remove information, mark for redaction, privacy, sensitive]
related: [pdf-guide-content, pdf-mark-text-redaction, pdf-apply-redactions, pdf-guide-markups]
order: 90
---
# Mark for Redaction

Marks an area of the page to be taken out for good. A mark only shows what will go: nothing is removed until you use [Apply Redactions](cmd:apply-redactions).

## How to use it
1. Click **Mark Area** in the REDACT group on the MARKUP tab, or press {{key:Shift+R}}.
2. Drag a box over what has to go: a name, a phone number, a price, part of a picture.
3. The mark appears as a red outline with a light red wash. Mark as many areas as you need, on any page.

Each mark is one undo step.

## Reviewing the marks
A mark is a markup, so you can check it before anything is removed:
- It is listed in the [Markups List](cmd:markups-table) and the Markups panel as **Redaction**.
- With [Select](cmd:select), click a mark to move it, drag its corners to resize it, or press {{key:Delete}} to take it off.
- Save keeps the marks in the file as standard redaction marks, so they open again here as marks. Other PDF programs list them as redaction marks too.

## Tips
- Draw the box a little bigger than the words. A letter is taken out when a quarter of it or its middle is under the mark.
- Linework and pictures under a mark are taken out too, not only text. A line that runs through the mark is cut where it crosses.
- To mark every place a word or number is written, use [Mark Text for Redaction](cmd:redact-search).

## Where it is
{{ui:MARKUP › REDACT}}

{{show:mark-redaction}}
