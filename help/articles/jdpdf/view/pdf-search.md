---
program: jdpdf
area: VIEW
kind: command
commands: [search]
keywords: [search, find word, search text, ctrl f, look for]
related: [pdf-text-select, pdf-show-pages, pdf-find-pattern, pdf-highlight-hits]
order: 99
---
# Find Text

Finds a word or phrase in the text of every page.

## How to use it
1. Press {{key:Ctrl+F}}. The Find tab opens in the left panel.
2. Type the words and press {{key:Enter}}, or click **Find**.
3. Press {{key:Enter}} again for the next match, {{key:Shift+Enter}} for the previous one. Or use the arrows. Click any result in the list to go to it.
4. Tick **Match case** or **Whole words** if you need. Tick **Pattern** to search with wildcards (# a digit, ? one sign, * a run): see [Find by Pattern](cmd:find-pattern).
5. **Highlight All** puts a highlight markup on every hit: see [Highlight All Hits](cmd:highlight-hits).

## Tips
- It shows "N found" and highlights the matches on the sheets. If there are none, it says "Not found". Every hit is listed with its page, and its sheet number when it has one (p. 3 · M-101).
- It searches the text in the PDF. A scanned sheet has no text to find.
- Search a whole set for a tag like VAV-1 to see every sheet that mentions it.
- When you add, remove or move pages, the search runs again so the results stay right.

## Where it is
{{ui:VIEW › PANELS}} · key {{key:Ctrl+F}}
On the ribbon the button is labeled **Find**.

{{show:search}}
