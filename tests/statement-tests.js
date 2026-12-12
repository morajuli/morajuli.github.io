/* Pruebas del lector de extractos bancarios.  Uso:  node tests/statement-tests.js */
'use strict';
const F = require('./harness.js');
const U = F.utils, S = F.schema, St = F.Store, X = F.statement;
let passed = 0, failed = 0;
function ok(c, n, extra) { if (c) passed++; else { failed++; console.log('✗ ' + n + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); } }
function eq(a, b, n) { ok(JSON.stringify(a) === JSON.stringify(b), n, { got: a, expected: b }); }

(async () => {
  U.setNow('2026-12-12T10:00:00');

  // --- Estilo Bancolombia (ahorros): FECHA DESCRIPCIÓN ... VALOR SALDO, formato 1,234.56 y signo negativo ---
  const banco = [
    'BANCOLOMBIA S.A.  ESTADO DE CUENTA',
    'DESDE: 2026/11/01  HASTA: 2026/11/30',
    'FECHA  DESCRIPCIÓN  SUCURSAL  DCTO.  VALOR  SALDO',
    'SALDO ANTERIOR  1,500,000.00',
    '1/11  PAGO DE NOMINA EMPRESA SAS  3,200,000.00  4,700,000.00',
    '2/11  COMPRA EN EXITO CALLE 80  -185,300.00  4,514,700.00',
    '3/11  RETIRO CAJERO AV 68  -300,000.00  4,214,700.00',
    '5/11  CUOTA MANEJO TARJETA DEBITO  -14,990.00  4,199,710.00',
    '5/11  GMF 4X1000  -1,320.00  4,198,390.00',
    '8/11  TRANSFERENCIA A NEQUI 3001234567  -200,000.00  3,998,390.00',
    '9/11  PAGO PSE NETFLIX  -38,900.00  3,959,490.00',
    '10/11  ABONO INTERESES AHORROS  1,250.00  3,960,740.00',
    'TOTAL ABONOS  3,201,250.00'
  ];
  const p1 = X.parseLines(banco);
  eq(p1.rows.length, 8, 'Bancolombia: 8 movimientos (sin saldo anterior ni totales)');
  eq(p1.signMethod, 'balance', 'Bancolombia: signo por cambio de saldo');
  eq(p1.rows.map(r => r.direction), ['in', 'out', 'out', 'out', 'out', 'out', 'out', 'in'], 'Bancolombia: entradas y salidas');
  eq(p1.rows[0].date, '2026-11-01', 'Bancolombia: año deducido del período');
  eq(p1.rows[1].amount, 185300, 'Bancolombia: valor en formato 1,234.56');
  eq(p1.period, { from: '2026-11-01', to: '2026-11-10' }, 'Bancolombia: período');

  // Clasificación contra una base con cuentas
  await St.init(new F.storage.MemoryAdapter(S.STORES));
  const banc = await St.save('accounts', { name: 'Bancolombia', type: 'bank', currency: 'COP', initialBalance: 0, openedAt: '2026-01-01' });
  const nequi = await St.save('accounts', { name: 'Nequi', type: 'wallet', currency: 'COP', initialBalance: 0, openedAt: '2026-01-01' });
  const cash = await St.save('accounts', { name: 'Efectivo', type: 'cash', currency: 'COP', initialBalance: 0, openedAt: '2026-01-01' });
  await St.save('transactions', { date: '2026-11-02', type: 'expense', amount: 185300, accountId: banc.id, categoryId: 'cat_alimentacion', description: 'Compra en Exito Calle 80' });
  const rows = X.classify(St, p1, banc);
  const by = d => rows.find(r => r.description.toLowerCase().includes(d));
  eq([by('nomina').type, by('nomina').categoryId], ['income', 'cat_salario'], 'nómina → ingreso / salario');
  eq([by('retiro').type, by('retiro').toAccountId], ['transfer', cash.id], 'retiro → transferencia a efectivo');
  eq(by('cuota manejo').categoryId, 'cat_comisiones', 'cuota de manejo → comisiones');
  eq(by('gmf').categoryId, 'cat_comisiones', '4x1000 → comisiones');
  eq([by('nequi').type, by('nequi').toAccountId], ['transfer', nequi.id], 'transferencia a Nequi → entre tus cuentas');
  eq(by('netflix').categoryId, 'cat_suscripciones', 'Netflix → suscripciones');
  eq([by('exito').duplicate, by('exito').include], [true, false], 'compra ya registrada → duplicado, no se incluye');
  ok(!/\d{6,}/.test(by('nequi').description), 'se quitan números de referencia largos');

  const tx = X.toTransaction(by('retiro'), banc);
  eq([tx.type, tx.accountId, tx.toAccountId, tx.amount], ['transfer', banc.id, cash.id, 300000], 'fila → movimiento de transferencia');
  const rep = X.report(St, rows);
  eq([rep.income, rep.expense], [3201250, 185300 + 14990 + 1320 + 38900], 'informe: ingresos y gastos (sin transferencias)');
  eq(rep.fees, 16310, 'informe: comisiones y 4x1000');
  ok(rep.findings.some(f => f.title.indexOf('comisiones') > 0), 'informe: hallazgo de comisiones');

  // --- Estilo Nequi: más reciente primero, $ y formato es-CO ---
  const nq = [
    'Extracto Nequi  Periodo: 1 de noviembre de 2026 al 30 de noviembre de 2026',
    'Fecha  Descripción  Valor  Saldo',
    '20/11/2026  Pago en RAPPI COLOMBIA  $ -45.900,00  $ 154.100,00',
    '15/11/2026  Recibiste de MARIA PEREZ  $ 100.000,00  $ 200.000,00',
    '10/11/2026  Pago en TIENDA D1  $ -50.000,00  $ 100.000,00',
    '01/11/2026  Recarga desde Bancolombia  $ 150.000,00  $ 150.000,00'
  ];
  const p2 = X.parseLines(nq);
  eq(p2.rows.length, 4, 'Nequi: 4 movimientos');
  eq(p2.rows.map(r => r.direction), ['out', 'in', 'out', 'in'], 'Nequi: dirección con orden descendente');
  eq(p2.rows[0].amount, 45900, 'Nequi: valor en formato es-CO');
  const r2 = X.classify(St, p2, nequi);
  eq(r2[0].categoryId, 'cat_restaurantes', 'Rappi → restaurantes');
  eq(r2[2].categoryId, 'cat_alimentacion', 'D1 → alimentación');
  eq([r2[3].type, r2[3].fromAccountId], ['transfer', banc.id], 'recarga desde Bancolombia → transferencia entrante');

  // --- Estilo Nu (tarjeta): fechas "12 DIC", sin saldo, pagos como abono ---
  const nu = [
    'Nu Colombia  Extracto tarjeta de crédito  Fecha de corte: 05/12/2026',
    '12 NOV  UBER TRIP  $ 18.500',
    '14 NOV  AMAZON MARKETPLACE  $ 230.000',
    '20 NOV  PAGO RECIBIDO GRACIAS  $ 500.000',
    '28 NOV  SPOTIFY  $ 16.900',
    '02 DIC  INTERESES CORRIENTES  $ 12.345'
  ];
  const card = await St.save('accounts', { name: 'Nu', type: 'credit_card', currency: 'COP', initialBalance: 0, openedAt: '2026-01-01' });
  const p3 = X.parseLines(nu, { creditCard: true });
  eq(p3.rows.length, 5, 'Nu: 5 movimientos');
  eq(p3.rows[4].date, '2026-12-02', 'Nu: fecha con mes en texto');
  eq(p3.rows.map(r => r.direction), ['out', 'out', 'in', 'out', 'out'], 'Nu: compras salen, pago entra');
  const r3 = X.classify(St, p3, card);
  eq([r3[2].type, r3[2].needsSource, r3[2].include], ['transfer', true, false], 'pago de la tarjeta: pide cuenta de origen y no se incluye solo');
  eq(r3[0].categoryId, 'cat_transporte', 'Uber → transporte');
  eq(r3[1].categoryId, 'cat_compras', 'Amazon → compras');
  eq(r3[4].categoryId, 'cat_deudas', 'intereses → deudas');

  // --- Texto sin movimientos ---
  eq(X.parseLines(['Hola', 'sin datos']).rows.length, 0, 'texto sin filas');

  console.log('\n' + passed + ' pruebas correctas, ' + failed + ' fallidas');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
