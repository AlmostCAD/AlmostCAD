---
id: vec-guide-arrange
title: Arrange, lock and hide
program: jdvector
area: Object menu
kind: guide
commands: [object.front, object.forward, object.backward, object.back, object.lock, object.unlockAll, object.hide, object.showAll]
keywords: [arrange, bring to front, send to back, stacking, order, forward, backward, lock, unlock, hide, show all, in front]
related: [vec-guide-layers, vec-guide-group, vec-guide-selection]
order: 24
summary: Put one object in front of another, and lock or hide objects so they cannot be picked or exported.
---
# Arrange, lock and hide

## Arrange
{{ui:Object › Arrange}} changes which object sits in front when they overlap. This matters for Pathfinder (Minus Front cuts what is in front out of what is behind).

| Command | Key |
| --- | --- |
| [Bring to Front](cmd:object.front) | {{key:Ctrl+Shift+]}} |
| [Bring Forward](cmd:object.forward) | {{key:Ctrl+]}} |
| [Send Backward](cmd:object.backward) | {{key:Ctrl+[}} |
| [Send to Back](cmd:object.back) | {{key:Ctrl+Shift+[}} |

You can also drag an object up or down in the [Layers](help:vec-guide-layers) panel.

## Lock and hide
| Command | Key |
| --- | --- |
| [Lock](cmd:object.lock) | {{key:Ctrl+2}} |
| [Unlock All](cmd:object.unlockAll) | {{key:Ctrl+Alt+2}} |
| [Hide](cmd:object.hide) | {{key:Ctrl+3}} |
| [Show All](cmd:object.showAll) | {{key:Ctrl+Alt+3}} |

- A **locked** object stays where it is: tools cannot pick it.
- A **hidden** object is not drawn and cannot be picked. **It is also left out of every export.**
- Unlock All and Show All are grayed out when nothing is locked or hidden.
- You can lock or hide a whole layer from the Layers panel.
