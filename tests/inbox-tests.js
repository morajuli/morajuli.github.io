/* Pruebas de la bandeja: clasificación y procesamiento con mensajes ficticios.  Uso: node tests/inbox-tests.js */
'use strict';
const F = require('./harness.js');
const U = F.utils, S = F.schema, St = F.Store, B = F.bankText, T = F.inboxTools;
let passed = 0, failed = 0;
function ok(c, n, x) { if (c) passed++; else { failed++; console.log('✗ ' + n + (x !== undefined ? '  → ' + JSON.stringify(x) : '')); } }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const DAY = Date.parse('2026-12-12T15:00:00Z');

// ---------------- Firestore simulado: sesiones con reglas de borrado y lotes atómicos ----------------
const DEL = {};
class FieldPath { constructor(...s) { this.seg = s; } }
function backend() {
  const docs = new Map(), subs = new Set();
  const be = { docs, commits: 0, cache: false };
  const parent = p => p.split('/').slice(0, -1).join('/');
  const copy = o => JSON.parse(JSON.stringify(o));
  const send = s => {
    const metadata = { fromCache: be.cache, hasPendingWrites: false };
    if (s.ref.isDoc) return s.cb({ metadata, data: () => docs.has(s.ref.path) ? copy(docs.get(s.ref.path)) : undefined });
    const list = [...docs].filter(([p]) => parent(p) === s.ref.path).map(([p, d]) => ({ id: p.split('/').pop(), data: () => copy(d) }));
    s.cb({ metadata, forEach: f => list.forEach(f), docs: list, docChanges: () => [1] });
  };
  be.emit = () => { for (const s of [...subs]) send(s); };
  be.fs = {
    FieldPath, deleteField: () => DEL,
    doc: (_, ...s) => ({ path: s.join('/'), isDoc: true }), collection: (_, ...s) => ({ path: s.join('/') }),
    onSnapshot: (ref, o, cb) => { const s = { ref, cb }; subs.add(s); setTimeout(() => subs.has(s) && send(s), 0); return () => subs.delete(s); },
    writeBatch: () => {
      const ops = [];
      return {
        set: (ref, data, o) => ops.push({ ref, data, o }), delete: ref => ops.push({ ref, del: true }),
        commit: async () => {
          await sleep(5);
          if (ops.some(o => o.del && o.ref.path.includes('/items/') && !docs.has(o.ref.path))) throw Object.assign(new Error('denegado'), { code: 'permission-denied' });
          for (const o of ops) {
            if (o.del) { docs.delete(o.ref.path); continue; }
            if (!o.o) { docs.set(o.ref.path, copy(o.data)); continue; }
            const cur = docs.get(o.ref.path) || {};
            for (const fp of o.o.mergeFields) {
              let src = o.data, tgt = cur;
              for (const k of fp.seg) src = src[k];
              for (const k of fp.seg.slice(0, -1)) tgt = tgt[k] = tgt[k] || {};
              const l = fp.seg[fp.seg.length - 1];
              if (src === DEL) delete tgt[l]; else tgt[l] = copy(src);
            }
            docs.set(o.ref.path, cur);
          }
          be.commits++; be.emit();
        }
      };
    }
  };
  return be;
}
const newStore = () => Object.assign(Object.create(St), { cache: {}, index: {}, listeners: [], adapter: null });
async function device(be) {
  const store = newStore(), saved = [], errors = [];
  let box = null;
  const adapter = new F.storage.FirestoreAdapter(S.STORES, { fs: be.fs, db: {}, uid: 'ana', everSynced: true, onRemote: () => store.init(store.adapter), onError: e => errors.push(e), onStatus: () => box && box.pump() });
  await store.init(adapter);
  box = new F.storage.Inbox({ fs: be.fs, db: {}, uid: 'ana', store, adapter, onSaved: t => saved.push(t), onError: e => errors.push(e), isOnline: () => true });
  return { store, adapter, box, saved, errors };
}
const txCount = be => [...be.docs].filter(([p]) => p.startsWith('users/ana/tx/')).reduce((a, [, d]) => a + Object.keys(d.items).length, 0);

