---
program: suite
area: Settings and updates
kind: guide
keywords: [local ai, ai, lm studio, models on this pc, brain, worker, qwen, server, port, shop network, set up models, test, expert layers, score, ai fill, ask ai, gpu, graphics card]
related: [suite-preferences, cad-ai-brain, cad-guide-brain, tk-guide-ask-ai, tk-ai-fill, tk-guide-ai-fill, suite-ai-control]
order: 55
---
# Local AI: the models on your own PC

AlmostTakeoff's **Ask AI…** and **AI Fill…** ask an AI model to read part of a sheet, and the Brain panel in AlmostCAD asks one to look at or change a design. The model runs on a computer in your shop, through LM Studio. Nothing from a drawing leaves your network. **Preferences › Local AI** says which computer and which models.

Local AI is in the desktop app only. The web version has no page for it.

## The two jobs
| Job | What it does | The model |
| --- | --- | --- |
| Brain | Plans and calls the tools. The big model. This is what the [Brain](help:cad-ai-brain) panel in AlmostCAD uses. | Qwen 3.5 35B-A3B |
| Worker | Reads a piece of a sheet and fills a row. This is what Ask AI and AI Fill use. | Qwen 3.5 9B |

The worker reads pictures itself. You do not need a separate picture model.

## Set it up once
1. Install LM Studio on the computer that will run the AI, and start its server from the Developer tab. It uses port 1234 unless you change it.
2. In AlmostCAD, open File › **Preferences…** and click **Local AI**.
3. The **This PC** line says what your graphics card can run. A 24 GB card keeps the brain and the worker loaded together. A 12 GB card runs one at a time. An 8 GB card runs the worker only. A card with less memory than that, or no NVIDIA card, gets no models set up, and the line says so.
4. Click **Set Up Models…**. AlmostCAD asks LM Studio to download what is missing and load each model where it belongs. The line beside the button shows the progress, and the button says **Stop** while it works. When it is done, the line says "Ready: brain, worker", the Model boxes name the models that were set up, and a message says the models are loaded. On a 12 GB card only the worker stays loaded.
5. Click **OK**.

If LM Studio is not running, Set Up says "LM Studio does not answer at …" with what to do.

## Brain and Worker
Each has:
- **Server**: the port of LM Studio on this PC, for example 1234, or machine:port for a computer on the shop's network, for example 192.168.1.20:1234. Blank means LM Studio on this PC, port 1234. An address on the internet is refused: the box turns red and says why when you point at it.
- **Model**: the model loaded in LM Studio to ask. **The first that fits (automatic)** picks one of the models loaded in LM Studio at each ask. Click **Test** to list them. A model that is only downloaded is never asked: LM Studio would load it with its own settings, and a 27B model at its default context is 45 GB. Load it in LM Studio yourself (a 16384 context fits), or let Set Up Models… load the two jobs.
- **Status** and **Test**: Test asks the server and says what answers, for example "LM Studio 0.4.25 at this PC:1234 · 2 models loaded · asks qwen3.5-35b-a3b_moe". The count is what LM Studio has loaded; text embedding models are not counted: they cannot read a picture.

The brain also has **Expert layers**: how much of the big model stays in your computer's RAM instead of on the graphics card. 20% fits a 32 GB card, 40% a 24 GB card, 60% a 12 GB card, 80% an 8 GB card. The box follows your card until you choose a share yourself. More in RAM is slower but fits.

## Waiting
**Give up after (seconds)**, under **Waiting (how long to wait for the AI)** at the bottom of the page, is how many seconds with nothing from the AI end a question. It is a whole number from 1 to 600. It starts blank, which means the standard 60 (the box's hint says "60 (standard)"); clear it to go back to 60. A number outside that, or one with a fraction, turns the box red, and pointing at the box says why; the last good value is kept. Every program reads this one setting: AlmostTakeoff's **Ask AI…** and the [Brain](help:cad-ai-brain) panel. When the time runs out, the question ends and what the AI had written so far is kept. Before its first word the wait is longer: 180 seconds, or the Give up after time if that is longer, because the model reads the picture or the conversation first. Click **OK** to save it.

AlmostTakeoff used to keep this time in a hidden setting of its own. The first time it starts, a value found there is moved into this box, so a time you had chosen is not lost.

## Score
The **Score** line says how the worker did the last time you scored it on rows you corrected yourself, for example "worker read 9 of 12 corrected values right, 1 left blank on Sample Set.pdf (10/24/2026)". Before any score it says "Not scored yet: AlmostTakeoff > REVIEW > AI Fill > Score it on the rows you corrected". You score it in AlmostTakeoff: [AI Fill and the score](help:tk-guide-ai-fill).

## Tips
- Ask AI and AI Fill use the worker. Their **Server…** button changes the same setting as this page.
- Ask AI and the Brain panel show the AI's words as it writes them. **Stop** in either one drops the connection and keeps the words so far.
- The AI only reads. It never counts. What it fills in stays marked to check until you accept it.
- A second, smaller graphics card in the same PC is left out, so the model does not spill onto it.
