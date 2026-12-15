// Actualización automática (mismo sistema que Coreus Games): al abrir, mira manifest.json del repo de releases;
// si hay versión nueva descarga el zip, comprueba el sha256, y un PowerShell espera a que se cierre, copia y reabre.
const { app } = require('electron');
const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const path = require('path');

const REPO = 'cristiancordova1207/Orbit-Launcher-Releases';
const SOURCES = [ // la API ve el manifest nuevo al momento; raw tarda unos minutos
  `https://api.github.com/repos/${REPO}/contents/manifest.json`,
  `https://raw.githubusercontent.com/${REPO}/main/manifest.json`,
];
const UPDATE = path.join(app.getPath('userData'), 'update');
const realFs = require('original-fs'); // el fs de Electron trata los .asar como carpetas

// Windows no deja sobrescribir el exe abierto: espera a que se cierre, copia y lo vuelve a abrir.
const SCRIPT = `param($WaitId, $Src, $Dst, $Exe)
Wait-Process -Id $WaitId -ErrorAction SilentlyContinue
robocopy $Src $Dst /MIR /XF "Uninstall Orbit Launcher.exe" /R:20 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
Start-Process (Join-Path $Dst $Exe)
`;

function isNewer(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

function get(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'OrbitLauncher', Accept: 'application/vnd.github+json' }, timeout: 20000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && redirects) { res.resume(); return resolve(get(res.headers.location, redirects - 1)); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      resolve(res);
    }).on('error', reject).on('timeout', function () { this.destroy(new Error('timeout')); });
  });
}

async function manifest() {
  for (const u of SOURCES) {
    try {
      const res = await get(u + '?t=' + Date.now());
      let body = '';
      for await (const c of res) body += c;
      const j = JSON.parse(body);
      return j.content ? JSON.parse(Buffer.from(j.content, 'base64').toString()) : j;
    } catch { /* siguiente fuente */ }
  }
  return null;
}

async function download(l, target, progress) {
  const res = await get(l.url);
  const total = Number(res.headers['content-length']) || l.size || 0;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(target);
  let done = 0, last = 0;
  for await (const c of res) {
    hash.update(c);
    done += c.length;
    if (!out.write(c)) await new Promise((r) => out.once('drain', r));
    if (Date.now() - last > 200) { last = Date.now(); progress(done, total); }
  }
  await new Promise((r) => out.end(r));
  if (hash.digest('hex') !== l.sha256) throw new Error('La descarga está dañada');
}

// send(evento, datos) avisa a la interfaz. Devuelve true si se va a reiniciar para instalar.
async function checkAndInstall(win, send) {
  if (!app.isPackaged) return false; // en desarrollo no se actualiza
  realFs.rmSync(UPDATE, { recursive: true, force: true }); // restos de la actualización anterior
  const l = (await manifest())?.launcher;
  if (!l || !l.sha256 || !isNewer(l.version, app.getVersion())) return false;
  try {
    fs.mkdirSync(UPDATE, { recursive: true });
    const zip = path.join(UPDATE, 'update.zip'), files = path.join(UPDATE, 'files'), exe = path.basename(process.execPath);
    send('updating', { version: l.version, step: 'download', pct: 0 });
    await download(l, zip, (done, total) => {
      if (total) win.setProgressBar(done / total);
      send('updating', { version: l.version, step: 'download', pct: total ? Math.round((done / total) * 100) : 0 });
    });
    win.setProgressBar(2);
    send('updating', { version: l.version, step: 'install' });
    fs.mkdirSync(files);
    const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    await new Promise((res, rej) => execFile(tar, ['-xf', zip, '-C', files], { windowsHide: true }, (e) => (e ? rej(e) : res())));
    if (!fs.existsSync(path.join(files, exe))) throw new Error('Paquete incompleto');
    const script = path.join(UPDATE, 'update.ps1');
    fs.writeFileSync(script, SCRIPT);
    // con `start` el PowerShell sobrevive al cierre de Electron
    spawn('cmd', ['/c', 'start', '', '/min', 'powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script,
      '-WaitId', String(process.pid), '-Src', files, '-Dst', path.dirname(process.execPath), '-Exe', exe],
    { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    app.quit();
    return true;
  } catch (e) {
    win.setProgressBar(-1);
    send('updating', { step: 'fail', error: e.message });
    realFs.rmSync(UPDATE, { recursive: true, force: true });
    return false;
  }
}

module.exports = { checkAndInstall, isNewer };
