---
program: jdpdf
area: VIEW
kind: command
commands: [find-pattern]
keywords: [wildcard search, pattern, find tags, find all vav, search pattern, find equipment tags, number pattern]
related: [pdf-search, pdf-highlight-hits, pdf-guide-scans-images-print]
order: 99
---
# Find by Pattern

Finds every tag that fits a pattern, like every VAV box or every supply diffuser, across the whole set.

## How to use it
1. Press {{key:Ctrl+Shift+F}}, or click **Pattern** in the FIND group on the VIEW tab. The Find tab opens with **Pattern** ticked.
2. Type the pattern and press {{key:Enter}}:
   - **#** is one digit: VAV-# finds VAV-1 to VAV-9, SA-## finds SA-01 to SA-99.
   - **?** is one letter, digit or sign: FCU-#? finds FCU-7A.
   - **\*** is any run of them inside a tag: VAV-* finds VAV-1, VAV-12 and VAV-3A.
   - A backslash finds the sign itself: VAV-\# finds VAV-#.
3. Tick **Whole words** so VAV-# does not find the start of VAV-12. Tick **Match case** if you need it.
4. The list shows every hit with its page and sheet number (p. 3 · M-101) and the words around it. Click a hit to go there.
5. To mark them all, click **Highlight All**. See [Highlight All Hits](cmd:highlight-hits).

## Tips
- \* and ? stop at white space, brackets, commas, colons and quotes, so (VAV-9) finds VAV-9. A comma between two digits stays inside, so $* finds $1,250.00 whole.
- A pattern of only \* finds nothing: the box says "The pattern needs at least one letter, digit or #".
- Untick **Pattern** to search plain words again: then * ? # are just signs.
- It searches the text in the PDF. A scan has none until its text is recognized.

## Where it is
{{ui:VIEW › FIND}} · key {{key:Ctrl+Shift+F}}

{{show:find-pattern}}
