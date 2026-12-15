// Publica una versión nueva:  node tools/publicar.js "Notas de la versión"
// 1. Compila en una ruta corta (NSIS falla con rutas largas).  2. Sube instalador + zip de actualización
// a GitHub Releases.  3. Actualiza manifest.json: los Orbit instalados se actualizan solos al abrirse.
const { spawnSync, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = 'cristiancordova1207/Orbit-Launcher-Releases';
const ROOT = path.resolve(__dirname, '..');
const VERSION = require('../package.json').version;
const NOTES = process.argv[2] || `Orbit Launcher ${VERSION}`;
const B = path.join(os.tmpdir(), 'orbit-build');
const step = (t) => console.log(`\n=== ${t}`);
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

step(`Compilando ${VERSION}`);
const rc = spawnSync('robocopy', [ROOT, B, '/MIR', '/XD', path.join(ROOT, 'dist'), path.join(ROOT, '.git'), '/NFL', '/NDL', '/NJH', '/NJS', '/NP']).status;
if (rc >= 8) throw new Error('robocopy falló: ' + rc);
fs.rmSync(path.join(B, 'dist'), { recursive: true, force: true });
if (spawnSync('npx', ['electron-builder', '--win', 'nsis'], { cwd: B, stdio: 'inherit', shell: true }).status) throw new Error('electron-builder falló');

const dist = path.join(B, 'dist');
const setup = path.join(dist, 'Orbit-Launcher-Setup.exe');
const zipName = `Orbit-Launcher-${VERSION}.zip`;
const zip = path.join(dist, zipName);
execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', path.join(dist, 'win-unpacked'), '.']);
const sha256 = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');

step('GitHub');
try { gh('repo', 'view', REPO); } catch {
  gh('repo', 'create', REPO, '--public', '--add-readme', '-d', 'Orbit Launcher: instalador y actualizaciones');
}
const tag = 'v' + VERSION;
try {
  gh('release', 'view', tag, '--repo', REPO);
  gh('release', 'upload', tag, setup, zip, '--clobber', '--repo', REPO);
} catch {
  gh('release', 'create', tag, setup, zip, '--repo', REPO, '--title', `Orbit Launcher ${VERSION}`, '--notes', NOTES, '--latest');
}

const manifest = { launcher: { version: VERSION, size: fs.statSync(zip).size, sha256, notes: NOTES,
  url: `https://github.com/${REPO}/releases/download/${tag}/${zipName}` } };
let sha = '';
try { sha = gh('api', `repos/${REPO}/contents/manifest.json`, '-q', '.sha').trim(); } catch {}
gh('api', '-X', 'PUT', `repos/${REPO}/contents/manifest.json`, '-f', `message=Orbit Launcher ${VERSION}`,
  '-f', `content=${Buffer.from(JSON.stringify(manifest, null, 1)).toString('base64')}`, ...(sha ? ['-f', `sha=${sha}`] : []));

fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
fs.copyFileSync(setup, path.join(ROOT, 'dist', 'Orbit-Launcher-Setup.exe'));
console.log(`\nListo. Instalador: https://github.com/${REPO}/releases/latest/download/Orbit-Launcher-Setup.exe`);
