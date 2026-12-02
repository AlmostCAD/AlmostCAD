---
program: jdpdf
area: MARKUP
kind: command
commands: [text-select]
keywords: [copy text, select words, text cursor, ibeam]
related: [pdf-highlight-text, pdf-search]
order: 26
---
# Select Text

Selects the words printed on the drawing so you can copy them.

## How to use it
1. Press {{key:Shift+T}}.
2. Drag across the text. The status bar says how many characters are selected.
3. Press {{key:Ctrl+C}} to copy them, then paste them into another program.

## Tips
- It only works on **real text** in the PDF. A scanned sheet is a picture, so there is nothing to select.
- Right-click on empty paper with text selected and pick **Copy Text** as another way to copy.
- The status bar also says "right-click to highlight". In the program the right-click menu only offers Copy Text. To highlight, use [Highlight Text](cmd:highlight-text).
- Find a word across the whole set with [Find Text](cmd:search).

## Where it is
{{ui:MARKUP › SELECT}} · key {{key:Shift+T}}

{{show:text-select}}
