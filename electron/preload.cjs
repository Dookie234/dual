const { contextBridge, ipcRenderer } = require('electron');

const call = (name) => (...args) => ipcRenderer.invoke('dual:' + name, ...args);

contextBridge.exposeInMainWorld('dual', {
  init: call('init'),
  session: call('session'),
  create: call('create'),
  update: call('update'),
  remove: call('remove'),
  send: call('send'),
  stop: call('stop'),
  next: call('next'),
  btw: call('btw'),
  regenerate: call('regenerate'),
  settings: call('settings'),
  limits: call('limits'),
  saveImage: call('saveImage'),
  playbook: call('playbook'),
  importPlaybook: call('importPlaybook'),
  clearPlaybook: call('clearPlaybook'),
  builtinPlaybook: call('builtinPlaybook'),
  codexModels: call('codexModels'),
  refreshLimits: call('refreshLimits'),
  connections: call('connections'),
  pickFiles: call('pickFiles'),
  pickFolder: call('pickFolder'),
  openPath: call('openPath'),
  theme: call('theme'),
  onEvent(cb) {
    const fn = (_e, ev) => cb(ev);
    ipcRenderer.on('dual:event', fn);
    return () => ipcRenderer.removeListener('dual:event', fn);
  },
});
