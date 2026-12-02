---
program: jductcam
area: Troubleshooting
kind: troubleshoot
commands: []
keywords: [almostcam stopped, did not answer, engine offline, retry, engine not answering, engine stopped, port in use, page did not load, black window, restart, try again, crash]
related: [cam-open-from-hub, cam-troubleshoot-python, cam-troubleshoot-not-found, cam-generate-job]
order: 132
summary: AlmostCAM stopped, did not answer, or shows ENGINE OFFLINE.
---
# AlmostCAM stopped

AlmostCAM has two parts: the screens you see, and an engine running on your PC. If the engine stops, the screens cannot build patterns or programs.

## What you may see

| Message | Where | Meaning |
| --- | --- | --- |
| AlmostCAM stopped | The tab | The engine stopped on its own. The line under it says why, with its exit code. |
| AlmostCAM did not answer on port … | The tab | The hub started the engine but nothing answered in 25 seconds. |
| AlmostCAM's page did not load (…) | The tab | The engine runs but its page would not show. |
| **ENGINE OFFLINE** with a **RETRY** button | The job bar | The screen cannot reach the engine. Nothing is cut or written until it is back. |
| ENGINE OFFLINE — the cut engine is not answering … | Cut Programs and Job Files | Same cause. No program or file list is shown, because nothing stands in for the real one. |
| the cut engine is not answering, so press RETRY when it is back | A message when you press GENERATE JOB | Same cause. Your takeoff is safe. |

## Steps

1. Press **Try Again** on the tab. This starts the engine again. When it is back, press **RETRY** in the job bar.
2. Read the line the tab gives. It is the last thing the engine printed.
3. If the line mentions a port that is already in use, another copy of AlmostCAM is still running. Close it, or change the **Port** on the Duct page of Preferences.
4. If the line mentions a missing module or file, the AlmostCAM folder may be damaged or only half copied. Copy the folder again.
5. If the engine stops again every time, start AlmostCAM with its start file in its own window and read the window. It prints the reason.

## What you lose

Saved jobs and the shop standards are on disk, so they are safe. The takeoff stays on the screen while the engine is offline. AlmostCAM also writes an autosave about a second after each change. If the page is lost, the next start shows **Previous session found** with **RESTORE**. Save the job anyway. See [Saving and opening jobs](help:cam-jobs-saving).

> Warning: While the engine is offline the Cut Programs tab shows no program. If you see sheets marked **STALE — LAST GOOD RUN**, the engine refused the job and those programs are from an earlier run. Do not cut from them.

## Tips

- Closing the AlmostCAM tab stops an engine the hub started. Open the tab again to start it.
- The engine listens only on your own PC. No other computer can reach it.
