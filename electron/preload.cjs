const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mobHost', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.send('settings:set', patch),
  onSettings: (fn) => ipcRenderer.on('settings', (_e, s) => fn(s)),
  onCommand: (fn) => ipcRenderer.on('command', (_e, c) => fn(c)),
  // Windows only: the cursor position in window coordinates, or null when it is outside.
  onCursor: (fn) => ipcRenderer.on('cursor', (_e, p) => fn(p)),
  setPointerOver: (over) => ipcRenderer.send('pointer:over', over),
  setPetRect: (rect) => ipcRenderer.send('pet:rect', rect),
  setPointerCapture: (on) => ipcRenderer.send('pointer:capture', on),
  setExpanded: (on) => ipcRenderer.send('window:expand', on),
  reportState: (name) => ipcRenderer.send('state', name),
  hidePet: () => ipcRenderer.send('pet:hide'),
  getShowShortcut: () => ipcRenderer.invoke('shortcut:show'),
  getFocusState: () => ipcRenderer.invoke('focus:state'),
  startFocus: (minutes) => ipcRenderer.send('focus:start', minutes),
  stopFocus: () => ipcRenderer.send('focus:stop'),
  onBubble: (fn) => ipcRenderer.on('bubble', (_e, b) => fn(b)),
  askClipboard: () => ipcRenderer.send('ai:ask'),
  copyText: (text) => ipcRenderer.send('clipboard:write', text),
});
