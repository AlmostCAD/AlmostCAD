---
id: vec-recovery
title: Recovering unsaved work
program: jdvector
area: Files
kind: troubleshoot
keywords: [autosave, recover, crash, lost work, unsaved, power loss, recovery copy, discard]
related: [vec-guide-files, vec-prefs, vec-open-with, suite-recovery]
order: 45
summary: AlmostVector keeps a copy of unsaved work and offers it back after a crash.
---
# Recovering unsaved work

While a drawing has unsaved changes, AlmostVector writes a copy of each drawing that has unsaved changes every 5 minutes. It writes only when the drawing changed since the last copy.

## After a crash
1. Start AlmostVector again.
2. For each copy a box headed **Recover unsaved work** says "AlmostVector found a copy of (name) that was not saved (autosaved (time)). Open it?"
3. Click **Recover** to open the copy (each recovered drawing opens in its own tab), or **Discard** to delete it. Closing the box keeps the copy for next time.

A recovered drawing is still unsaved. Save it to keep it.

If you had already started drawing before the box came up, it waits and asks again next time. A copy that cannot be read is cleared.

## When copies go away
- Saving the drawing deletes its copy.
- Closing a drawing deletes its copy. Saving a drawing deletes its copy too.

## Change how often
Open {{ui:Edit › Preferences…}} and set **Autosave every (minutes)** under **Saving**. 0 turns it off. A copy of unsaved work is kept this often.

> Tip: Press {{key:Ctrl+S}} often. A recovery copy is a safety net, not a replacement for saving.

See also [Recovery in the suite](help:suite-recovery).
