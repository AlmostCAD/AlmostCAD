---
id: vec-troubleshoot-plasma-gaps
title: The plasma table's software reads my drawing with gaps
program: jdvector
area: Files
kind: troubleshoot
keywords: [gap, open contour, open outline, not closed, will not cut, plasma, dxf, close gaps, join, average, 0.01]
related: [vec-guide-dxf, vec-guide-export, vec-guide-group, vec-guide-selection]
order: 102
summary: Open outlines in a DXF, how Close gaps under works, and how to close an outline for good.
---
# The plasma table's software reads my drawing with gaps

A cutting program wants closed outlines. If two ends of an outline do not quite meet, it sees a line, not a part.

## What AlmostVector already does
When you export a DXF, an open outline whose two ends are **closer than 0.01"** is closed for you. That is the **Close gaps under** setting in the export window. Zero turns it off and leaves every outline as drawn.

## Find the open ones
After the file is written, the **DXF REPORT** lists **Closed outlines**, **Open outlines** and **Gaps closed**. If there are open outlines it adds: "n outlines are open: lines, not closed parts. Most cutting programs will not cut an open outline as a part."

## Fix an open outline
1. Select the open path.
2. Pick {{ui:Object › Path › Close}}. If the ends are two separate paths, select the end points with the Direct Selection tool and use **Join** ({{key:Ctrl+J}}).
3. If the ends are almost together but do not meet, select both points and use {{ui:Object › Path › Average…}} (choose **Both** to bring them to one spot), then Join. **Join and Average** does both in one step.
4. Export again.

If the gap is a little over 0.01" you can instead raise **Close gaps under** in the export window, for example to 1/32".

## Other causes
- A path cut with the Scissors, or points deleted with the {{key:Delete}} key, is left with a gap. The Delete Anchor Point tool closes over the gap instead.
- Two shapes that overlap are two outlines. Use Pathfinder's **Unite** to make them one outline. See [Pathfinder](help:vec-guide-pathfinder).

> Tip: Check the DXF REPORT every time. It takes a second and it is the quickest way to know the table will see closed parts.
