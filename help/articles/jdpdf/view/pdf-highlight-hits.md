---
program: jdpdf
area: VIEW
kind: command
commands: [highlight-hits]
keywords: [highlight all, highlight search results, mark every tag, highlight found text]
related: [pdf-find-pattern, pdf-search, pdf-highlight-text]
order: 99
---
# Highlight All Hits

Puts a highlight markup on every hit the Find pane lists, on every page.

## How to use it
1. Find what you want: [Find Text](cmd:search) or [Find by Pattern](cmd:find-pattern).
2. Click **Highlight All** in the Find pane, or **Highlight All** in the FIND group on the VIEW tab.
3. A message says "Highlighted N hits of <what you searched>".

One undo takes all of them off.

## What you get
- One highlight markup per hit, over the hit's own letters (turned text gets a turned highlight), in your Highlight Text style.
- Each one's comment says what it found ("Found: VAV-7"), so the Markups list shows them by tag.
- They are standard highlights: other PDF programs show them, and they reopen editable here.

## Tips
- With nothing found yet, the Find pane opens and a message says to find something first.
- A hit that already has a highlight in the same place is skipped, so clicking **Highlight All** twice does not stack a second highlight: the message says how many were highlighted already.

## Where it is
{{ui:VIEW › FIND}} · the Find pane

{{show:highlight-hits}}
