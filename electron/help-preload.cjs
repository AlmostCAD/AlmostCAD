'use strict';
/**
 * Preload of the suite's Help page (app://jdcad/help/index.html, electron/helpdock.cjs): `window.jdhelp`, what
 * src/help/ui/host.js calls.
 *   onShow(cb)            cb(data): the hub shows Help ({ mode, program, area, topic, query, list, hover, keep })
 *   setMode(mode)         'panel' | 'center' | 'off'
 *   showMe(program, id)   -> { ok, reason }: the command's button lit up in its program
 *   context(program)      -> what the person is doing now (walkthrough steps check it)
 *   openLink(url)         an https page, in the browser
 *   ready()               the page is up
 * contextIsolation + sandbox are on: this file may only require('electron').
 */
const { contextBridge, ipcRenderer } = require('electron');

let showCb = null;
let queued = null;
ipcRenderer.on('help:show', (_e, data) => {
  if (typeof showCb === 'function') { try { showCb(data); } catch { /* the page's own */ } } else queued = data;
});

contextBridge.exposeInMainWorld('jdhelp', {
  onShow(cb) {
    showCb = typeof cb === 'function' ? cb : null;
    if (showCb && queued) { const d = queued; queued = null; showCb(d); }
  },
  setMode: (mode) => ipcRenderer.invoke('help:mode', String(mode || '')),
  showMe: (program, id, label) => ipcRenderer.invoke('help:showme', { program: String(program || ''), id: String(id || ''), label: String(label || '') }),
  context: (program) => ipcRenderer.invoke('help:context', String(program || '')),
  openLink: (url) => ipcRenderer.invoke('help:link', String(url || '')),
  ready: () => ipcRenderer.send('help:ready'),
});
