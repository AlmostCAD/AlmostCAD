---
program: jdpdf
kind: command
commands: [paste]
keywords: [ctrl v, paste markup, paste picture, paste snapshot]
related: [pdf-copy, pdf-snapshot, pdf-paste-image]
order: 15
---
# Paste

Pastes markups you copied, or a picture, onto the page you are looking at.

## How to use it
1. Copy markups ({{key:Ctrl+C}}), take a [Snapshot](cmd:snapshot), or copy a picture in another program.
2. Go to the page you want to paste on.
3. Press {{key:Ctrl+V}}, or right-click empty paper and pick **Paste**.

## What gets pasted
Paste takes the newest of these:
- the markups you last copied or cut (the pasted ones are selected);
- the last Snapshot you took;
- if you have copied neither, a picture on the system clipboard.

## Tips
- Pasting onto the same page you copied from puts each paste a little further down and to the right, so copies do not sit on top of each other. On a different page they land at the same spot.
- Pasted markups are new markups. They get a fresh creation date and are not linked to the originals.
- For a quick copy of the selected markups on the same page, use [Duplicate](cmd:duplicate).

## Where it is
{{ui:Right-click menu}} · key {{key:Ctrl+V}}

{{show:paste}}
