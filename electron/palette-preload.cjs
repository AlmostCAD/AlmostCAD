'use strict';
/**
 * Preload of the hub's command palette (app://jdcad/palette.html, electron/palette.cjs): `window.jdpalette`.
 *   onShow(cb)    cb(data): the palette opened over a program, with what it can search ({ program, programName,
 *                 commands, programs, files, recent, note })
 *   run(item)     -> {ok, reason}: run a command, switch to a program, open a recent file (main closes the palette first)
 *   close()       Esc / a click outside: the palette goes and the program has the keyboard again
 *   ready()       the page is up
 * contextIsolation + sandbox are on: this file may only require('electron').
 */
const { contextBridge, ipcRenderer } = require('electron');

let showCb = null;
let queued = null;
ipcRenderer.on('palette:show', (_e, data) => {
  if (typeof showCb === 'function') { try { showCb(data); } catch { /* the page's own */ } } else queued = data;
});

contextBridge.exposeInMainWorld('jdpalette', {
  onShow(cb) {
    showCb = typeof cb === 'function' ? cb : null;
    if (showCb && queued) { const d = queued; queued = null; showCb(d); }
  },
  run: (item) => ipcRenderer.invoke('palette:run', item && typeof item === 'object' ? { kind: String(item.kind || ''), key: String(item.key || ''), id: String(item.id || ''), ws: String(item.ws || ''), program: String(item.program || '') } : {}),
  close: () => ipcRenderer.send('palette:close'),
  ready: () => ipcRenderer.send('palette:ready'),
});
