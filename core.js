// Núcleo sin Electron: datos del launcher, perfiles Chromium, procesos y copias de seguridad.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const cp = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (p) => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const TAR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
const EDITABLE = ['accountType', 'name', 'username', 'email', 'description', 'color', 'startUrl', 'listId', 'favorite'];

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    cp.execFile(cmd, args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) =>
      err ? reject(new Error((stderr || err.message).toString().trim())) : resolve(stdout.toString()));
  });
}

// Chromium (Windows) mantiene "lockfile" abierto en exclusiva mientras el perfil está en uso
// y lo borra al cerrarse. Si existe pero se puede abrir, es un resto de un cierre forzado.
async function isRunning(dir) {
  const lf = path.join(dir, 'lockfile');
  let fh;
  try {
    fh = await fsp.open(lf, 'r+');
    return false;
  } catch (e) {
    return e.code === 'EBUSY' || e.code === 'EPERM' || e.code === 'EACCES';
  } finally {
    if (fh) await fh.close();
  }
}

function browserCandidates(extra = []) {
  const L = process.env.LOCALAPPDATA || '', P = process.env.ProgramFiles || 'C:\\Program Files',
    P86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  return [
    ...extra,
    path.join(L, 'Chromium', 'Application', 'chrome.exe'),
    path.join(P, 'Chromium', 'Application', 'chrome.exe'),
    path.join(P, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(P86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(L, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(P, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    path.join(P86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(P, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ];
}

// PowerShell auxiliar que se compila una sola vez y se queda esperando PIDs por stdin:
// así traer una ventana al frente es instantáneo en vez de tardar ~1 s por clic.
const FOCUS_PS = `Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public class W {
  public delegate bool EP(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EP f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  public static bool Focus(uint pid) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => { // orden Z: la primera es la ventana usada más recientemente
      uint p; GetWindowThreadProcessId(h, out p);
      if (p != pid || !IsWindowVisible(h) || GetWindowTextLength(h) == 0) return true;
      var c = new StringBuilder(64); GetClassName(h, c, 64);
      if (c.ToString() != "Chrome_WidgetWin_1") return true;
      found = h; return false;
    }, IntPtr.Zero);
    if (found == IntPtr.Zero) return false;
    if (IsIconic(found)) ShowWindow(found, 9);
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero); // Windows solo cede el foco tras una tecla
    return SetForegroundWindow(found);
  }
}
"@
while ($null -ne ($l = [Console]::In.ReadLine())) { [Console]::Out.WriteLine([W]::Focus([uint32]$l)) }`;
let focusProc = null;
const focusQueue = [];
function focusWindow(pid) {
  if (!focusProc || focusProc.exitCode !== null) {
    focusProc = cp.spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', FOCUS_PS], { windowsHide: true });
    let buf = '';
    focusProc.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); focusQueue.shift()?.(line === 'True'); }
    });
    focusProc.on('exit', () => { while (focusQueue.length) focusQueue.shift()(false); });
    focusProc.unref();
  }
  return new Promise((resolve) => { focusQueue.push(resolve); focusProc.stdin.write(pid + '\n'); });
}

class Core {
  constructor(dataDir, { encrypt = (s) => s, decrypt = (s) => s } = {}) {
    this.dataDir = dataDir;
    this.dbFile = path.join(dataDir, 'launcher.json');
    this.avatarsDir = path.join(dataDir, 'avatars');
    this.browsersDir = path.join(dataDir, 'browsers');
    this.encrypt = encrypt;
    this.pids = new Map(); // perfil -> pid del proceso principal del navegador
    this.decrypt = decrypt;
    fs.mkdirSync(this.avatarsDir, { recursive: true });
    this.db = this._read();
    fs.mkdirSync(this.db.settings.profilesRoot, { recursive: true });
  }

  _read() {
    const def = {
      seq: 0, lists: [], profiles: [],
      settings: {
        chromiumPath: '', profilesRoot: path.join(this.dataDir, 'Profiles'),
        launchDelay: 700, maxOpen: 0, minimizeOnLaunch: false, startWithWindows: false,
        view: 'grid', sort: 'manual',
      },
    };
    for (const f of [this.dbFile, this.dbFile + '.bak']) {
      try {
        const d = JSON.parse(fs.readFileSync(f, 'utf8'));
        return { ...def, ...d, settings: { ...def.settings, ...d.settings } };
      } catch { /* siguiente */ }
    }
    return def;
  }

  // Escritura atómica con copia de la versión anterior: un corte de luz no deja el archivo a medias.
  save() {
    const tmp = this.dbFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.db, null, 2));
    if (fs.existsSync(this.dbFile)) fs.copyFileSync(this.dbFile, this.dbFile + '.bak');
    fs.renameSync(tmp, this.dbFile);
  }

  get(id) {
    const p = this.db.profiles.find((x) => x.id === id);
    if (!p) throw new Error('Perfil no encontrado');
    return p;
  }

  // ---------- perfiles ----------
  createProfile(data) {
    if (!String(data.name || '').trim()) throw new Error('El nombre del perfil es obligatorio');
    let folder, dir;
    do { // nunca reutilizar un directorio existente
      this.db.seq += 1;
      folder = 'Profile_' + String(this.db.seq).padStart(3, '0');
      dir = path.join(this.db.settings.profilesRoot, folder);
    } while (fs.existsSync(dir));
    fs.mkdirSync(dir, { recursive: true });
    const p = {
      id: uid(), folder, dir, name: '', username: '', email: '', description: '', color: '#7b6cf6',
      startUrl: '', listId: null, favorite: false, avatar: null, password: null,
      order: this.db.profiles.length, createdAt: Date.now(), lastUsed: null,
    };
    this.db.profiles.push(p);
    // sin contraseña propia: hereda la común de Configuración (ya va cifrada)
    if (!data.password && this.db.settings.commonPassword) p.password = this.db.settings.commonPassword;
    this.updateProfile(p.id, data); // guarda
    return p;
  }

  updateProfile(id, data) {
    const p = this.get(id);
    for (const k of EDITABLE) if (k in data) p[k] = typeof data[k] === 'string' ? data[k].trim() : data[k];
    if (p.listId && !this.db.lists.some((l) => l.id === p.listId)) p.listId = null;
    if (typeof data.password === 'string') p.password = data.password ? this.encrypt(data.password) : null;
    if (data.avatarSource) this.setAvatar(id, data.avatarSource);
    this.save();
    return p;
  }

  // Contraseña común: se cifra igual que las de los perfiles. Vacía = desactivada.
  setCommonPassword(pw) {
    this.db.settings.commonPassword = pw ? this.encrypt(pw) : null;
    this.save();
  }
  revealCommonPassword() {
    const c = this.db.settings.commonPassword;
    return c ? this.decrypt(c) : '';
  }
  applyCommonPassword() {
    const c = this.db.settings.commonPassword;
    if (!c) throw new Error('Primero guarda una contraseña común');
    for (const p of this.db.profiles) p.password = c;
    this.save();
    return this.db.profiles.length;
  }

  revealPassword(id) {
    const p = this.get(id);
    return p.password ? this.decrypt(p.password) : '';
  }

  setAvatar(id, src) {
    const p = this.get(id);
    const ext = (path.extname(src) || '.png').toLowerCase();
    if (!['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'].includes(ext)) throw new Error('Formato de imagen no soportado');
    const file = `${p.id}-${Date.now()}${ext}`;
    fs.copyFileSync(src, path.join(this.avatarsDir, file));
    if (p.avatar) fs.rmSync(path.join(this.avatarsDir, p.avatar), { force: true });
    p.avatar = file;
    this.save();
  }

  async deleteProfile(id, deleteData) {
    const p = this.get(id);
    if (await isRunning(p.dir)) await this.close(id);
    if (deleteData) fs.rmSync(p.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    if (p.avatar) fs.rmSync(path.join(this.avatarsDir, p.avatar), { force: true });
    this.db.profiles = this.db.profiles.filter((x) => x.id !== id);
    this.save();
  }

  reorder(ids) {
    const pos = new Map(ids.map((id, i) => [id, i]));
    for (const p of this.db.profiles) if (pos.has(p.id)) p.order = pos.get(p.id);
    this.db.profiles.sort((a, b) => a.order - b.order).forEach((p, i) => (p.order = i));
    this.save();
  }

  // ---------- listas ----------
  createList(name) {
    if (!String(name || '').trim()) throw new Error('Nombre de lista vacío');
    const l = { id: uid(), name: name.trim() };
    this.db.lists.push(l);
    this.save();
    return l;
  }
  renameList(id, name) {
    const l = this.db.lists.find((x) => x.id === id);
    if (l && name.trim()) l.name = name.trim();
    this.save();
  }
  deleteList(id) { // los perfiles se conservan, solo quedan sin lista
    this.db.lists = this.db.lists.filter((x) => x.id !== id);
    for (const p of this.db.profiles) if (p.listId === id) p.listId = null;
    this.save();
  }

  // ---------- navegador ----------
  detectBrowser() {
    const found = browserCandidates(this._downloaded()).find((f) => f && fs.existsSync(f));
    if (found) { this.db.settings.chromiumPath = found; this.save(); }
    return found || '';
  }
  _downloaded() {
    try {
      const base = path.join(this.browsersDir, 'chromium');
      return fs.readdirSync(base).sort().reverse().map((d) => path.join(base, d, 'chrome-win', 'chrome.exe'));
    } catch { return []; }
  }
  async downloadChromium(onProgress = () => {}) {
    const b = require('@puppeteer/browsers');
    const platform = b.detectBrowserPlatform();
    const buildId = await b.resolveBuildId(b.Browser.CHROMIUM, platform, 'latest');
    const res = await b.install({
      browser: b.Browser.CHROMIUM, buildId, cacheDir: this.browsersDir,
      downloadProgressCallback: (d, t) => onProgress(t ? Math.round((d / t) * 100) : 0),
    });
    this.db.settings.chromiumPath = res.executablePath;
    this.save();
    return res.executablePath;
  }
  browserPath() {
    const exe = this.db.settings.chromiumPath;
    if (exe && fs.existsSync(exe)) return exe;
    const found = this.detectBrowser();
    if (!found) throw new Error('No se encontró Chromium. Ve a Configuración para localizarlo o descargarlo.');
    return found;
  }

  async runningIds() {
    const res = await Promise.all(this.db.profiles.map(async (p) => [p.id, await isRunning(p.dir)]));
    return res.filter(([, r]) => r).map(([id]) => id);
  }

  async launch(id) {
    const p = this.get(id);
    if (await isRunning(p.dir)) return { already: true };
    const { maxOpen } = this.db.settings;
    if (maxOpen > 0 && (await this.runningIds()).length >= maxOpen) throw new Error(`Límite de ${maxOpen} navegadores abiertos alcanzado`);
    fs.mkdirSync(p.dir, { recursive: true });
    const args = [`--user-data-dir=${p.dir}`, '--no-first-run', '--no-default-browser-check'];
    // Varias páginas de inicio (una por línea o separadas por comas): cada una abre una pestaña.
    const urls = String(p.startUrl || '').split(/[\s,]+/).filter(Boolean);
    args.push(...urls.map((u) => (/^([a-z][a-z0-9+.-]*:\/\/|about:|chrome:|edge:|data:)/i.test(u) ? u : 'https://' + u)));
    const child = cp.spawn(this.browserPath(), args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    this.pids.set(id, child.pid);
    p.lastUsed = Date.now();
    this.save();
    return { pid: child.pid };
  }

  // PIDs de los procesos principales de navegador (sin --type=) y su --user-data-dir.
  async browserProcesses() {
    const ps = "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*--user-data-dir=*' -and $_.CommandLine -notlike '*--type=*' } | ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }";
    const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
    return out.split(/\r?\n/).filter(Boolean).map((line) => {
      const [pid, ...rest] = line.split('\t');
      const cl = rest.join('\t');
      const m = cl.match(/"--user-data-dir=([^"]*)"/) || cl.match(/--user-data-dir="([^"]*)"/) || cl.match(/--user-data-dir=(\S+)/);
      return m && { pid: Number(pid), dir: norm(m[1]) };
    }).filter(Boolean);
  }

  async close(id) { return this.closeMany([id]); }

  // Trae al frente la ventana del navegador de ese perfil (restaurándola si está minimizada).
  async focus(id) {
    const p = this.get(id);
    if (!(await isRunning(p.dir))) return false;
    let pid = this.pids.get(id);
    if (pid && (await focusWindow(pid))) return true;
    pid = (await this.browserProcesses()).find((x) => x.dir === norm(p.dir))?.pid; // abierto antes de este launcher
    if (!pid) return false;
    this.pids.set(id, pid);
    return focusWindow(pid);
  }

  // Cierre amable (como pulsar la X, guarda la sesión); si en 8 s no cierra, se fuerza.
  async closeMany(ids) {
    const dirs = new Map(ids.map((id) => [norm(this.get(id).dir), id]));
    const procs = (await this.browserProcesses()).filter((p) => dirs.has(p.dir));
    if (procs.length) {
      const ps = `$ids=@(${procs.map((p) => p.pid).join(',')}); for($i=0;$i -lt 25;$i++){ $alive=$false; foreach($id in $ids){ $p=Get-Process -Id $id -ErrorAction SilentlyContinue; if($p){ $alive=$true; [void]$p.CloseMainWindow() } }; if(-not $alive){break}; Start-Sleep -Milliseconds 300 }`;
      await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]).catch(() => {});
    }
    const targets = ids.map((id) => this.get(id).dir);
    const waitClosed = async (n) => {
      for (let i = 0; i < n; i++) {
        if (!(await Promise.all(targets.map(isRunning))).some(Boolean)) return true;
        await sleep(200);
      }
      return false;
    };
    if (await waitClosed(40)) return;
    await Promise.all(procs.map((p) => run('taskkill', ['/F', '/T', '/PID', String(p.pid)]).catch(() => {})));
    await waitClosed(25);
  }

  // ---------- copias de seguridad (zip con tar.exe de Windows) ----------
  async backup(zipFile) {
    if ((await this.runningIds()).length) throw new Error('Cierra todos los navegadores antes de crear la copia');
    const args = ['-a', '-c', '-f', zipFile,
      '--exclude=Cache', '--exclude=Code Cache', '--exclude=GPUCache', '--exclude=GrShaderCache',
      '--exclude=ShaderCache', '--exclude=DawnCache', '--exclude=CacheStorage', '--exclude=lockfile',
      '-C', this.dataDir, 'launcher.json', 'avatars'];
    const byRoot = new Map();
    for (const p of this.db.profiles) {
      if (!fs.existsSync(p.dir)) continue;
      const root = path.dirname(p.dir);
      byRoot.set(root, [...(byRoot.get(root) || []), path.basename(p.dir)]);
    }
    for (const [root, names] of byRoot) args.push('-C', root, ...names);
    await run(TAR, args);
    return zipFile;
  }

  // Fusiona: los perfiles de la copia sustituyen a los del mismo id, el resto se conserva.
  async restore(zipFile) {
    if ((await this.runningIds()).length) throw new Error('Cierra todos los navegadores antes de restaurar');
    const tmp = fs.mkdtempSync(path.join(this.dataDir, 'restore-'));
    try {
      await run(TAR, ['-x', '-f', zipFile, '-C', tmp]);
      const b = JSON.parse(fs.readFileSync(path.join(tmp, 'launcher.json'), 'utf8'));
      for (const l of b.lists || []) if (!this.db.lists.some((x) => x.id === l.id)) this.db.lists.push(l);
      let n = 0;
      for (const bp of b.profiles || []) {
        const src = path.join(tmp, path.basename(bp.dir));
        const old = this.db.profiles.find((x) => x.id === bp.id);
        const dir = old ? old.dir : path.join(this.db.settings.profilesRoot, path.basename(bp.dir));
        if (!old && fs.existsSync(dir)) throw new Error(`Ya existe la carpeta ${dir}`);
        if (fs.existsSync(src)) {
          fs.rmSync(dir, { recursive: true, force: true });
          fs.cpSync(src, dir, { recursive: true });
        }
        if (bp.avatar && fs.existsSync(path.join(tmp, 'avatars', bp.avatar)))
          fs.copyFileSync(path.join(tmp, 'avatars', bp.avatar), path.join(this.avatarsDir, bp.avatar));
        const merged = { ...bp, dir, folder: path.basename(dir) };
        if (old) Object.assign(old, merged); else this.db.profiles.push(merged);
        n++;
      }
      this.db.seq = Math.max(this.db.seq, b.seq || 0);
      this.save();
      return n;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
}

module.exports = { Core, isRunning, focusWindow };
