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
  updateStatus: call('updateStatus'),
  updateCheck: call('updateCheck'),
  updateDownload: call('updateDownload'),
  updateInstall: call('updateInstall'),
  updateCancel: call('updateCancel'),
  updateLater: call('updateLater'),
  updateDismiss: call('updateDismiss'),
  updateRetry: call('updateRetry'),
  saveUpload: call('saveUpload'), openFile: call('openFile'), remoteInfo: call('remoteInfo'), remoteSet: call('remoteSet'), remoteAdd: call('remoteAdd'), remoteRemove: call('remoteRemove'), linkInfo: call('linkInfo'), linkInvite: call('linkInvite'), linkJoin: call('linkJoin'), linkSet: call('linkSet'), linkStop: call('linkStop'), friendChat: call('friendChat'), friendSay: call('friendSay'),
  skills: call('skills'),
  toggleSkill: call('toggleSkill'),
  addSkillFolder: call('addSkillFolder'),
  createSkill: call('createSkill'),
  removeSkill: call('removeSkill'),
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
