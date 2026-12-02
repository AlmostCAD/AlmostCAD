---
program: jductcam
area: Cut Programs
kind: reference
commands: []
keywords: [feed rate, cut speed, ipm, inches per minute, f word, gauge feed, torch speed, default feed, no feed, material feeds]
related: [cam-gcode-output, cam-materials, cam-shop-rules, cam-material-gauge]
order: 102
summary: Where the feed (F) in a cut program comes from, and what happens when a gauge has none.
---
# Feed rates

Each cut program has one feed, written once in the header as an F word. It is the cutting speed in inches per minute. Each sheet has its own program, so each sheet runs at the feed for its own gauge and material.

## Where the number comes from

For each sheet, AlmostCAM looks for the feed in this order and uses the first one it finds:

1. For stainless, black iron and aluminum: the feed for that gauge in **MATERIAL FEEDS** on Shop Standards.
2. The feed for that gauge in **FEED RATES BY GAUGE — GALV**. Galvanized starts here.
3. The default feed from the standards file (225 in the shipped file).

## When a gauge has no feed

If a sheet's gauge and material have no feed of their own, the sheet runs at the default feed. The job report says so:

"WARNING: 18 ga stainless has no feed in the standards - its sheets run at the default feed F225; add its feed (Shop Standards) and VERIFY on a test cut"

Add the feed on Shop Standards, then cut a test piece.

## Check it

1. Open the Cut Programs tab.
2. Each program in the left list shows its feed, such as F250.
3. Open the program. The third line reads F and the feed.
4. Compare with the feed your table runs for that metal.

## Tips

- The shipped feeds are neutral placeholders: 26 ga 300, 24 ga 250, 22 ga 200, 20 ga 175, 18 ga 150 and 16 ga 100. They are flagged VERIFY. Set the feed your table really cuts, and save it. The first-run guide has a step for this.
- Heavier gauge, slower feed: a quick sanity check on a changed number.
- A job with 24 ga and 22 ga pieces has separate sheets, and each runs at its own feed. The job report lists which sheets run at which feed.
