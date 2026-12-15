// Envía una cuenta a QuickClip (programa del PC que la reenvía al celular).
// Contrato de QuickClip: POST solo en 127.0.0.1 con el token de %APPDATA%\QuickClip\local-token.txt.
// 200 = en cola: el celular la recoge la próxima vez que QuickClip esté abierto allí (hasta 30 min).
const fs = require('fs');
const http = require('http');
const path = require('path');

const URL_ = process.env.QUICKCLIP_URL || 'http://127.0.0.1:48621/v1/accounts';
const TOKEN = path.join(process.env.APPDATA || '', 'QuickClip', 'local-token.txt');

function sendAccount(account) {
  let token;
  try { token = fs.readFileSync(TOKEN, 'utf8').trim(); } catch {
    throw new Error('QuickClip no está listo en este PC (falta su conexión local). Actualiza y abre QuickClip.');
  }
  const body = JSON.stringify(account);
  return new Promise((resolve, reject) => {
    const req = http.request(URL_, { method: 'POST', timeout: 15000, headers: {
      'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), Authorization: 'Bearer ' + token } }, (res) => {
      let txt = '';
      res.on('data', (c) => (txt += c));
      res.on('end', () => {
        let j = {};
        try { j = JSON.parse(txt); } catch {}
        if (res.statusCode === 200) return resolve({ queued: !!j.queued });
        if (res.statusCode === 400) return reject(new Error('El perfil necesita usuario, correo o contraseña para enviarlo'));
        if (res.statusCode === 401) return reject(new Error('QuickClip rechazó la conexión (token). Reinicia QuickClip.'));
        if (j.error === 'no_device') return reject(new Error('No hay ningún celular conectado a QuickClip'));
        reject(new Error('QuickClip respondió ' + res.statusCode + (j.error ? ': ' + j.error : '')));
      });
    });
    req.on('timeout', () => req.destroy(new Error('QuickClip no respondió')));
    req.on('error', (e) => reject(e.code === 'ECONNREFUSED' ? new Error('Abre QuickClip en el PC para enviar la cuenta') : e));
    req.end(body);
  });
}

module.exports = { sendAccount };