async function seed(store) {
  await store.save('accounts', { id: 'nequi', name: 'Nequi', type: 'wallet', currency: 'COP', initialBalance: 0, openedAt: '2026-01-01' });
  await store.save('accounts', { id: 'banc', name: 'Bancolombia ahorros *5678', type: 'bank', currency: 'COP', initialBalance: 0, openedAt: '2026-01-01' });
  await store.save('accounts', { id: 'visa', name: 'Visa Bancolombia 1234', type: 'credit_card', currency: 'COP', initialBalance: 0, openedAt: '2026-01-01', creditLimit: 5000000 });
  await store.save('accounts', { id: 'cash', name: 'Efectivo', type: 'cash', currency: 'COP', initialBalance: 0, openedAt: '2026-01-01' });
  const h = (description, categoryId, type) => store.save('transactions', { type: type || 'expense', amount: 9000, date: '2026-11-03', accountId: 'nequi', categoryId, description });
  await h('Tienda Don Jose', 'cat_alimentacion'); await h('Exito', 'cat_alimentacion'); await h('Variado', 'cat_compras'); await h('Variado', 'cat_salud');
  await h('Empresa Ficticia', 'cat_salario', 'income');
}

(async () => {
  U.setNow('2026-12-12T10:00:00');
  const be = backend(), a = await device(be);
  await seed(a.store);
  const c = (text, source, at) => B.classify(a.store, { text, source: source || '', receivedAt: at || DAY });
  const is = (action, text, name, source) => { const r = c(text, source); ok(r.action === action, name, { esperado: action, fue: r.action, motivo: r.reason }); return r; };

  // ---- Ignorar ----
  is('ignore', 'Tu codigo de verificacion es 123456. No lo compartas', 'código');
  is('ignore', 'Bancolombia: usa el OTP 445566 para tu compra por $50.000 en EXITO', 'OTP con valor');
  is('ignore', 'Clave dinamica: 998877', 'clave dinámica');
  is('ignore', 'Tu compra en EXITO por $50.000 fue rechazada', 'compra rechazada');
  is('ignore', 'Nequi: tu pago de $50.000 no fue aprobado', 'pago no aprobado');
  is('ignore', 'Tienes un cupo preaprobado de $5.000.000', 'cupo preaprobado');
  is('ignore', 'Aprovecha 30% de descuento y paga desde $20.000 en tus compras', 'publicidad');
  is('ignore', 'Tu factura de Claro por $89.000 vence el 05/01', 'factura');
  is('ignore', 'Recuerda pagar tu tarjeta: pago minimo $120.000, fecha limite 20/12', 'recordatorio');

  // ---- Guardar ----
  let r = is('save', 'Nequi: Pagaste $25.000 en TIENDA DON JOSE.', 'pago claro');
  ok(r.tx && r.tx.accountId === 'nequi' && r.tx.categoryId === 'cat_alimentacion' && r.tx.amount === 25000 && r.tx.date === '2026-12-12' && r.tx.notes === '', 'datos del movimiento', r.tx);
  is('save', 'Bancolombia: Compraste $25.000 en EXITO con tu T.Deb *5678 el 11/12/2026', 'cuenta por últimos 4');
  is('save', 'Recibiste $100.000 de EMPRESA FICTICIA en tu Nequi', 'ingreso conocido');
  is('save', 'Pagaste $25.000 en EXITO', 'la cuenta llega en el origen', 'Nequi');

  // ---- Por revisar ----
  const rev = [
    ['Nequi: Pagaste $25.000 en COMERCIO NUEVO.', 'sin categoría conocida', false],
    ['Nequi: Pagaste $25.000 en VARIADO.', 'categoría que no es constante', false],
    ['Bancolombia le informa Compra por $45.900,00 en EXITO T.Cred *1234', 'compra a crédito', true],
    ['Bancolombia le informa Retiro por $300.000,00 en CAJERO cta *5678', 'retiro', true],
    ['Pagaste $200.000 a tu tarjeta de credito Visa desde Nequi', 'pago de tarjeta', false],
    ['Nequi: Transferiste $50.000 a tu cuenta Bancolombia', 'entre cuentas propias', false],
    ['Nequi: Compraste US$20 en EXITO', 'otra moneda', false],
    ['Nequi: Pagaste $25.000 en EXITO. Tu saldo es $300.000', 'varios valores', false],
    ['Bancolombia: Compraste $25.000 en EXITO con tu tarjeta *9999', 'cuenta desconocida', false],
    ['Pagaste $25.000 en EXITO', 'sin cuenta', false],
    ['Nequi: devolucion, recibiste $25.000 de EMPRESA FICTICIA', 'devolución', false],
    ['Nequi: compra por $25.000 en EXITO', 'sin confirmación', false],
    ['Nequi: Pagaste $25.000 en EXITO el 10/10/2026', 'fecha lejana', false],
    ['Nequi: Pagaste $25.000 en EXITO. Si no fue autorizada por ti, llama', 'aviso de seguridad en una compra real', false],
    ['Mensaje raro de Nequi sin valor', 'sin valor', false]
  ];
  for (const [t, n, quick] of rev) { r = is('review', t, n); ok(!!r.tx === quick, n + ': Guardar directo = ' + quick, r.tx); ok(!!r.reason && r.preset.notes === undefined, n + ': motivo y sin notas'); }
  r = c('Pagaste $200.000 a tu tarjeta de credito Visa desde Nequi');
  ok(r.preset.type === 'transfer' && r.preset.toAccountId === 'visa', 'pago de tarjeta se sugiere como transferencia', r.preset);

  // ---- Descripciones, privacidad y fecha ----
  ok(B.parse('Tu compra en EXITO por $50.000 fue rechazada').description === 'Exito', 'descripción: rechazada');
  ok(B.parse('Tu compra en EXITO fue rechazada por $50.000').description === 'Exito', 'descripción sin "fue rechazada"');
  ok(B.parse('Pagaste $200.000 a tu tarjeta de credito Nu').description === 'Pago tarjeta de credito Nu', 'descripción: tarjeta', B.parse('Pagaste $200.000 a tu tarjeta de credito Nu').description);
  ok(B.maskNumbers('cta 12345678901 tel 300 123 4567 por $1.250.000 el 2026-12-05') === 'cta *8901 tel *4567 por $1.250.000 el 2026-12-05', 'oculta números', B.maskNumbers('cta 12345678901 tel 300 123 4567 por $1.250.000 el 2026-12-05'));
  ok(B.colombiaDate(Date.parse('2026-12-13T04:59:00Z')) === '2026-12-12' && B.colombiaDate(Date.parse('2026-12-13T05:00:00Z')) === '2026-12-13', 'medianoche en Colombia');
  ok(c('Nequi: Pagaste $25.000 en EXITO', '', Date.parse('2026-12-12T03:00:00Z')).preset.date === '2026-12-11', 'usa la fecha de recepción');
  ok(c('Nequi: Pagaste $25.000 en EXITO el 10/12').preset.date === '2026-12-10', 'fecha corta del mensaje');

  // ---- Clave ----
  a.box.start(); await sleep(20);
  ok(a.box.conf.auto === false, 'apagado por defecto');
  const k1 = await a.box.generate();
  ok(/^[A-Za-z0-9_-]{43}$/.test(k1) && T.randomId(43) !== T.randomId(43), 'clave larga y al azar', k1);
  ok(be.docs.get('inboxKeys/' + k1).uid === 'ana' && a.box.activeKey() === k1, 'clave activa');
  ok(!JSON.stringify(a.store.snapshot()).includes(k1), 'la clave no entra en los respaldos');
  await sleep(20);
  let seq = 0;
  const push = (text, key, id) => { id = id || 'i' + (++seq); be.docs.set('inboxKeys/' + (key || a.box.activeKey()) + '/items/' + id, { text, source: 'Nequi', receivedAt: DAY + (++seq) }); be.emit(); return id; };

  // ---- Interruptor apagado ----
  let n0 = txCount(be);
  push('Pagaste $25.000 en TIENDA DON JOSE.', null, 'uno'); push('Tu codigo es 123456');
  await sleep(500);
  ok(txCount(be) === n0 && a.box.reviews().length === 1, 'apagado: espera revisión y el código se ignora', a.box.reviews().map(x => x.item.text));
  ok(be.docs.get('users/ana/private/inbox').ignored === 1, 'cuenta los ignorados', be.docs.get('users/ana/private/inbox'));

  // ---- Encendido, con dos dispositivos abiertos ----
  const b = await device(be); b.box.start(); await sleep(50);
  a.box.setAuto(true); await sleep(900);
  ok(txCount(be) === n0 + 1, 'dos dispositivos: un solo movimiento', txCount(be) - n0);
  ok(!be.docs.has('inboxKeys/' + k1 + '/items/uno'), 'el mensaje se borró');
  const t1 = a.store.get('transactions', 'msg_uno'), t2 = b.store.get('transactions', 'msg_uno');
  ok(t1 && t2 && t1.origin === 'message' && t1.notes === '', 'los dos lo ven, sin el texto en las notas', [t1, t2]);

  // ---- Repetido, también si llegan juntos ----
  n0 = txCount(be);
  push('Pagaste $25.000 en TIENDA DON JOSE.');
  push('Pagaste $7.000 en EXITO'); push('Pagaste $7.000 en EXITO');
  await sleep(1200);
  ok(txCount(be) === n0 + 1 && a.box.reviews().length === 2 && a.box.reviews().every(x => /repetido/.test(x.reason)), 'repetidos a revisión', [txCount(be) - n0, a.box.reviews().map(x => x.reason)]);
  a.store.settings();
  await sleep(1600);
  ok(!a.errors.length && !b.errors.length, 'el choque entre dispositivos no muestra errores', [a.errors.map(String), b.errors.map(String)]);

  // ---- Guardar a mano, descartar y deshacer ----
  b.box.stop(); b.adapter.close();
  let [x, y] = a.box.reviews();
  await a.box.save(x.item, x.tx); await sleep(30);
  ok(txCount(be) === n0 + 2 && a.box.reviews().length === 1, 'guardar uno repetido por decisión propia');
  await a.store.remove('transactions', 'msg_' + x.item.id); await sleep(30);
  ok(txCount(be) === n0 + 1 && a.box.reviews().length === 1, 'deshacer: el mensaje no vuelve');
  a.box.discard(y.item); await sleep(30);
  ok(txCount(be) === n0 + 1 && a.box.reviews().length === 0, 'descartar no crea movimiento');
  let threw = false; try { await a.box.save(y.item, { type: 'expense', amount: 0 }); } catch (e) { threw = true; }
  ok(threw, 'un movimiento inválido no borra nada');

  // ---- Sin confirmar por el servidor no registra ----
  be.cache = true; n0 = txCount(be);
  push('Pagaste $3.000 en EXITO'); await sleep(500);
  ok(txCount(be) === n0 && a.box.reviews().length === 1, 'sin conexión no registra solo');
  a.box.hold.add('i' + seq); be.cache = false; be.emit();
  for (const i of a.box.items()) a.box.hold.add(i.id);
  await sleep(500);
  ok(txCount(be) === n0, 'no registra lo que está abierto en el formulario');
  a.box.hold.clear(); a.box.pump(); await sleep(500);
  ok(txCount(be) === n0 + 1, 'al volver la conexión registra');

  // ---- Regenerar y desactivar ----
  a.box.setAuto(false); await sleep(30);
  push('Pagaste $4.000 en EXITO', k1);
  const k2 = await a.box.generate(); await sleep(100);
  ok(k2 !== k1 && a.box.activeKey() === k2 && be.docs.get('inboxKeys/' + k1).active === false, 'regenerar apaga la anterior');
  ok(a.box.reviews().length === 1, 'los pendientes se conservan');
  a.box.discard(a.box.reviews()[0].item); await sleep(500);
  ok(!be.docs.has('inboxKeys/' + k1) && !be.docs.get('users/ana/private/inbox').keys[k1], 'la clave vieja se borra al quedar vacía');
  await a.box.deactivate(); await sleep(500);
  ok(a.box.activeKey() === '' && !be.docs.has('inboxKeys/' + k2), 'desactivar', [a.box.activeKey(), [...be.docs].filter(([p]) => /inbox/.test(p))]);

  // ---- Petición para MacroDroid ----
  const cfg = { projectId: 'demo-finanzas' };
  const tricky = 'a "b" \\ c\nd';
  const q = T.request(cfg, k1, 'm_1', JSON.stringify({ stringValue: tricky }), 'Banco "X"');
  const w = JSON.parse(q.body).writes[0];
  ok(w.update.fields.text.stringValue === tricky && w.update.fields.source.stringValue === 'Banco "X"' && w.currentDocument.exists === false, 'cuerpo JSON válido');
  ok(q.url === 'https://firestore.googleapis.com/v1/projects/demo-finanzas/databases/(default)/documents:commit', 'URL', q.url);
  ok(T.TEST_TEXT.length <= T.MAX_TEXT, 'la prueba cabe');
  ok(B.classify(a.store, { text: T.TEST_TEXT, source: 'Prueba', receivedAt: DAY }).action === 'review', 'el mensaje de prueba siempre va a revisión');

  a.box.stop(); a.adapter.close();
  console.log('\n' + passed + ' pruebas correctas, ' + failed + ' fallidas');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
