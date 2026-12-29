/* Pruebas de la categorización: reglas, historial, palabras clave y revisión.  Uso: node tests/categorize-tests.js */
'use strict';
const F = require('./harness.js');
const U = F.utils, S = F.schema, St = F.Store, Z = F.categorize, B = F.bankText;
let passed = 0, failed = 0;
function ok(c, n, x) { if (c) passed++; else { failed++; console.log('✗ ' + n + (x !== undefined ? '  → ' + JSON.stringify(x) : '')); } }
const eq = (a, b, n) => ok(JSON.stringify(a) === JSON.stringify(b), n, { fue: a, esperado: b });
const fails = async (p, n) => { let e = null; try { await p; } catch (x) { e = x; } ok(!!e && e.name === 'ValidationError', n, e && e.message); };

(async () => {
  U.setNow('2026-12-12T10:00:00');
  await St.init(new F.storage.MemoryAdapter(S.STORES));
  await St.save('accounts', { id: 'nequi', name: 'Nequi', type: 'wallet', currency: 'COP', initialBalance: 0, openedAt: '2026-01-01' });
  let day = 0;
  const tx = (description, categoryId, type) => St.save('transactions', { type: type || 'expense', amount: 1000 + ++day, date: U.addDays('2026-01-01', day), accountId: 'nequi', categoryId, description });
  const msg = text => B.classify(St, { text: 'Nequi: ' + text, source: '', receivedAt: Date.parse('2026-12-12T15:00:00Z') });
  const res = (description, o) => { const r = Z.resolve(St, Object.assign({ description, type: 'expense' }, o)); return [r.categoryId, r.source]; };

  // ---- 1. Orden: regla → historial → RULES → revisar ----
  eq(res('Rappi Colombia'), ['cat_restaurantes', 'keywords'], 'sin historial usa RULES');
  let m = msg('Pagaste $20.000 en RAPPI COLOMBIA');
  ok(m.action === 'save' && m.tx.categoryId === 'cat_restaurantes', 'RULES permite registrar solo', m);
  await tx('Rappi Colombia', 'cat_alimentacion');
  eq(res('RAPPI COLOMBIA'), ['cat_alimentacion', 'history'], 'el historial va antes que RULES');
  await Z.saveRule(St, { name: 'Rappi', type: 'expense', categoryId: 'cat_compras' });
  eq(res('Rappi Colombia'), ['cat_compras', 'rule'], 'la regla va antes que el historial');
  ok(msg('Pagaste $20.000 en RAPPI COLOMBIA').tx.categoryId === 'cat_compras', 'el mensaje usa la regla');
  m = msg('Pagaste $20.000 en COMERCIO DESCONOCIDO');
  ok(m.action === 'review' && m.unclear && !m.tx && !m.preset.categoryId, 'nada claro: a revisar, sin categoría', m);
  ok(m.txWith('cat_salud').categoryId === 'cat_salud' && !m.txWith(''), 'con la categoría elegida queda listo');

  // Una sola lista para extractos y mensajes
  const src = f => require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8');
  ok(/netflix/.test(src('js/io/statement.js')) && !/netflix/i.test(src('js/io/categorize.js') + src('js/io/bank-text.js')), 'RULES no está duplicada');
  eq(F.statement.ruleCategory('mercado libre', 'expense'), 'cat_compras', 'Mercado Libre no es mercado');
  eq(F.statement.ruleCategory('mercado pago', 'expense'), '', 'Mercado Pago no se adivina');
  eq(F.statement.ruleCategory('metro de medellin', 'expense'), 'cat_transporte', 'Metro de Medellín es transporte');
  eq(F.statement.ruleCategory('uber eats', 'expense'), 'cat_restaurantes', 'Uber Eats es restaurante');
  eq(res('Exito', { type: 'income' }), ['', ''], 'RULES no da una categoría de gasto a un ingreso');

  // ---- 2. "Otros" ----
  await tx('Libreria Ficticia', 'cat_otros'); await tx('Libreria Ficticia', 'cat_otros');
  eq(res('Libreria Ficticia'), ['', ''], 'no aprende de "Otros"');
  await tx('Netflix', 'cat_otros');
  eq(res('Netflix'), ['cat_suscripciones', 'keywords'], 'con historial solo en "Otros" sigue con RULES');
  await tx('Libreria Ficticia', 'cat_educacion');
  eq(res('Libreria Ficticia'), ['cat_educacion', 'history'], '"Otros" no cuenta como categoría distinta');
  await tx('Cliente Ficticio', 'cat_otros_ing', 'income');
  eq(res('Cliente Ficticio', { type: 'income' }), ['', ''], 'tampoco de "Otros ingresos"');
  await fails(Z.saveRule(St, { name: 'Libreria', type: 'expense', categoryId: 'cat_otros' }), 'una regla no puede asignar "Otros"');
  eq(B.guessCategory([{ type: 'expense', categoryId: 'cat_otros', description: 'Netflix', date: '2026-01-01' }], { type: 'expense', description: 'Netflix' }), '', 'los extractos tampoco aprenden de "Otros"');

  // ---- 5. Historial con categorías distintas ----
  await tx('Variado', 'cat_compras'); await tx('Variado', 'cat_salud'); await tx('Variado', 'cat_salud');
  let r = Z.resolve(St, { description: 'Variado', type: 'expense' });
  eq([r.categoryId, r.suggestion], ['', 'cat_salud'], 'no adivina y sugiere la más usada');
  m = msg('Pagaste $20.000 en VARIADO');
  ok(m.action === 'review' && m.unclear && m.preset.categoryId === 'cat_salud' && !m.tx, 'el mensaje va a revisión con la sugerencia', m);
  await tx('Exito', 'cat_alimentacion'); await tx('Exito', 'cat_hogar_inexistente').catch(() => {}); await tx('Exito', 'cat_compras');
  eq(res('Exito'), ['', ''], 'un historial mezclado no cae en RULES');

  // Mismo comercio
  ok(Z.sameMerchant('exito calle 80', 'exito'), 'la sucursal es el mismo comercio');
  ok(!Z.sameMerchant('tienda don jose', 'tienda') && !Z.sameMerchant('exitosa', 'exito'), 'palabras genéricas o parecidas no');
  eq(Z.merchantKey('Envío a José Núñez'), 'jose nunez', 'clave sin tildes ni prefijo');

  // ---- 6. Envíos a personas ----
  await tx('Envío a Ana Ruiz', 'cat_vivienda'); await tx('Envío a Ana Ruiz', 'cat_vivienda');
  m = msg('Enviaste $50.000 a ANA RUIZ');
  ok(m.action === 'review' && m.person && m.preset.categoryId === 'cat_vivienda' && !m.tx, 'persona con historial constante: igual a revisar', m);
  ok(msg('Transferiste $50.000 a NETFLIX').action === 'review', 'un envío no usa RULES');
  m = msg('Pagaste $50.000 a CARLOS PEREZ en tu Nequi');
  ok(m.action === 'review' && m.person && m.merchant === 'Carlos Perez', '"pagaste a" alguien: a revisar', m);
  ok(msg('Pagaste $50.000 a NETFLIX').action === 'save', '"pagaste a" un comercio conocido se registra');
  await Z.saveRule(St, { name: 'Envío a Ana Ruiz', type: 'expense', categoryId: 'cat_vivienda', person: true });
  m = msg('Enviaste $50.000 a ANA RUIZ');
  ok(m.action === 'save' && m.tx.categoryId === 'cat_vivienda', 'con regla para la persona se registra', m);
  ok(msg('Enviaste $50.000 a ANA RUIZ GOMEZ').action === 'review', 'la regla exige el nombre exacto');
  await Z.saveRule(St, { name: 'Carlos', type: 'expense', categoryId: 'cat_compras' });
  ok(msg('Enviaste $50.000 a CARLOS PEREZ').action === 'review', 'una regla de comercio no cubre personas parecidas');

  // ---- 4. Guardar, editar y borrar ----
  const list = Z.rules(St).length;
  let s = await Z.saveRule(St, { name: 'Libreria Ficticia', type: 'expense', categoryId: 'cat_educacion' });
  ok(!s.prev && Z.rules(St).length === list + 1, 'crea');
  s = await Z.saveRule(St, { name: 'LIBRERIA FICTICIA', type: 'expense', categoryId: 'cat_compras' });
  ok(s.prev.categoryId === 'cat_educacion' && Z.rules(St).length === list + 1, 'el mismo comercio no se repite');
  await fails(Z.saveRule(St, { name: 'Rappi', type: 'expense', categoryId: 'cat_compras' }, s.rule.id), 'editar no pisa otra regla');
  const old = s.rule.id;
  s = await Z.saveRule(St, { name: 'Libreria', type: 'expense', categoryId: 'cat_educacion' }, old);
  ok(!St.get('settings', old) && res('Libreria Central')[1] === 'rule', 'editar cambia el nombre y cubre sucursales');
  await fails(Z.saveRule(St, { name: '!', type: 'expense', categoryId: 'cat_compras' }), 'nombre vacío');
  await fails(Z.saveRule(St, { name: 'Algo', type: 'income', categoryId: 'cat_compras' }), 'categoría de otro tipo');
  ok(St.settings().id === 'main' && St.settings().currency === 'COP', 'la configuración queda intacta');

  // ---- Sincronización y respaldo ----
  const bk = JSON.parse(JSON.stringify(F.io.buildBackup(St))), v = F.io.validateBackup(bk);
  ok(v.ok && !v.invalid.length && v.data.settings.filter(Z.isRule).length === Z.rules(St).length, 'el respaldo incluye las reglas', v.invalid);
  bk.data.settings.push({ id: 'rule:expense:x', kind: 'categoryRule', type: 'expense', key: 'x', name: 'x', categoryId: 'no_existe' });
  ok(F.io.validateBackup(bk).invalid.length === 1, 'una regla dañada se omite');
  await Z.removeRule(St, s.rule.id);
  ok(!St.get('settings', s.rule.id) && res('Libreria Central')[1] !== 'rule', 'borrar');
  await St.merge(v.data);
  ok(!!St.get('settings', s.rule.id), 'combinar un respaldo recupera la regla');
  const writes = [], fs = { FieldPath: class { constructor(...p) { this.p = p; } }, doc: (_, ...p) => ({ path: p.join('/') }), collection: () => ({}), deleteField: () => null,
    writeBatch: () => ({ set: (ref, d, o) => writes.push([ref.path, o.mergeFields.map(f => f.p[1])]), commit: async () => {} }) };
  const cloud = new F.storage.FirestoreAdapter(S.STORES, { fs, db: {}, uid: 'ana', everSynced: true }), local = St.adapter;
  St.adapter = cloud; await Z.saveRule(St, { name: 'Nube S.A.', type: 'expense', categoryId: 'cat_compras' }); St.adapter = local;
  eq(writes, [['users/ana/data/settings', ['rule:expense:nube s a']]], 'en la nube escribe solo esa regla, en la cuenta del dueño');

  // ---- 7. Movimientos anteriores en "Otros" ----
  const a1 = await tx('Papeleria Sol', 'cat_otros'), a2 = await tx('Papeleria Sol Centro', 'cat_otros'), a3 = await tx('Papeleria Sol', 'cat_salud');
  await tx('Papeleria Luna', 'cat_otros');
  s = await Z.saveRule(St, { name: 'Papeleria Sol', type: 'expense', categoryId: 'cat_educacion' });
  eq(Z.pastInOthers(St, s.rule).map(t => t.id), [a2.id, a1.id], 'lista solo los de ese comercio que están en "Otros"');
  ok(St.get('transactions', a1.id).categoryId === 'cat_otros', 'crear la regla no cambia nada por sí sola');
  const before = await Z.applyToPast(St, s.rule, [a1.id, a3.id]);
  eq([a1, a2, a3].map(t => St.get('transactions', t.id).categoryId), ['cat_educacion', 'cat_otros', 'cat_salud'], 'cambia solo los marcados que están en "Otros"');
  ok(before.length === 1 && before[0].categoryId === 'cat_otros' && St.get('transactions', a1.id).amount === a1.amount, 'devuelve cómo estaban para deshacer');
  const p1 = await tx('Envío a Luis Mora', 'cat_otros');
  await tx('Luis Mora Ferreteria', 'cat_otros');
  s = await Z.saveRule(St, { name: 'Envío a Luis Mora', type: 'expense', categoryId: 'cat_vivienda', person: true });
  eq(Z.pastInOthers(St, s.rule).map(t => t.id), [p1.id], 'persona: solo el nombre exacto');

  // ---- Extractos y categorías eliminadas ----
  const row = d => F.statement.classify(St, { rows: [{ date: '2026-12-01', description: d, amount: 5, direction: 'out', balance: null }] }, St.get('accounts', 'nequi'))[0].categoryId;
  eq(row('Rappi Colombia'), 'cat_compras', 'los extractos usan tus reglas');
  const c = await St.save('categories', { name: 'Mascotas ficticia', kind: 'expense', group: 'Otros', color: '#888888', nature: 'variable', subcategories: [] });
  s = await Z.saveRule(St, { name: 'Perritos', type: 'expense', categoryId: c.id });
  await St.save('categories', Object.assign({}, St.get('categories', c.id), { archived: true }));
  eq(res('Perritos'), ['', ''], 'una categoría archivada no se asigna');
  await St.remove('categories', c.id);
  ok(!St.get('settings', s.rule.id), 'borrar la categoría borra sus reglas');

  console.log('\n' + passed + ' pruebas correctas, ' + failed + ' fallidas');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
