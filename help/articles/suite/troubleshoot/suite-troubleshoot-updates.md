---
program: suite
area: Troubleshooting
kind: troubleshoot
keywords: [update not showing, no update, up to date but new version, banner missing, update stuck, downloading forever, check for updates fails, update error, cannot update, old version, restart and update missing, update address could not be found]
related: [suite-updates, suite-troubleshoot-feed-server, suite-preferences, suite-recovery]
order: 10
---
# An update does not show

You know a new version is out, but AlmostCAD does not offer it. Work down this list. The first step tells you most of what you need.

## 1. Ask it, and read the answer

1. In AlmostCAD, choose Help > **Check for Updates…**. (On Home you can press **Check for Updates** instead.)
2. Read the message and the **Status** line on the page that opens.

Here is what each answer means.

| It says | What it means and what to do |
| --- | --- |
| AlmostCAD (version) is up to date | AlmostCAD looked and found nothing newer at its update address. Go to step 2. |
| AlmostCAD (version) was found: it downloads in the background | It is on the way. Wait for the banner on Home. |
| Updates come with the installed AlmostCAD (this copy runs from its source) | This is not the installed program, so it cannot update itself. Install the real one. |
| Updates are for AlmostCAD on Windows | Updates only run on Windows. |
| This copy of AlmostCAD has no update address. Set one in Preferences > Updates. | The **Update address** is blank and the copy came without one. Type the address, or ask whoever installed it. |
| The update address must start with http:// or https:// | Fix the address on the Updates page. |
| An http:// update address can only be this PC (http://127.0.0.1:8475/): any other address must start with https:// | You typed an `http://` address of another PC. Use an `https://` address, or `http://127.0.0.1:8475/` for the update server on this PC. |
| A folder needs a web address… | You typed a folder such as `C:\Updates`. Updates need a web address: this PC's own `http://127.0.0.1:8475/` or an `https://` address. See [The update server](help:suite-troubleshoot-feed-server). |
| Nothing answered at the update address (is the update server running?) | The update server is stopped, or it is another PC that is off. Start it. See [The update server](help:suite-troubleshoot-feed-server). |
| The update address could not be found (check the address and the network) | The address is misspelled, or the name does not resolve on this network. |
| The update address did not answer in time | The server or the network is slow or blocked. Try again. |
| This PC is not connected to the network | Connect, then check again. |
| No AlmostCAD update was found at the update address | The server answers but has no update file in its folder yet. Whoever publishes updates has to put one there. |
| The downloaded update was damaged; it will be downloaded again | Nothing to do. It fetches the whole thing again. |
| The disk is full: the update could not be saved | Free some disk space. |
| The update check did not work. Details are in update.log | Open `update.log` in the AlmostCAD settings folder (see below) and read the last lines. |
| Updates could not start: (reason) | The updater failed to start. AlmostCAD still works. Note the reason and restart AlmostCAD. |

## 2. It says up to date, but you expect a newer version

- **The new version may not be on the server yet.** AlmostCAD only sees what is at its update address.
- **Wrong channel.** On the Updates page, **Versions for** says **Everyone** or **Testers (early versions)**. An early version only shows to Testers.
- **Wrong address.** Look at **Update address**. Blank means the address AlmostCAD came with. If someone set a different one on this PC, that is where it looks.
- **Same number.** The server does not offer a version with the same number as yours, even if the files changed. A fix has to come with a higher number.

## 3. It found one, but there is no banner

- **Remind Me Tomorrow** hides the banner for a day. The mark on the tab strip stays. Press **Check for Updates** and the banner comes back.
- **Not finished yet.** While it downloads, Home shows **Downloading AlmostCAD (version)…** with a progress bar. The Updates page shows the percent.
- **You are not on Home.** Click the logo at the left of the tab strip.

## 4. The banner is there, but nothing installs

Nothing installs by itself, not even when you quit. Press **Restart and Update**. If you press Cancel on any program's Save question, the update stops there on purpose. Answer the questions and it goes on.

## 5. It never checks

- Preferences > Updates: is **Check for updates automatically** ticked? If it is off, AlmostCAD checks only when you ask.
- Checks happen about 10 seconds after AlmostCAD starts and then every 4 hours. If AlmostCAD has only just started, wait a little.

## Where the log is

`update.log` is in the AlmostCAD settings folder, `%APPDATA%\AlmostCAD`. Type that into the Explorer address bar to get there. It lists each check ("checking", "found", "downloaded", "up to date") with the time. A downloaded update waiting to install is kept under `%LOCALAPPDATA%\jdcad-updater`.

> Note: If AlmostCAD found and downloaded an update, then you quit without pressing Restart and Update, the next start offers that same update again. You have not lost it.
