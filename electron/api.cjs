// Shared API surface used by both the Electron shell (IPC) and the browser-app server (HTTP).
const { claudePath, codexPath, runSimple } = require('./proc.cjs');

async function connections() {
  const [cv, xv, xl] = await Promise.all([
    runSimple(claudePath(), ['--version']),
    runSimple(codexPath(), ['--version']),
    runSimple(codexPath(), ['login', 'status']),
  ]);
  return {
    claude: { path: claudePath(), ok: cv.ok, version: cv.ok ? cv.out.split('\n')[0] : null, detail: cv.ok ? 'Ready' : cv.out },
    codex: { path: codexPath(), ok: xv.ok && xl.ok, version: xv.ok ? xv.out.split('\n')[0] : null, detail: !xv.ok ? xv.out : xl.out.split('\n').pop() },
  };
}

/** host: { pickFiles(), pickFolder(), openPath(p), theme(mode) -> dark, platform, version, emit } */
function createApi(coord, host, updater, link, remote) {
  return {
    init: () => ({ sessions: coord.list(), settings: coord.settings, platform: process.platform, version: host.version }),
    session: (id) => coord.full(id),
    create: () => coord.create(),
    update: (id, patch) => coord.update(id, patch),
    remove: (id) => coord.remove(id),
    send: (id, payload) => { coord.send(id, payload).catch((e) => host.emit({ type: 'toast', level: 'error', text: e.message })); },
    stop: (id) => coord.stop(id),
    next: (id, agent) => coord.nextTurn(id, agent),
    btw: (id, agent, q) => { coord.btw(id, agent, q).catch((e) => host.emit({ type: 'toast', level: 'error', text: e.message })); },
    regenerate: (id, mid) => coord.regenerate(id, mid),
    settings: (patch) => coord.setSettings(patch),
    limits: () => coord.limits,
    saveImage: (dataUrl) => coord.saveImage(dataUrl),
    saveUpload: (name, dataUrl) => coord.saveUpload(name, dataUrl),
    openFile: (sessionId, p) => host.openPath(coord.resolveFile(sessionId, p, false)),
    codexModels: () => coord.codexModels().catch(() => []),
    refreshLimits: (which) => coord.refreshLimits(which),
    connections,
    pickFiles: () => host.pickFiles(),
    updateStatus: () => (updater ? updater.get() : null),
    updateCheck: () => updater.check('manual'),
    updateDownload: () => updater.download({ visible: true, trigger: 'manual' }),
    updateInstall: (when) => updater.install(when === 'after' ? 'after' : 'now'),
    updateCancel: () => updater.cancel(),
    updateLater: () => updater.later(),
    updateDismiss: () => updater.dismiss(),
    updateRetry: () => updater.retry(),
    remoteInfo: () => remote.info(),
    remoteSet: (patch) => remote.set(patch || {}),
    remoteAdd: (name) => remote.add(name),
    remoteRemove: (id) => remote.remove(id),
    linkInfo: () => link.info(),
    linkInvite: () => link.invite(),
    linkJoin: (code) => link.join(code),
    linkSet: (patch) => link.set(patch || {}),
    linkStop: () => link.stop(),
    friendChat: (id) => link.friendChat(id),
    friendSay: (id, text, target) => link.say(id, text, target),
    skills: () => coord.skillList(),
    toggleSkill: (name, on) => coord.toggleSkill(name, on),
    addSkillFolder: async () => { const p = await host.pickFolder(); if (!p) return null; const names = coord.skills.importFolder(p); return { names, list: coord.skillList() }; },
    createSkill: (spec) => { const name = coord.skills.create(spec || {}); return { names: [name], list: coord.skillList() }; },
    removeSkill: (name) => { coord.skills.remove(name); return coord.skillList(); },
    pickFolder: async (id) => {
      const p = await host.pickFolder();
      if (p && id) coord.update(id, { cwd: p });
      return p;
    },
    openPath: (p) => host.openPath(p),
    theme: (mode) => host.theme(mode),
  };
}

module.exports = { createApi };
