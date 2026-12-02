---
program: jductcam
area: Getting started
kind: reference
commands: []
keywords: [tabs, screens, layout, takeoff tab, nest tab, cut programs tab, estimate tab, shop standards tab, job files tab, job bar, file menu, help menu, reset layout]
related: [cam-header-bar, cam-takeoff-screen, cam-nest-screen, cam-cut-programs-screen, cam-estimate-screen, cam-standards-screen, cam-job-files-screen, cam-jobs-saving]
order: 3
summary: The job bar, the FILE menu and the six tabs of AlmostCAM, and what each one is for.
---
# The six screens

The top of AlmostCAM is the **job bar**. Under it is a row with the **FILE** menu on the left and six tabs. Click a tab to switch. Everything you type stays put while you move between tabs.

## The job bar

The job bar holds the PROJ and JOB # boxes, the job totals and the **GENERATE JOB** button. It is on every tab. See [The job bar](help:cam-header-bar).

## The row under it

- **FILE** opens the menu to start, open, save and import a job. The job name sits beside it. A dot after the name means there are changes you have not saved. See [Saving and opening jobs](help:cam-jobs-saving).
- The tabs come in three groups with small labels: **DESIGN** (Takeoff), **CAM** (Nest and Cut Programs) and **SHOP DATA** (Estimate, Shop Standards and Job Files).
- On the right are **HELP** (it holds DIAGNOSTICS, which makes a zip of the logs to send when something goes wrong) and **RESET LAYOUT**. RESET LAYOUT puts every pane and window back to its first size and place.
- If the cut engine stops answering, a red **ENGINE OFFLINE** tag and a **RETRY** button show here. Your takeoff is safe. See [AlmostCAM stopped](help:cam-troubleshoot-stopped).

## The tabs

| Tab | What it is for |
| --- | --- |
| Takeoff | The fitting library, the list of items, the 3D preview, the flat patterns and the property boxes. See [The Takeoff screen](help:cam-takeoff-screen). |
| Nest | The pieces laid out on the coil, one sheet at a time, with tools to move and measure them. The tab name shows the sheet count, such as "Nest (2)". See [The Nest screen](help:cam-nest-screen). |
| Cut Programs | The real cut program of each sheet, line by line. See [The Cut Programs screen](help:cam-cut-programs-screen). |
| Estimate | Metal, accessories and labor priced from your shop rates. See [The Estimate screen](help:cam-estimate-screen). |
| Shop Standards | Every allowance, notch, feed and nesting number, your specs, and your company name. Locked until you unlock it. See [Shop Standards](help:cam-standards-screen). |
| Job Files | The files GENERATE JOB wrote, the shop reports, and recuts. See [The Job Files screen](help:cam-job-files-screen). |

## How the screens depend on each other

1. You change something on Takeoff.
2. After a short pause the engine rebuilds the flat patterns, the nest and the cut programs.
3. The job bar totals, the Nest tab, the Cut Programs tab and the Estimate tab update to match.

No cut file is written until you press GENERATE JOB. AlmostCAM does keep one rolling autosave copy of your job so a crash loses nothing. See [Saving and opening jobs](help:cam-jobs-saving).

> Tip: The Nest, Cut Programs and Estimate tabs are always live. You never need a separate "calculate" step.

## First time on a new install

A fresh install opens on the Shop Standards tab, on a **FIRST RUN — SET UP YOUR SHOP** guide. The job bar shows **NEUTRAL DEFAULTS — VERIFY BEFORE CUTTING** until your own numbers are saved. See [Getting started](help:cam-getting-started).
