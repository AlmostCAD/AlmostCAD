'use strict';
/**
 * Preload of the hub page (app://jdcad/hub.html: the tab strip + Home): exposes `window.jdhub`. Handlers in
 * electron/main.cjs ('hub:*'). contextIsolation + sandbox are on: this file may only require('electron').
 *
 *   state() -> {programs:[{id,name,kind,state,status,text,open}], tabs, active, version, prefs}
 *   onState(cb) cb(state) on every change (returns an unsubscribe function)
 *   open(id, {file}) home() close(id) tabMenu(id, x, y) recent(id) -> [{path,name,time}]
 *   recentAll() -> every program's recent files, newest first [{path,name,time,program}]   activity() -> {sends:[{name,time}]}
 *   folders() -> the folders Home lists [{path,name,ok,error,files:[{path,name,time,size,program}],capped}]
 *   addFolder() -> the path picked | null   removeFolder(path)   pickFile('open' | 'import' | 'pdf') -> the file opened | null
 *   run(program, id) a command of the program (New Design, Preferences)
 *   setPref(key, value) pickJductcam() retry(id) ready()
 *   palette()   Ctrl+K;   help({ mode })   Help (electron/helpdock.cjs)
 *   updateCheck() updateInstall() updateLater() updateSeen()   the update (state().update, electron/updates.cjs)
 */
const { contextBridge, ipcRenderer } = require('electron');

function cleanError(err) {
  const raw = String((err && err.message) || err);
  const m = /^Error invoking remote method '[^']*': (?:\w*Error: )?([\s\S]*)$/.exec(raw);
  return new Error(m ? m[1] : raw);
}
async function invoke(channel, ...args) {
  try {
    return await ipcRenderer.invoke(channel, ...args);
  } catch (err) {
    throw cleanError(err);
  }
}

const listeners = new Set();
ipcRenderer.on('hub:state', (_e, s) => {
  for (const cb of listeners) {
    try { cb(s); } catch { /* a listener that throws never breaks the bridge */ }
  }
});

contextBridge.exposeInMainWorld('jdhub', {
  state: () => invoke('hub:state'),
  onState(cb) {
    if (typeof cb !== 'function') throw new TypeError('onState: callback required');
    listeners.add(cb);
    return () => { listeners.delete(cb); };
  },
  open: (id, opts) => invoke('hub:open', String(id), opts && typeof opts === 'object' ? { file: typeof opts.file === 'string' ? opts.file : undefined } : {}),
  home: () => invoke('hub:home'),
  palette: () => invoke('hub:palette'),
  // Help: { mode: 'toggle' (the strip's ?) | 'panel' | 'center' | 'tab' (show the Help Center's tab) | 'off' }
  // (topic: a Help article id, list: 'whatsnew' | 'walkthroughs'... opens the Help Center there)
  help: (o) => invoke('hub:help', { mode: String((o && o.mode) || 'toggle'), topic: String((o && o.topic) || ''), list: String((o && o.list) || '') }),
  close: (id) => invoke('hub:close', String(id)),
  tabMenu: (id, x, y) => invoke('hub:tabMenu', String(id), Number(x) || 0, Number(y) || 0),
  recent: (id) => invoke('hub:recent', String(id)),
  recentAll: () => invoke('hub:recentAll'),
  activity: () => invoke('hub:activity'),
  folders: () => invoke('hub:folders'),
  addFolder: () => invoke('hub:addFolder'),
  removeFolder: (p) => invoke('hub:removeFolder', String(p)),
  pickFile: (kind) => invoke('hub:pickFile', String(kind)),
  run: (program, id) => invoke('hub:run', String(program), String(id)),
  setPref: (key, value) => invoke('hub:setPref', String(key), value),
  pickJductcam: () => invoke('hub:pickJductcam'),
  retry: (id) => invoke('hub:retry', String(id)),
  updateCheck: () => invoke('hub:updateCheck'),
  updateInstall: () => invoke('hub:updateInstall'),
  updateLater: () => invoke('hub:updateLater'),
  updateSeen: () => invoke('hub:updateSeen'),
  ready: () => ipcRenderer.send('hub:ready'),
});
