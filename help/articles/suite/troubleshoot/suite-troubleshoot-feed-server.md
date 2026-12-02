---
program: suite
area: Troubleshooting
kind: troubleshoot
keywords: [feed server, update server, feed_server.py, update address, update folder, 8475, share updates, work server, firewall, latest.yml, publish update, port 8475, http address, serve updates to other pcs]
related: [suite-troubleshoot-updates, suite-updates, suite-preferences]
order: 20
---
# The update server and the update address

AlmostCAD gets updates from a web address. A small program, the **update server** (`feed_server.py`), hands out a folder of updates to every AlmostCAD that asks. This page is for whoever looks after the updates.

## What AlmostCAD needs

AlmostCAD looks at one address. By default it is the address it came with, which is normally `http://127.0.0.1:8475/`. That means a server on the same PC. You can type a different address in Preferences > **Updates** > **Update address**. That is the only place the address is set.

An `http://` address works only for this PC itself (`localhost`, a 127.x.x.x address or `[::1]`, on any port, for example `http://127.0.0.1:8475/`). Any other address must start with `https://`. Otherwise it is refused with "An http:// update address can only be this PC (http://127.0.0.1:8475/): any other address must start with https://". A folder path (`C:\Updates` or `\\server\share`) is refused with "A folder needs a web address: run feed_server.py on this PC and use http://127.0.0.1:8475/, or give an https:// address".

## What the folder holds

- `latest.yml`, and `beta.yml` for Testers: the list of what is new.
- `AlmostCAD-Setup-(version).exe`: the installer.
- `AlmostCAD-Setup-(version).exe.blockmap`: lets an update fetch only the parts that changed.

Keep the old installers and blockmaps in the folder. An update compares with the installed version's.

The server only serves files directly in that folder. It has no listing and no sub-folders, and it is read-only.

## Starting the server

1. Install Python 3.8 or later.
2. Run: `python feed_server.py --dir (the update folder) --port 8475`
If you leave `--dir` out, it serves the folder the script itself is in.
3. Check it from a browser on the same PC: open `http://127.0.0.1:8475/latest.yml`. You should see the version number.

Two choices for who can reach it:

| Option | Who can reach it |
| --- | --- |
| `--host 127.0.0.1` | This PC only. This is the default. |
| `--host 0.0.0.0` | Every PC on the network. |

A server for other PCs has to be reached by an `https://` address, because AlmostCAD refuses plain `http://` to any other PC. Put the folder behind a web server that has a certificate, and type its `https://` address into **Update address** on each PC. Leave the update server's `--host` at `127.0.0.1` unless something on this PC passes its traffic on.

## Putting a new version out

The publish tool copies the installer and its blockmap into the folder first, and the channel file last. That order matters: a PC that checks halfway must not see a version whose installer is not there yet. The same version number twice is refused. To pull a bad release, publish a higher number.

## When AlmostCAD says nothing answered

"Nothing answered at the update address (is the update server running?)" means the server is not running. A server you started by hand stops when its window is closed or the PC restarts. Start it again as above, and check `latest.yml` in the browser. Then press **Check for Updates** in AlmostCAD.

If the browser cannot reach it from another PC, but can on the server PC, the cause is the firewall, or `--host` was left at 127.0.0.1.
