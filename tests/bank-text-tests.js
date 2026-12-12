/* Pruebas del lector de SMS / notificaciones de bancos.  Uso:  node tests/bank-text-tests.js */
'use strict';
const F = require('./harness.js');
const U = F.utils, B = F.bankText;

let passed = 0, failed = 0;
function eq(a, b, name) {
  if (JSON.stringify(a) === JSON.stringify(b)) passed++;
  else { failed++; console.log('✗ ' + name + '  → ' + JSON.stringify({ got: a, expected: b })); }
}
U.setNow('2026-12-12T10:00:00');

eq(B.parseSmsAmount('45.900,00'), 45900, 'monto es-CO con decimales');
eq(B.parseSmsAmount('45,900.00'), 45900, 'monto en-US con decimales');
eq(B.parseSmsAmount('1.250.000'), 1250000, 'monto con miles');
eq(B.parseSmsAmount('3200'), 3200, 'monto sin separadores');

let p = B.parse('Bancolombia le informa Compra por $45.900,00 en EXITO CALLE 80 14:23. 05/12/2026 T.Cred *1234. Inquietudes al 018000931987');
eq([p.amount, p.type, p.description, p.date, p.kind, p.last4], [45900, 'expense', 'Exito Calle 80', '2026-12-05', 'card', '1234'], 'Bancolombia compra con tarjeta');

p = B.parse('Nequi: Pagaste $25.000 en TIENDA DON JOSE.');
eq([p.amount, p.type, p.description], [25000, 'expense', 'Tienda Don Jose'], 'Nequi pago');

p = B.parse('Recibiste $100.000 de MARIA PEREZ en tu Nequi');
eq([p.amount, p.type, p.description], [100000, 'income', 'Maria Perez'], 'Nequi recibido');

p = B.parse('Enviaste $50.000 a JUAN GOMEZ desde tu Nequi');
eq([p.amount, p.type, p.description], [50000, 'expense', 'Envío a Juan Gomez'], 'Nequi envío');

p = B.parse('Bancolombia le informa Retiro por $300.000,00 en CAJERO AV 68. 10/12/2026 cta *5678');
eq([p.amount, p.type, p.kind, p.description, p.last4], [300000, 'transfer', 'withdrawal', 'Retiro de efectivo', '5678'], 'retiro de cajero');

p = B.parse('DAVIVIENDA: Compra aprobada por $120.000 en RAPPI COLOMBIA el 11/12/26');
eq([p.amount, p.type, p.description, p.date], [120000, 'expense', 'Rappi Colombia', '2026-12-11'], 'Davivienda compra');

p = B.parse('Bancolombia: Recibiste un pago de Nomina de EMPRESA SAS por $5.200.000,00 en tu cuenta *5678 el 01/12/2026');
eq([p.amount, p.type], [5200000, 'income', ], 'nómina');

eq(B.parse('Hola, ¿cómo estás?'), null, 'texto sin monto');
eq(B.parse(''), null, 'texto vacío');

p = B.parse('Compra por $45.900,00 en EXITO 01/01/2030');
eq(p.date, null, 'fecha futura se ignora');

// Coincidencia de cuentas y categorías
const accounts = [
  { id: 'a1', name: 'Bancolombia ahorros *5678', type: 'bank' },
  { id: 'a2', name: 'Nequi', type: 'wallet' },
  { id: 'a3', name: 'Visa Bancolombia 1234', type: 'credit_card' },
  { id: 'a4', name: 'Efectivo', type: 'cash' }
];
eq(B.matchAccount(accounts, B.parse('Compra por $45.900,00 en EXITO T.Cred *1234')).id, 'a3', 'tarjeta por últimos 4');
eq(B.matchAccount(accounts, B.parse('Nequi: Pagaste $25.000 en TIENDA')).id, 'a2', 'cuenta por nombre');
eq(B.guessCategory([{ type: 'expense', categoryId: 'cat_alimentacion', description: 'Mercado Exito Calle 80', date: '2026-11-01' }], B.parse('Compra por $10.000 en EXITO CALLE 80')), 'cat_alimentacion', 'categoría aprendida');

console.log('\n' + passed + ' pruebas correctas, ' + failed + ' fallidas');
process.exit(failed ? 1 : 0);
