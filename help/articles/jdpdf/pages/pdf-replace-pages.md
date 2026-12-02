---
program: jdpdf
area: PAGES
kind: command
commands: [replace-pages]
keywords: [swap sheet, revised sheet, update sheet, new revision sheet]
related: [pdf-compare, pdf-guide-sheet-sets, pdf-guide-compare]
order: 77
---
# Replace Pages

Swaps pages of the set for revised ones, keeping your markups, scales and sheet numbers.

## How to use it
1. Pick **Replace** in the ORGANIZE group on the PAGES tab. The pages you picked in the Pages panel are filled in.
2. In **Replace pages**, type the pages of this file to replace (page numbers or sheet numbers).
3. In **With**, pick **A PDF file - Browse…** or an open file. In **Its pages**, type the matching pages of the new file.
4. Check the pictures: the page as it is now, and the page that replaces it.
5. Choose the options and click **Replace**.

## Options
| Option | What it does |
| --- | --- |
| Keep my markups on the new pages | Your markups stay. |
| Keep each page's scale and sheet number | The scale and number carry over. |
| Cloud what changed | Compares the old and new page and clouds each change in the new one. |

## Tips
- The number of pages to replace must match the number of new pages, or the box says to make them match.
- It is one step: {{key:Ctrl+Z}} puts the old pages back.
- For a closer look at a changed sheet, use [Compare Revisions](cmd:compare).

## Where it is
{{ui:PAGES › ORGANIZE}}
On the ribbon the button is labeled **Replace**.

{{show:replace-pages}}
