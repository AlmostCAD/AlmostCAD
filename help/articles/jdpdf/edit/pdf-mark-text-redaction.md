---
program: jdpdf
area: MARKUP
kind: command
commands: [redact-search]
keywords: [redact text, find and redact, redact every, search and redact, black out a name everywhere]
related: [pdf-guide-content, pdf-mark-redaction, pdf-apply-redactions, pdf-search]
order: 91
---
# Mark Text for Redaction

Finds a piece of text on the pages and marks every place it is written, ready for [Apply Redactions](cmd:apply-redactions).

## How to use it
1. Click **Mark Text** in the REDACT group on the MARKUP tab.
2. Type the text: a name, a number, an address. It is plain text, found letter for letter (spaces between words count as one).
3. Tick **Match case** to find only the same capitals, and **Whole words** to skip places where it is part of a longer word.
   Tick **Pattern** to use the wildcards of [Find by Pattern](cmd:find-pattern): `*` any run of letters, digits and signs within a tag, `?` one of them, `#` one digit. `$*` marks every dollar figure ($1,250.00: a comma between digits stays inside), `SA-##` every SA- tag with two digits.
4. Type the **Pages** to look on (all of them at first), or click **This page**.
5. Click **Find**, or press {{key:Enter}} in the text box. Each place found is listed with its page and sheet number.
6. Untick any place you want to keep, then click **Mark**.

All the marks are added as one undo step. Check them on the page, then apply them.

## Tips
- The words of a scan, or text drawn as lines, are found only after [Recognize Text (OCR)](cmd:ocr) has read the page.
- Invisible text counts too: a text layer under a scan is marked where its words are.
- The marks are ordinary redaction marks: move, resize or delete any of them before you apply.
- A page list that is not understood says what is wrong and how many pages the file has.

## Where it is
{{ui:MARKUP › REDACT}}

{{show:redact-search}}
