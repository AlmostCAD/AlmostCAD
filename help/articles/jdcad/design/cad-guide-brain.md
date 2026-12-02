---
program: jdcad
area: DESIGN
kind: guide
keywords: [brain, ai, local ai, ask the ai, agent, what to ask, plain words, how the brain works, undo the ai, stop the ai]
related: [cad-ai-brain, suite-local-ai, tk-guide-ask-ai, tk-guide-ai-fill, cad-guide-parameters]
order: 12
---
# Working with the brain

The brain is the big AI model on your own PC (set up in [Local AI](help:suite-local-ai)). The BRAIN panel lets you tell it what to do in plain words. It does the work with the same calls AlmostCAD gives Claude, so everything it does shows on screen and can be undone. The brain is in the desktop app only.

## How an ask goes
1. You type an ask and press Enter.
2. The brain is told to look first: it calls a tool that reads the design or the takeoff, and the panel shows the call and what came back. Before a modeling command it has not used, it looks up what the command takes.
3. It is told to make one change at a time, and look again.
4. It answers in a few sentences: what it found or what it changed.

Each line in the panel is one of these: your ask (the person icon), a tool call, what came back (the check mark), a problem (the red mark), or the brain's words.

## When it asks
The brain is told to ask you when the ask could go two ways, or when it would have to guess a size or a name, and never to pick a run for you when more than one could be meant. The question shows above the box. Answer it, or click **Skip** (or press Escape) to end that ask.

## What to ask
Good asks name the thing and the value:
- "Make W 30" (a parameter the design has; a name it does not have is a question for you, not a new parameter)
- "What is wrong with this design?" (it runs Fab Check and reads the findings back)
- "How much does Body1 weigh?" (in steel)
- "Set SA-3 to 14x10" or "change RA-1 to exhaust and make it 18x12"
- "Which rooms have no return?" (it reads the air devices with their rooms)
- "Is anything wrong with the takeoff?"
- "Add an 8x8 tee off SA-2 at 300, 120 on the left" (the point is in plan inches and has to be on the run, within 2 ft of one of its straights; left is looking along the run)
- "Make a 24 x 12 plate, 1/8 thick" (a sketch and an extrude) and then "put four 3/8 holes in it, 1 inch in from each corner"
- "Run 20 feet of 24x12 duct", "put a transition down to 18x12 on the end", "then a 90 degree radius elbow", "cap the end"

Asks the brain has no tools for: saving or exporting, deleting, drawings. It is not set up to move parts. Use the commands, or Claude through [AI Control](help:suite-ai-control), which has every tool.

## Taking it back
Every change is one undo step. Ctrl+Z takes back the last one (it works in the empty ask box too), and the panel's transcript shows what each step was, so you know how many to take back. **Stop** ends an ask at once, even in the middle of an answer; the words written so far stay in the panel, and what was done before it stays.

## Where it runs
The brain is the Brain job in {{ui:File › Preferences… › Local AI}}: LM Studio on this PC or on a machine on the shop's network. Nothing from a design or a drawing goes out on the internet. A 24 GB graphics card keeps the brain and the worker loaded together; a 12 GB card runs one at a time, so the first ask may wait while the brain loads; an 8 GB card gets no brain.
