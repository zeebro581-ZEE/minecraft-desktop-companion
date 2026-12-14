const { contextBridge, ipcRenderer } = require('electron');

// The key goes straight to the main process; nothing here ever reads it back.
contextBridge.exposeInMainWorld('setup', {
  save: (key) => ipcRenderer.send('ai:save-key', key),
  cancel: () => ipcRenderer.send('ai:cancel-setup'),
});
