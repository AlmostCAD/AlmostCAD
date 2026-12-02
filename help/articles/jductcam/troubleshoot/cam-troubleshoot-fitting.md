---
program: jductcam
area: Troubleshooting
kind: troubleshoot
commands: []
keywords: [fitting will not generate, nothing was written, not built yet, engine self-check, side too small, slant height too short, gauge not in table, aluminum 26, item dropped, zero size, preview only, est display only, cannot be cut, generate the rest, unknown seam, not in the shop standards]
related: [cam-generate-job, cam-fitting-library, cam-fitting-reference, cam-dimensions, cam-troubleshoot-nest]
order: 134
summary: A fitting that will not generate: what the messages mean and how to fix each one.
---
# A fitting that will not generate

The engine builds each item. If it cannot, it says so and starts the message with the item's name, such as "A-02: …".

## How you notice

- The item's row in JOB ITEMS shows a red line with the start of the message. Hover it for the whole message.
- The preview shows a banner: "A-02 cannot be cut — …. It is left out of the nest and the cut programs until it is fixed."
- When you press GENERATE JOB, the window **GENERATE THE REST?** lists the items that cannot be cut. **GENERATE THE REST** cuts everything else. The cut files and labels list the skipped items as NOT CUT.
- If the engine refuses the whole job, the Job Files tab shows **NOTHING WAS WRITTEN — …** with the reason.

## Find the item

1. Read the name at the start of the message. It is the item id.
2. Click that item in JOB ITEMS.
3. Fix it from the table below.

## The messages

| Message | Meaning | Fix |
| --- | --- | --- |
| "fitting type '…' is not built yet - it shows in the takeoff but no cut program can be made for it" | Your copy of AlmostCAM cannot cut that fitting yet. | Pick another fitting, or update AlmostCAM. See [The fitting library](help:cam-fitting-library). |
| "side too small for the bend radius" | The smaller side is too small for the metal thickness. | Make the duct bigger, or check the gauge. |
| "transition needs positive sizes and length" | One size or the length is zero. | Fill in every size, including Side B. |
| "panel …: slant height … too short for the end allowances/setbacks" | A Transition panel is too short for the two end connectors. | Lengthen the fitting, or use a smaller connector. |
| "seam … cannot form the transition corners" | The lock cannot close a transition. | Pick a lock from the list. |
| "gauge … not in table …" | The material has no such gauge. For example, aluminum has no 26 ga. | Pick another gauge or material. |
| "…: no … was given - this fitting needs its … (in inches)" | A size the fitting needs is missing. | Fill in the box the message names. |
| "unknown … '…' - it is not in the shop standards (use one of: …)" | A connector, lock or material is not in your Shop Standards. | Pick one from the list in the message. |
| "…: not in the nest - …" | The item built, but a piece is too big for the table. | Follow the fix in the message. See [A job that will not nest](help:cam-troubleshoot-nest). |
| "engine self-check failed: …" | The engine built a pattern that did not close properly. | Change a size slightly and try again. Report it with the sizes. |

## Questions, not errors

Some items are not refused. The engine asks you instead, in an amber box on the preview.

- A Two L piece too long for the table: **CUT AS 4 PANELS**, **KEEP AS IS** or **WHY…**.
- A face wider than the coil: **CENTERED**, **FULL SHEET + FILLER**, **AT…**, **KEEP AS IS** or **WHY…**.

Until you answer, that item is not cut. In the COMPUTED box the Engine row reads NOT CUT — PICK 4 PANELS OR A SHORTER JOINT, or NOT CUT — PICK WHERE THE STANDING SEAM GOES.

## An item that is left out with no message

An item with a zero or empty width, depth or length is **left out** of the nest and the cut programs. It still counts in the ITEMS total. An item with **Bought out** ticked is left out on purpose. Look for an item whose size boxes are empty.

## A tile that is only priced

A fitting with an **EST** tag is priced on the Estimate tab but not cut. The preview says **EST — DISPLAY ONLY**. A fitting marked **PREVIEW ONLY — NOT CUT YET** has no cut program. Neither is nested.

## Warnings that are not errors

These come out as WARNING lines in the job report. They do not stop the job:

- "unverified shop standard: …": a connector or lock you used is flagged VERIFY.
- "transition corner/taper details are inferred … VERIFY the first cut article."
- "WARNING: 18 ga stainless has no feed in the standards - …": the sheet runs at the default feed. Add the feed.
- "WARNING: manual layout ignored - items changed; re-nested automatically".

Cut a first article for any fitting with a warning.

## Tips

- A message that reads "the cut engine is not answering" is not about the item. See [AlmostCAM stopped](help:cam-troubleshoot-stopped).
