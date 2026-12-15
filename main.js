const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, Menu } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const { Core, focusWindow } = require('./core');
const quickclip = require('./quickclip');
const { checkAndInstall } = require('./updater');

if (!app.requestSingleInstanceLock()) app.quit();

let win, core, lastRunning = '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function snapshot(running = []) {
  const set = new Set(running);
  return {
    settings: (({ commonPassword, ...s }) => ({ ...s, hasCommonPassword: !!commonPassword }))(core.db.settings),
    lists: core.db.lists,
    profiles: core.db.profiles.map(({ password, ...p }) => ({
      ...p,
      hasPassword: !!password,
      running: set.has(p.id),
      avatarUrl: p.avatar ? pathToFileURL(path.join(core.avatarsDir, p.avatar)).href : null,
    })),
  };
}

// Sondeo de instancias abiertas: solo avisa a la interfaz cuando algo cambia.
async function poll() {
  for (;;) {
    try {
      const ids = (await core.runningIds()).sort();
      const key = ids.join(',');
      if (key !== lastRunning && win && !win.isDestroyed()) {
        lastRunning = key;
        win.webContents.send('running', ids);
      }
    } catch { /* siguiente vuelta */ }
    await sleep(1500);
  }
}

const progress = (msg) => win && !win.isDestroyed() && win.webContents.send('progress', msg);

const handlers = {
  'state': async () => snapshot(await core.runningIds()),
  'profile:create': (d) => core.createProfile(d).id,
  'profile:update': (id, d) => { core.updateProfile(id, d); },
  'profile:delete': (id, data) => core.deleteProfile(id, data),
  'profile:password': (id) => core.revealPassword(id),
  'profile:launch': async (id) => {
    const r = await core.launch(id);
    if (!r.already && core.db.settings.minimizeOnLaunch) win.minimize();
    return r;
  },
  'profile:close': (id) => core.close(id),
  'profile:focus': (id) => core.focus(id),
  'quickclip:send': (id, type) => {
    const p = core.get(id);
    core.updateProfile(id, { accountType: type }); // se recuerda para la próxima vez
    return quickclip.sendAccount({ type, name: p.name, username: p.username, email: p.email, password: core.revealPassword(id), source: 'Orbit Launcher' });
  },
  'profile:folder': (id) => shell.openPath(core.get(id).dir),
  'profiles:reorder': (ids) => core.reorder(ids),
  'profiles:launchMany': async (ids) => {
    const running = new Set(await core.runningIds());
    const todo = ids.filter((id) => !running.has(id));
    const errors = [];
    for (const [i, id] of todo.entries()) {
      progress(`Abriendo ${i + 1} de ${todo.length}…`);
      try { await core.launch(id); } catch (e) { errors.push(e.message); if (/Límite/.test(e.message)) break; }
      if (i < todo.length - 1) await sleep(core.db.settings.launchDelay);
    }
    progress('');
    if (todo.length && core.db.settings.minimizeOnLaunch) win.minimize();
    return { opened: todo.length - errors.length, errors: [...new Set(errors)] };
  },
  'profiles:closeMany': (ids) => core.closeMany(ids),
  'profiles:closeAll': async () => core.closeMany(await core.runningIds()),
  'list:create': (name) => core.createList(name).id,
  'list:rename': (id, name) => core.renameList(id, name),
  'list:delete': (id) => core.deleteList(id),
  'password:setCommon': (pw) => core.setCommonPassword(pw),
  'password:revealCommon': () => core.revealCommonPassword(),
  'password:applyCommon': () => core.applyCommonPassword(),
  'settings:set': (patch) => {
    const allowed = ['chromiumPath', 'profilesRoot', 'launchDelay', 'maxOpen', 'minimizeOnLaunch', 'startWithWindows', 'view', 'sort'];
    for (const k of allowed) if (k in patch) core.db.settings[k] = patch[k];
    if ('startWithWindows' in patch && app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!patch.startWithWindows });
    if (patch.profilesRoot) require('fs').mkdirSync(patch.profilesRoot, { recursive: true });
    core.save();
  },
  'pick:image': async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Elige una foto de perfil', properties: ['openFile'],
      filters: [{ name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }] });
    return r.canceled ? null : { path: r.filePaths[0], url: pathToFileURL(r.filePaths[0]).href };
  },
  'pick:browser': async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Localiza chrome.exe', properties: ['openFile'],
      filters: [{ name: 'Navegador', extensions: ['exe'] }] });
    if (r.canceled) return null;
    handlers['settings:set']({ chromiumPath: r.filePaths[0] });
    return r.filePaths[0];
  },
  'pick:folder': async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Carpeta de perfiles', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled) return null;
    handlers['settings:set']({ profilesRoot: r.filePaths[0] });
    return r.filePaths[0];
  },
  'browser:detect': () => core.detectBrowser(),
  'browser:download': () => core.downloadChromium((pct) => progress(`Descargando Chromium… ${pct}%`)).finally(() => progress('')),
  'backup:create': async () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
    const r = await dialog.showSaveDialog(win, { title: 'Guardar copia de seguridad',
      defaultPath: path.join(app.getPath('documents'), `orbit-backup-${stamp}.zip`), filters: [{ name: 'ZIP', extensions: ['zip'] }] });
    if (r.canceled) return null;
    progress('Creando copia de seguridad…');
    try { return await core.backup(r.filePath); } finally { progress(''); }
  },
  'backup:restore': async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Restaurar copia', properties: ['openFile'], filters: [{ name: 'ZIP', extensions: ['zip'] }] });
    if (r.canceled) return null;
    progress('Restaurando perfiles…');
    try { return await core.restore(r.filePaths[0]); } finally { progress(''); }
  },
  'app:dataDir': () => shell.openPath(core.dataDir),
  'app:version': () => app.getVersion(),
};

for (const [ch, fn] of Object.entries(handlers)) ipcMain.handle(ch, (_e, ...a) => fn(...a));

function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 840, minWidth: 940, minHeight: 600,
    backgroundColor: '#1b1c2e', show: false, title: 'Orbit Launcher',
    icon: path.join(__dirname, 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#c9c8e6', height: 44 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => win.show());
  // al abrir: si hay versión nueva se instala sola (los navegadores abiertos no se cierran)
  win.webContents.once('did-finish-load', () => checkAndInstall(win, (ev, d) => !win.isDestroyed() && win.webContents.send(ev, d)));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  const enc = safeStorage.isEncryptionAvailable();
  core = new Core(app.getPath('userData'), {
    encrypt: (s) => (enc ? safeStorage.encryptString(s).toString('base64') : null),
    decrypt: (s) => (enc ? safeStorage.decryptString(Buffer.from(s, 'base64')) : ''),
  });
  if (!core.db.settings.chromiumPath) core.detectBrowser();
  Menu.setApplicationMenu(null);
  createWindow();
  poll();
  focusWindow(0); // precompila el auxiliar para que el primer clic sea instantáneo
});

// Los navegadores siguen abiertos aunque se cierre el launcher: son procesos independientes.
app.on('window-all-closed', () => app.quit());
