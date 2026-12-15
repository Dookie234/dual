// Electron shell. The same backend also runs without Electron: see server.cjs (browser-app mode).
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } = require('electron');
const path = require('node:path');
const { Store } = require('./store.cjs');
const { Coordinator } = require('./coordinator.cjs');
const { createApi } = require('./api.cjs');
const { shutdownAll } = require('./providers.cjs');

let win = null;
let coord = null;

const OVERLAY = {
  light: { color: '#FAFAFA', symbolColor: '#141414' },
  dark: { color: '#101010', symbolColor: '#F5F5F5' },
};

function send(ev) { if (win && !win.isDestroyed()) win.webContents.send('dual:event', ev); }

function createWindow() {
  const dark = nativeTheme.shouldUseDarkColors;
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 380, minHeight: 520,
    backgroundColor: dark ? '#101010' : '#FAFAFA',
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...(dark ? OVERLAY.dark : OVERLAY.light), height: 48 },
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
  });
  const dev = process.env.DUAL_DEV_URL;
  if (dev) win.loadURL(dev); else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

app.whenReady().then(() => {
  coord = new Coordinator(new Store(process.env.DUAL_DATA_DIR || app.getPath('userData')), send);
  nativeTheme.themeSource = coord.settings.theme === 'system' ? 'system' : coord.settings.theme;
  const api = createApi(coord, {
    version: app.getVersion(),
    emit: send,
    pickFiles: async () => { const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] }); return r.canceled ? [] : r.filePaths; },
    pickFolder: async () => { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0] || null; },
    openPath: (p) => shell.openPath(p),
    theme: (mode) => {
      nativeTheme.themeSource = mode === 'system' ? 'system' : mode;
      const d = nativeTheme.shouldUseDarkColors;
      try { win.setTitleBarOverlay({ ...(d ? OVERLAY.dark : OVERLAY.light), height: 48 }); win.setBackgroundColor(d ? '#101010' : '#FAFAFA'); } catch {}
      return d;
    },
  });
  for (const [name, fn] of Object.entries(api)) ipcMain.handle('dual:' + name, (_e, ...args) => fn(...args));
  createWindow();
  nativeTheme.on('updated', () => send({ type: 'system-theme', dark: nativeTheme.shouldUseDarkColors }));
});

app.on('before-quit', () => { if (coord) for (const id of coord.runs.keys()) coord.stop(id); shutdownAll(); });
app.on('window-all-closed', () => app.quit());
