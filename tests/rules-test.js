/* Pruebas de firestore.rules contra el emulador de Firestore (datos ficticios).
 * No usa paquetes: habla con el emulador por REST. Requiere tenerlo encendido:
 *   firebase emulators:start --only firestore --project demo-finanzas
 *   node tests/rules-test.js
 * No se ejecuta con el resto de las pruebas. Nunca se conecta a un proyecto real. */
'use strict';
const fs = require('fs'), path = require('path');
const HOST = 'http://127.0.0.1:8080', PROJECT = 'demo-finanzas';
const DB = 'projects/' + PROJECT + '/databases/(default)', BASE = HOST + '/v1/' + DB + '/documents';

let passed = 0, failed = 0;
function ok(cond, name, extra) { if (cond) passed++; else { failed++; console.log('✗ ' + name + (extra ? '  → ' + extra : '')); } }

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = uid => b64({ alg: 'none', typ: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/' + PROJECT, aud: PROJECT, sub: uid, user_id: uid, iat: 1, exp: 9999999999, auth_time: 1, firebase: { sign_in_provider: 'password', identities: {} } }) + '.';
async function call(who, method, url, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (who === 'admin') headers.Authorization = 'Bearer owner'; else if (who) headers.Authorization = 'Bearer ' + token(who);
  const r = await fetch(url, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) {}
  return { ok: r.ok, status: r.status, json: j, text: t };
}
const val = v => typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : v;
const fields = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
const name = p => DB + '/documents/' + p;
const commit = (who, writes) => call(who, 'POST', BASE + ':commit', { writes });
const set = (p, data, extra) => Object.assign({ update: { name: name(p), fields: fields(data) } }, extra);
const del = p => ({ delete: name(p) });
const get = (who, p) => call(who, 'GET', BASE + '/' + p);
const STAMP = { updateTransforms: [{ fieldPath: 'receivedAt', setToServerValue: 'REQUEST_TIME' }] };
const item = (key, id, data, extra) => set('inboxKeys/' + key + '/items/' + id, Object.assign({ text: 'Compraste $10.000 en TIENDA', source: 'Banco Ficticio' }, data), Object.assign({}, STAMP, { currentDocument: { exists: false } }, extra));

const KEY = 'ClaveFicticiaParaPruebas_0123456789ab', OTHER = 'OtraClaveFicticia_0123456789abcdefghi', FAKE = 'ClaveQueNoExiste_0123456789abcdefghij', OFF = 'ClaveApagada_0123456789abcdefghijklmn';

(async () => {
  try { await fetch(HOST); } catch (_) { console.log('El emulador no está encendido (127.0.0.1:8080). Mira las instrucciones al inicio de este archivo.'); process.exit(2); }
  const rules = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
  const up = await call('admin', 'PUT', HOST + '/emulator/v1/projects/' + PROJECT + ':securityRules', { rules: { files: [{ name: 'firestore.rules', content: rules }] } });
  if (!up.ok) { console.log('Las reglas no compilan: ' + up.text); process.exit(1); }
  await call('admin', 'DELETE', HOST + '/emulator/v1/' + DB + '/documents');

  const yes = async (p, n) => { const r = await p; ok(r.ok, n, r.status + ' ' + r.text.slice(0, 200)); return r; };
  const no = async (p, n) => { const r = await p; ok(r.status === 403, n, r.status + ' ' + r.text.slice(0, 200)); return r; };

  // ---- Claves ----
  await no(commit(null, [set('inboxKeys/' + KEY, { uid: 'ana', active: true })]), 'sin sesión no se crea una clave');
  await no(commit('ana', [set('inboxKeys/' + KEY, { uid: 'beto', active: true })]), 'no se crea una clave a nombre de otro');
  await no(commit('ana', [set('inboxKeys/corta', { uid: 'ana', active: true })]), 'clave corta rechazada');
  await no(commit('ana', [set('inboxKeys/' + KEY, { uid: 'ana', active: true, extra: 1 })]), 'clave con campos extra');
  await no(commit('ana', [set('inboxKeys/' + KEY, { uid: 'ana' })]), 'clave sin active');
  await yes(commit('ana', [set('inboxKeys/' + KEY, { uid: 'ana', active: true })]), 'el dueño crea su clave');
  await yes(commit('beto', [set('inboxKeys/' + OTHER, { uid: 'beto', active: true })]), 'otro usuario crea la suya');
  await no(commit('beto', [set('inboxKeys/' + KEY, { uid: 'beto', active: true })]), 'nadie se apropia de una clave ajena');
  await yes(get('ana', 'inboxKeys/' + KEY), 'el dueño lee su clave');
  await no(get('beto', 'inboxKeys/' + KEY), 'otro usuario no lee la clave');
  await no(get(null, 'inboxKeys/' + KEY), 'sin sesión no se lee la clave');
  await no(get('ana', 'inboxKeys'), 'nadie lista claves (con sesión)');
  await no(get(null, 'inboxKeys'), 'nadie lista claves (sin sesión)');

  // ---- Enviar mensajes sin sesión ----
  await yes(commit(null, [item(KEY, 'm1')]), 'sin sesión se crea un mensaje con la clave');
  await no(commit(null, [item(FAKE, 'm1')]), 'clave falsa');
  await no(commit(null, [item('corta', 'm1')]), 'clave con formato inválido');
  await no(commit(null, [item(KEY, 'x1', { extra: 'a' })]), 'campos extra');
  await no(commit(null, [set('inboxKeys/' + KEY + '/items/x2', { text: 'a' }, STAMP)]), 'falta un campo');
  await no(commit(null, [item(KEY, 'x3', { text: 5 })]), 'texto que no es texto');
  await no(commit(null, [item(KEY, 'x4', { source: 5 })]), 'origen que no es texto');
  await no(commit(null, [item(KEY, 'x5', { text: '' })]), 'texto vacío');
  await no(commit(null, [item(KEY, 'x6', { text: 'a'.repeat(601) })]), 'texto de 601 caracteres');
  await yes(commit(null, [item(KEY, 'm2', { text: 'ñ'.repeat(600) })]), 'texto de 600 caracteres');
  await no(commit(null, [item(KEY, 'x7', { source: 'a'.repeat(101) })]), 'origen de más de 100 caracteres');
  await no(commit(null, [set('inboxKeys/' + KEY + '/items/x8', { text: 'a', source: 'b', receivedAt: { timestampValue: '2020-01-01T00:00:00Z' } })]), 'hora puesta por quien envía');
  await no(commit(null, [item(KEY, 'a'.repeat(65))]), 'id demasiado largo');
  await no(commit(null, [item(KEY, 'm3'), set('users/ana/data/accounts', { a: 1 })]), 'un lote sin sesión no alcanza users/');
  await no(call(null, 'POST', BASE + '/inboxKeys/' + KEY + '/items', { fields: fields({ text: 'a', source: 'b' }) }), 'sin hora del servidor no entra');

  // ---- Nadie actualiza ----
  const again = await commit(null, [item(KEY, 'm1', { text: 'cambiado' })]);
  ok(!again.ok, 'repetir el id no reemplaza el mensaje', again.text);
  await no(commit(null, [item(KEY, 'm1', { text: 'cambiado' }, { currentDocument: undefined })]), 'sin sesión no se actualiza');
  await no(commit('ana', [item(KEY, 'm1', { text: 'cambiado' }, { currentDocument: undefined })]), 'el dueño tampoco actualiza');

  // ---- Leer y borrar ----
  const list = await yes(get('ana', 'inboxKeys/' + KEY + '/items'), 'el dueño lee su bandeja');
  ok(list.json && (list.json.documents || []).length === 2, 'solo quedaron los 2 mensajes válidos', list.text);
  await no(get(null, 'inboxKeys/' + KEY + '/items'), 'sin sesión no se lee la bandeja');
  await no(get(null, 'inboxKeys/' + KEY + '/items/m1'), 'sin sesión no se lee un mensaje');
  await no(get('beto', 'inboxKeys/' + KEY + '/items'), 'otro usuario no lee la bandeja');
  await no(get('beto', 'inboxKeys/' + KEY + '/items/m1'), 'otro usuario no lee un mensaje');
  await no(commit(null, [del('inboxKeys/' + KEY + '/items/m1')]), 'sin sesión no se borra');
  await no(commit('beto', [del('inboxKeys/' + KEY + '/items/m1')]), 'otro usuario no borra');

  // ---- Movimiento y borrado en un solo lote; el segundo dispositivo falla completo ----
  const save = v => commit('ana', [set('users/ana/tx/2026-12', { v }), del('inboxKeys/' + KEY + '/items/m1')]);
  await yes(save('primero'), 'el dueño guarda el movimiento y borra el mensaje en un lote');
  await no(save('segundo'), 'el segundo dispositivo no puede repetirlo');
  const kept = await get('ana', 'users/ana/tx/2026-12');
  ok(kept.json.fields.v.stringValue === 'primero', 'el lote rechazado no cambió nada', kept.text);

  // ---- Regenerar / desactivar ----
  await yes(commit('ana', [set('inboxKeys/' + OFF, { uid: 'ana', active: true })]), 'segunda clave');
  await yes(commit(null, [item(OFF, 'p1')]), 'mensaje pendiente');
  const off = v => set('inboxKeys/' + OFF, v, { updateMask: { fieldPaths: Object.keys(v) } });
  await no(commit('beto', [off({ active: false })]), 'otro usuario no la desactiva');
  await no(commit('ana', [off({ uid: 'beto', active: false })]), 'no se cambia el dueño');
  await yes(commit('ana', [off({ active: false })]), 'el dueño la desactiva');
  await no(commit(null, [item(OFF, 'p2')]), 'una clave desactivada no recibe mensajes');
  await no(commit('ana', [off({ active: true })]), 'no se reactiva: hay que generar otra');
  await yes(get('ana', 'inboxKeys/' + OFF + '/items/p1'), 'los pendientes siguen legibles');
  await yes(commit('ana', [del('inboxKeys/' + OFF + '/items/p1')]), 'y se pueden borrar');
  await no(commit('beto', [del('inboxKeys/' + OFF)]), 'otro usuario no borra la clave');
  await yes(commit('ana', [del('inboxKeys/' + OFF)]), 'el dueño borra la clave vacía');

  // ---- users/{uid} sigue igual ----
  await yes(commit('ana', [set('users/ana/data/accounts', { a: 1 })]), 'el dueño escribe sus datos');
  await yes(get('ana', 'users/ana/data/accounts'), 'el dueño lee sus datos');
  await no(get('beto', 'users/ana/data/accounts'), 'otro usuario no lee');
  await no(commit('beto', [set('users/ana/data/accounts', { a: 2 })]), 'otro usuario no escribe');
  await no(get(null, 'users/ana/data/accounts'), 'sin sesión no se lee');
  await no(get('ana', 'otra/cosa'), 'lo demás sigue bloqueado');

  // ---- Texto real con comillas, barras y saltos, como cuerpo escrito a mano ----
  const raw = t => '{"writes":[{"update":{"name":"' + name('inboxKeys/' + KEY + '/items/r' + (++raw.n)) + '","fields":{"text":{"stringValue":"' + t + '"},"source":{"stringValue":"Banco Ficticio"}}},"updateTransforms":[{"fieldPath":"receivedAt","setToServerValue":"REQUEST_TIME"}],"currentDocument":{"exists":false}}]}';
  raw.n = 0;
  const send = t => call(null, 'POST', BASE + ':commit', raw(t));
  await yes(send('Compraste $1.000 en \\"LA TIENDA\\"\\n con C:\\\\x'), 'texto escapado');
  const got = await get('ana', 'inboxKeys/' + KEY + '/items/r1');
  ok(got.json.fields.text.stringValue === 'Compraste $1.000 en "LA TIENDA"\n con C:\\x', 'llega idéntico', got.text);
  const bad = await send('en "LA TIENDA"');
  ok(bad.status === 400, 'comillas sin escapar: se rechaza (no se guarda a medias)', bad.status + '');

  console.log('\n' + passed + ' pruebas correctas, ' + failed + ' fallidas');
  process.exitCode = failed ? 1 : 0;
})();
