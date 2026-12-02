---
program: suite
area: Troubleshooting
kind: troubleshoot
keywords: [claude not connecting, other ai app, node, cannot find almostcad.exe, ai control not working, claude desktop doesn't see almostcad, mcp, add to claude desktop, not added yet, ai control off, claude can't find almostcad, tools missing, did not answer in time, claude config]
related: [suite-ai-control, suite-preferences, suite-troubleshoot-did-not-answer, suite-web-version]
order: 40
---
# Claude is not connecting to AlmostCAD

You asked Claude to work in AlmostCAD and it cannot reach the program, or AlmostCAD does not appear among Claude's tools. Check these in order.

## 1. Is AI control on, and is AlmostCAD added?

1. In AlmostCAD, open File > **Preferences…** > **AI Control**.
2. Read the **Status** row.
   - **On · (n) calls from Claude this session**: AlmostCAD is listening. Go on to step 3.
   - **Off**: tick **Let Claude drive AlmostCAD through the Claude Desktop app**, then press **OK**.
   - **AI control needs the AlmostCAD desktop app**: you are in a copy that cannot do it. The web version never can. See [The web version](help:suite-web-version).
3. Read **Connection**. If it says **Not added yet**, press **Add to Claude Desktop**.

## 2. Quit Claude Desktop and open it again

After adding, Claude Desktop only reads its list of programs when it starts. Quit it completely (not just close the window), then open it. Look for AlmostCAD (it may show as "jdcad", its internal name) among the tools.

## 3. The add button gave an error

| Message | What it means |
| --- | --- |
| (file) is not valid JSON, so it was left alone. Fix or remove it, then try again. | Claude Desktop's settings file is damaged. AlmostCAD will not touch a file it cannot read. Fix or remove it, then press the button again. |
| (file) does not hold a JSON object, so it was left alone. | Same idea: the file is not what Claude Desktop writes. |
| The bridge script is missing from this AlmostCAD build | The install is incomplete. Reinstall AlmostCAD. |

When it changes the file, AlmostCAD first saves a copy of it with `.jdcad-backup` and the time added to the name, in the same folder. If you use the Microsoft Store version of Claude, AlmostCAD adds itself to that version's settings file too.

## 4. Claude says AlmostCAD is open but AI control is off

Message: "AlmostCAD is open but AI control is turned off. Turn it on in AlmostCAD: Preferences > AI control." Tick the box and press OK.

## 5. Claude says AlmostCAD did not answer in time

The program is busy with something long, such as a big rebuild or export. Claude waits up to about 10 minutes for one call. Wait for AlmostCAD to finish, or check it is not stuck. See [A program says it did not answer](help:suite-troubleshoot-did-not-answer).

## 6. Claude says AlmostCAD is starting

"AlmostCAD kept saying it is starting; try again in a moment." AlmostCAD is still loading. If Claude had to open AlmostCAD, it waits up to about 90 seconds. If you see "AlmostCAD did not open its AI control within 90 s", an older AlmostCAD may be open without AI control: close it and ask again.

## 7. Another AI app says it cannot find AlmostCAD.exe

"AlmostCAD is not open, and this bridge cannot find AlmostCAD.exe to start it (it runs under Node.js). Open AlmostCAD, or set JDCAD_EXE to the path of AlmostCAD.exe, and ask again." The app runs AlmostCAD's bridge with `node`. AlmostCAD is not in its usual place, and it has not been opened since this update. Open AlmostCAD yourself and ask again: AlmostCAD saves where it is each time it starts. Or set the environment variable `JDCAD_EXE` to the full path of AlmostCAD.exe. See [AI control: Claude driving AlmostCAD](help:suite-ai-control).

## 8. Claude says a window is open

Claude will not interrupt you. If you see "AlmostCAD has the (name) window open", "A sketch is open for editing", or "The (command) command is open", finish that: close the window, press **Finish Sketch**, or press OK or Cancel. Then ask again.

## 9. After an update, Claude no longer finds it

When AlmostCAD updates, it refreshes its entry in Claude Desktop's settings by itself, but only if AI control is on and it was added before. Open Preferences > AI Control. If Connection says Not added yet, press **Add to Claude Desktop**, and restart Claude Desktop.

## Still stuck?

The app bar **Claude** button appears once Claude has made a call. If it never appears, no call is reaching AlmostCAD, so the problem is between Claude Desktop and AlmostCAD (steps 1 to 3). If it appears and shows failed calls, the activity list shows what failed.
