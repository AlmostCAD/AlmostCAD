---
program: suite
area: Settings and updates
kind: guide
keywords: [web version, browser, online, no install, chrome, edge, firefox, safari, offline, hosting, cloudflare pages, static site, save to file, download a copy, web app, chromebook, private site, sign in, sign-in, login code, cloudflare access, install as app, your sign-in has run out]
related: [suite-troubleshoot-web-save, suite-recovery, suite-preferences, suite-updates, suite-hub, suite-shortcuts]
order: 40
---
# The web version

The web version puts AlmostCAD, AlmostTakeoff and AlmostPDF in a web browser, with nothing to install. It is the same programs, in the same hub, with the same tabs, Home and {{key:Ctrl+K}} search.

**AlmostCAM and AlmostVector are not in the web version.** They are part of the desktop suite only.

## What is the same

- The hub with Home and the tab strip. Home has the Start cards, your recent files, Activity and What's New. It has no folders of your own (only **All recent files**) and no **Open** or **Import** buttons.
- {{key:Ctrl+K}} command search.
- Recovery copies of unsaved work.
- The Theme setting, and all the other Preferences pages that apply.
- AlmostTakeoff's **To AlmostCAD TAKEOFF** works.

## What is different

| On the desktop | In the web version |
| --- | --- |
| AlmostVector | Left out. Home does not show it. |
| AlmostCAM, **Send to AlmostCAM**, flat patterns and the nest from AlmostCAM | Left out. The SHOP blanks and an existing flat-pattern view say the desktop suite makes them. |
| AlmostTakeoff's **To AlmostCAM** and **Ask AI** | Left out. They talk to programs on the PC. |
| Claude driving AlmostCAD (AI control) | Left out. Claude Desktop is a program on the PC. |
| Check for Updates and installing | None. The site is always the newest version. |
| Preferences: Duct, AI Control, Local AI, Updates | Not shown. |
| {{key:Ctrl+Tab}} switches tabs | The browser keeps {{key:Ctrl+Tab}}. Click the hub's tabs. |
| Files on your drive | See below. |

The version number on Home reads "AlmostCAD (version) (web)".

## Files

In **Chrome and Edge**:
- **Open** picks a real file on your computer, and **Save** writes back into that same file.
- The browser remembers the file, so **Recent** opens it again. The browser asks once to allow it.

In **Firefox and Safari**:
- **Open** uploads a copy, and **Save** downloads a copy to your Downloads folder. It cannot write into the original.

If a save does not go back where you expect, see [The web version cannot save back to a file](help:suite-troubleshoot-web-save).

## Keep it as an app

In Chrome and Edge, the install button at the right end of the address bar puts the web version in its own window, with its own icon. On a Chromebook the icon goes in the launcher. If there is no button, use Chrome's menu > **Cast, save, and share** > **Install page as app**.

## Signing in to a private site

A copy of the web version can be kept private, so only the people on its list can open it. Such a site asks for your email first:
1. Type your email and select **Send login code**.
2. Type the code from the email (it is good for 10 minutes) and select **Sign in**.

Only an email on the list gets a code.

The sign-in lasts as long as whoever runs the site set it (a month, when it was set up as the web build's HOSTING.txt says). When it runs out, a bar says **Your sign-in has run out**:
- **Sign In Again** opens the sign-in in a new tab. Once you are in, that tab closes by itself (if it stays open, close it). Your work in the suite stays as it is.
- **Not Now** hides the bar. It comes back when you open a program, or when a part of the suite cannot load.

What you have used on this computer before still opens. A part you have not used here yet will not open until you sign in again: if a program did not open, close its tab and open it again after you sign in.

## What the browser keeps

Settings, recent files, recovery copies, My Appearances and My Environments are kept by the browser. Each browser on each computer has its own. A different browser, a private window, or cleared site data starts fresh. Save your work to a file you keep.

Recovery copies are written when you switch tabs and when you leave or hide the page.

## Working with no connection

After the first visit, the hub and each program you opened open without a connection, because the browser keeps a copy of what was used. Open each program once while online. The CAD engine is large, so open AlmostCAD the first time on a good connection. A new version shows the next time you visit while online.

## Putting it on the web

The web build comes as a folder of plain files named "site" with no server program. Any static web host takes it as it is. A preview server comes with it, started by "Preview AlmostCAD Web.bat", which opens the suite at `http://127.0.0.1:8480/` on your PC. Close the black window to stop it.

To put it online with Cloudflare Pages (free):
1. Sign in at dash.cloudflare.com with a free account.
2. Go to Workers & Pages > Create > Pages > Upload assets.
3. Name the project, for example "almostcad", drag the "site" folder in, and press Deploy.
4. It is up at `https://almostcad.pages.dev`. Your own domain can point at it later under Custom domains.

For a new version, upload the new "site" folder to the same project. People get it on their next visit.

To keep it private, so only the people you list can open it, follow **PUT IT ON THE WEB, PRIVATE** in the web build's HOSTING.txt. It puts Cloudflare Access in front of the site: an email sign-in, free for up to 50 people. The drawings never go to Cloudflare: it only sends the program, and files open on each person's own computer.
