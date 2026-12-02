---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.clashCheck]
keywords: [clash check, clash detection, clashes, interference, hits, beam, pipe, clearance, accept clash, coordination, other trades, hard clash]
related: [cad-guide-takeoff-coordinate, cad-takeoff-loadmodel, cad-takeoff-modelplacement, cad-guide-takeoff-checks, cad-takeoff-check]
order: 113
---
# Clash Check…

Checks the duct against the other trades' models you loaded with [Load Model…](cmd:takeoff.loadModel): what the duct hits, and what comes closer than the clearance you set. What it finds goes in CHECKS.

## How to use it
1. Build the takeoff ([Build All](cmd:takeoff.all)) and load a model.
2. Click {{ui:TAKEOFF › CHECK › COORDINATE › Clash Check…}}. The **CLASH CHECK** window opens. It says which models and trades are shown: those are what it checks.
3. Set **Clearance**: the room to keep clear around the duct. With 0, it lists only what the duct hits.
4. Click **Check**, or press {{key:Enter}}. The CHECKS list opens and the view goes to the first clash. A message says how many it found.

## What it finds
| In CHECKS | What it means |
| --- | --- |
| "SA-1 16×12 hits W12X26 (beam)", a problem | The duct runs into it. The line under it gives the trade, the model and how far in, such as "3" into it". "It runs inside it" means the piece is wholly inside, such as a duct buried in a wall. |
| "SA-1 16×12 is within 2" of … (pipe)", to check | It does not hit, but it is closer than the clearance. The line under it says how far off, or "touching". |
| "Accepted: …", a note | A clash you accepted. |

- Click a clash to go there. The view flies to it, and what it hits lights up red, even through other things.
- An overlap of 1/8" or less only touches: a duct sitting on a slab is no clash. With a clearance, it is listed as touching.
- Each piece of duct and each element it hits is listed once, where it goes in deepest.
- What is hidden is not checked: a model's eye or a trade's eye in the browser's **Models** folder.
- It checks straight duct, risers and drops, elbows, transitions, VAV boxes, in-line accessories such as dampers, and units. Air devices, flex and hangers are not checked.
- The check runs again by itself after every edit, so the list stays up to date. The clearance is kept with the design (one step in Undo when it changes).

## Accepting a clash
Some clashes are fine as they are, such as a duct through a sleeve that is drawn as solid. Pick the clash in CHECKS, then click **Accept** under it. It becomes a note, "Accepted: …", and the design remembers it. Click **Not Accepted** to check it again. In the browser, right-click the clash under **Problems**, **To check** or **Notes** for **Accept** and **Not Accepted** too.

## Good to know
- Clash Check… is grayed out until a model is loaded.
- "Nothing built yet: build the takeoff first (BUILD > Build All)" means nothing is built.
- "No model or trade is shown to check against" means every model, or every trade in them, is hidden, or no model could be read yet.
- If a model is still being read, the message says so: check again when it is in.
- Turn this check off in [Takeoff Standards](cmd:takeoff.standards): **Clear of other trades**.

## With AI control
An AI app connected through AI control can run the clash check with its own clearance, get each clash with how deep it is and what it hits, and accept clashes. See [AI control](help:suite-ai-control).

## Where it is
{{ui:TAKEOFF › CHECK › COORDINATE}}

{{show:takeoff.clashCheck}}
