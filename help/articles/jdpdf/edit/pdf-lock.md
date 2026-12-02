---
program: jdpdf
kind: command
commands: [lock]
keywords: [freeze markup, protect markup, prevent move, lock]
related: [pdf-unlock, pdf-delete]
order: 20
---
# Lock

Locks the selected markups so they cannot be moved, reshaped, changed or deleted by accident.

## How to use it
1. Select the markups.
2. Right-click one and pick **Lock**. You can also tick **Locked (can't be moved or changed)** in the Properties panel.

## What a locked markup still allows
- You can still set its **Status** and add **Replies**, so a reviewer can answer a locked markup.
- It still shows in the Markups list.

## What it blocks
- Dragging, reshaping and nudging with the arrow keys.
- Changing its properties.
- {{key:Del}} and the Eraser skip it.

## Tips
- Lock the markups that mark the original design, and mark your changes with others.
- Click a locked markup and the pointer shows a hand, not the move cross.
- To work on it again, use [Unlock](cmd:unlock).

## Where it is
{{ui:Right-click menu}}

{{show:lock}}
