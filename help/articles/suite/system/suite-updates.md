---
program: suite
area: Settings and updates
kind: guide
keywords: [update, new version, check for updates, restart and update, remind me tomorrow, what's new, release notes, banner, download, install, beta, testers, update address, version number, upgrade, installer]
related: [suite-troubleshoot-updates, suite-troubleshoot-feed-server, suite-preferences, suite-recovery, suite-hub, suite-web-version]
order: 10
---
# Updates

AlmostCAD finds new versions by itself, downloads them quietly while you work, and installs only when you say so. Nothing is ever forced on you in the middle of a job.

## How an update reaches you

1. About 10 seconds after AlmostCAD starts, and then every 4 hours, it looks at its **update address** for a newer version.
2. If it finds one, it downloads it in the background. You keep working. Only the parts that changed are fetched, so a small change is a small download.
3. When the download is done, a small mark shows at the right of the tab strip, and a banner appears on Home: **AlmostCAD (version) is ready to install**.
4. Nothing installs until you press **Restart and Update**.

## Restart and Update

1. Go to Home. Click the mark on the tab strip if you are somewhere else.
2. Press **Restart and Update** on the banner.
3. Each program with unsaved work asks about it first, with its own Save question (**Save**, **Don't Save**, **Cancel**). If you press Cancel anywhere, the update does not go ahead.
4. AlmostCAD closes, the new version installs without any windows to click through, and AlmostCAD opens again. It takes about a minute.
5. On the new version, Home shows **AlmostCAD is updated to (version)** with what changed. Press **OK** to put the banner away.

> Tip: The notes of every version stay in this Help under What's New.

The banner has two other buttons while an update is ready:
- **Remind Me Tomorrow** hides the banner for a day. The mark on the strip stays. A newer version shows again at once, and Check for Updates brings the banner back.
- **What's New** shows the notes for the waiting version. The button then reads **Hide Notes**.

## Checking by hand

Use any of these:
- Help > **Check for Updates…** in AlmostCAD. It opens Preferences on the Updates page and checks at once.
- **Check for Updates** at the bottom right of Home.
- **Check for Updates** on the Updates page of Preferences.

The answer shows as a message: "AlmostCAD (version) is up to date", or "AlmostCAD (version) was found: it downloads in the background", or a plain-words reason it could not check. See [An update does not show](help:suite-troubleshoot-updates).

## The Updates page in Preferences

Open File > **Preferences…** ({{key:Ctrl+,}}) and choose **Updates**.

| Setting | What it does |
| --- | --- |
| Check for updates automatically | On by default. Turn it off and AlmostCAD only checks when you ask. |
| Status | Checking…, Up to date (checked 3:42 PM), Downloading (version) · 40%, or (version) is ready: Restart and Update on Home. |
| Installed | The version you are running. |
| Check for Updates | Checks now. |
| Versions for | **Everyone**, or **Testers (early versions)**. Testers get early versions as well as everyone's. |
| Update address | Where to look. Leave it blank to use the address your AlmostCAD came with. |

The update address must be this PC's own (`http://127.0.0.1:8475/` is the one it comes with; `localhost`, any 127.x.x.x address and `[::1]` work too, on any port) or start with `https://`. An `http://` address of another PC is refused, and so is a folder path such as `C:\Updates`, because the check speaks to a web address. You set the address only here, in Preferences. To share updates from a folder, see [The update server](help:suite-troubleshoot-feed-server).

## Your settings are backed up

The first time a new version runs, AlmostCAD copies your settings files to a folder named for the old version, inside its backups folder in `%APPDATA%\AlmostCAD`. The newest five are kept. A file called `update.log` in the same folder lists each check and download, which helps when an update does not show.

## Where an update does not apply

- A copy of AlmostCAD that runs from its source folder cannot update itself. Preferences says "Updates come with the installed AlmostCAD (this copy runs from its source)."
- Updates are for AlmostCAD on Windows.
- The [web version](help:suite-web-version) has no updates to install. The site is always the newest.
