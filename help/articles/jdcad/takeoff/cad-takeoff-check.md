---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.check]
keywords: [run checks, check takeoff, errors, warnings, qa, validate, problems list]
related: [cad-guide-takeoff-checks, cad-takeoff-next, cad-takeoff-tags, cad-guide-takeoff-standards]
order: 290
---
# Check Now

Runs the checks on what is built and shows the list of problems.

## How to use it
1. Click **Check Now**.
2. The TAKEOFF panel opens on the **Problems** list, headed CHECKS.
3. A message gives the count: "N problems · N to check · N notes".
4. Click a problem in the list to go to it.

## What it checks
| Check | What it looks for |
| --- | --- |
| Connections | Open ends, taps that miss their main, boxes and diffusers that are not fed |
| Fits the ceiling | Duct hanging below the ceiling or running into the structure |
| Duct lines crashing | Two separate duct lines in one place |
| Clear of other trades | Once another trade's model is loaded and shown: duct that hits what is shown of it, or comes within the clearance ([Clash Check…](cmd:takeoff.clashCheck)) |
| Air flow adds up | A box against its diffusers, air speed |
| Counts vs schedules | Boxes, air devices and rooms against the schedules |
| Hangers | Once the takeoff has hangers: gaps over the spacing, lines with none, hangers past your hanger tables or off their duct, rods through other duct |
| Make-up air | Once you have made zones in [Make-Up Air…](cmd:takeoff.makeup): make-up air outside the band round a zone's exhaust |
| Rated walls | A duct that goes through a fire-rated wall (a loaded model's, or one you marked with [Mark Rated Wall…](cmd:takeoff.markWall)) with no damper of the wall's kind in its line at the wall; the row has an **Add Fire Damper** button |

## Tips
- The checks also run by themselves while it plays and after every edit.
- "No problems found — every check passed." means all is built and all is well.
- "Nothing found so far — the checks finish when everything is built." means keep going. Use **Build All**.
- Turn checks on or off in [Takeoff Standards](cmd:takeoff.standards).

## Where it is
{{ui:TAKEOFF › CHECK › PROBLEMS}}

{{show:takeoff.check}}
