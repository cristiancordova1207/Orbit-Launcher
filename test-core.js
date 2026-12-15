// Prueba real: lanza Chromium/Chrome con perfiles aislados, detecta, cierra, persiste y hace copia.
const assert = require('assert');
const fs = require('fs'), path = require('path'), os = require('os');
const { Core, isRunning } = require('./core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-test-'));
  const core = new Core(dir);
  assert(core.detectBrowser(), 'navegador no encontrado');
  const list = core.createList('Trabajo');
  const a = core.createProfile({ name: 'A', email: 'a@x.com', password: 'secreto', listId: list.id, startUrl: 'about:blank' });
  const b = core.createProfile({ name: 'B', startUrl: 'about:blank' });
  assert.notStrictEqual(a.dir, b.dir);
  assert.strictEqual(a.folder, 'Profile_001');
  assert.strictEqual(core.revealPassword(a.id), 'secreto');

  await core.launch(a.id); await core.launch(b.id);
  await sleep(4000);
  assert.deepStrictEqual((await core.runningIds()).sort(), [a.id, b.id].sort());
  assert((await core.launch(a.id)).already, 'doble apertura no detectada');
  assert(fs.existsSync(path.join(a.dir, 'Default')), 'Chromium no usó el directorio del perfil');

  await core.close(a.id);
  assert(!(await isRunning(a.dir)), 'A sigue abierto');
  assert(await isRunning(b.dir), 'cerrar A cerró B');
  await core.closeMany([b.id]);
  assert.deepStrictEqual(await core.runningIds(), []);

  core.deleteList(list.id);
  assert.strictEqual(core.get(a.id).listId, null);
  const again = new Core(dir); // persistencia
  assert.strictEqual(again.db.profiles.length, 2);

  const zip = path.join(dir, 'copia.zip');
  await core.backup(zip);
  core.updateProfile(a.id, { name: 'cambiado' });
  assert.strictEqual(await core.restore(zip), 2);
  assert.strictEqual(core.get(a.id).name, 'A');
  assert(fs.existsSync(path.join(a.dir, 'Default')));
  console.log('OK', core.db.settings.chromiumPath);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
})().catch((e) => { console.error('FALLO', e); process.exit(1); });
