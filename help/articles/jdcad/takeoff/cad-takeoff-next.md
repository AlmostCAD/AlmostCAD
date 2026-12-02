---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.next]
keywords: [go to problem, next error, jump to problem, fly to problem, previous problem, find problem]
related: [cad-guide-takeoff-checks, cad-takeoff-check, cad-takeoff-tags]
order: 300
---
# Next Problem

Goes to the next problem the checks found. The view flies there and the problem is picked.

## How to use it
1. Click **Next Problem**, or **Go to Problem** in the TAKEOFF panel.
2. The view goes to the problem and the list picks it. The panel shows what is wrong.
3. Fix it, then click **Next Problem** again.

## Tips
- It goes through the problems and warnings first. It skips plain notes, unless notes are all there is.
- It goes round: after the last problem it comes back to the first.
- **Previous Problem** is in the menu of the PROBLEMS group.
- If there is nothing, a message says "No problems found — every check passed." or that nothing was found so far.
- Press {{key:Esc}} to let go of the picked problem.

## Where it is
{{ui:TAKEOFF › CHECK › PROBLEMS}}

{{show:takeoff.next}}
