/* Pruebas de los cálculos de Informes. Datos ficticios.  Uso:  node tests/report-tests.js */
'use strict';
const F = require('./harness.js');
const U = F.utils, S = F.schema, L = F.ledger, A = F.analytics, X = F.report, IO = F.io;

let passed = 0, failed = 0;
function ok(c, name, extra) { if (c) passed++; else { failed++; console.log('✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); } }
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, { got: a, expected: b });
const sum = l => U.round2(U.sum(l, x => x.amount));

U.setNow('2026-10-15T12:00:00');
/** Base en memoria mínima: permite también datos dañados que el Store rechazaría. */
function make(d) {
  L.invalidate();
  const x = Object.assign({ accounts: [acc('A', 0)], categories: S.DEFAULT_CATEGORIES, transactions: [], recurring: [], budgets: [], goals: [], investments: [], debts: [], assets: [], settings: [] }, d);
  x.transactions = x.transactions.map((t, i) => Object.assign({ id: 't' + i, accountId: 'A', createdAt: '2026-01-01T00:00:' + U.pad(i) }, t));
  return { all: s => x[s], get: (s, id) => x[s].find(r => r.id === id) };
}
const acc = (id, b, o) => Object.assign({ id, name: 'Cuenta ' + id, type: 'bank', currency: 'COP', initialBalance: b, openedAt: '2026-01-01' }, o);
const debt = (b, o) => Object.assign({ id: 'D', name: 'Crédito ficticio', direction: 'payable', kind: 'consumer', openingBalance: b, principal: b, startDate: '2026-01-01' }, o);
const inv = o => Object.assign({ id: 'I', name: 'Fondo ficticio', type: 'fund', openingContributed: 0, startDate: '2026-01-01', valuations: [] }, o);
const inc = (amount, date, o) => Object.assign({ type: 'income', amount, date, categoryId: 'cat_salario' }, o);
const exp = (amount, date, o) => Object.assign({ type: 'expense', amount, date, categoryId: 'cat_alimentacion' }, o);
const YEAR = { from: '2026-01-01', to: '2026-12-31', prevFrom: '2025-01-01', prevTo: '2025-12-31', prevLabel: '2025' };
const year = (d, th) => X.build(make(d), YEAR, th);
const balances = r => U.round2(r.startNW + r.explained + r.unexplained) === r.endNW;
const ids = r => r.recommendations.map(x => x.id);

// ---------- Período sin datos ----------
let r = year({});
eq([r.summary.count, r.categories.length, r.coverage.first, r.coverage.monthsWithData, r.months.average.income], [0, 0, null, 0, null], 'sin datos: todo vacío');
eq([r.indicators.marginPct, r.indicators.savingsPct, r.reconciliation.unexplained, r.recommendations.length], [null, null, 0, 0], 'sin datos: indicadores nulos y sin recomendaciones');
r = X.build(make({}), { from: '2027-01-01', to: '2027-12-31', prevFrom: '2026-01-01', prevTo: '2026-12-31' });
ok(r.future && r.reconciliation === null && r.months.rows.length === 0, 'período futuro: sin conciliación');

// ---------- Sin período anterior ----------
r = year({ transactions: [inc(1000, '2026-02-01'), exp(300, '2026-04-02')] });
ok(!r.hasPrev && r.notes.some(n => n.text.startsWith('Sin datos de 2025 para comparar')), 'sin período anterior: lo dice', r.notes);
eq([r.coverage.first, r.coverage.last, r.coverage.monthsWithData, r.coverage.monthsTotal], ['2026-02-01', '2026-04-02', 2, 10], 'cobertura hasta hoy');
eq(r.months.average, { income: 500, expense: 150, net: 350 }, 'promedio solo sobre meses con datos');
ok(r.months.rows.find(m => m.key === '2026-03').hasData === false, 'mes vacío marcado');

// ---------- Ingresos en cero ----------
r = year({ transactions: [exp(300, '2026-02-02')] });
eq([r.indicators.marginPct, r.indicators.savingsPct, r.indicators.unassigned], [null, null, -300], 'ingresos en cero: sin porcentajes');
ok(!ids(r).includes('savings') && ids(r).includes('deficit'), 'ingresos en cero: no recomienda tasa de ahorro');

// ---------- Transferencias, ahorro e inversión ----------
r = year({ accounts: [acc('A', 1000), acc('B', 0)], investments: [inv()], transactions: [inc(1000, '2026-02-01'), { type: 'transfer', amount: 400, date: '2026-02-02', toAccountId: 'B' },
  { type: 'saving', amount: 100, date: '2026-02-03', toAccountId: 'B' }, { type: 'investment', amount: 50, date: '2026-02-04', investmentId: 'I' }] });
eq([r.summary.income, r.summary.expense, r.summary.net], [1000, 0, 1000], 'transferencia, ahorro e inversión no son gasto ni ingreso');
eq([r.indicators.marginPct, r.indicators.savingsPct, r.indicators.unassigned], [100, 15, 850], 'margen, tasa de ahorro y sin asignar');
ok(r.reconciliation.unexplained === 0 && balances(r.reconciliation), 'transferencias: concilia');

// ---------- Deudas ----------
r = year({ debts: [debt(5000, { interestRate: 20 })], transactions: [inc(3000, '2026-02-01'), { type: 'debt_payment', amount: 1100, interestAmount: 100, date: '2026-03-01', debtId: 'D' }] });
eq([r.summary.expense, r.summary.principalPaid, r.summary.net], [100, 1000, 2900], 'solo los intereses son gasto');
eq([r.indicators.unassigned, r.indicators.unassignedAfterDebt], [2900, 1900], 'sin asignar después de deudas');
ok(r.reconciliation.unexplained === 0 && r.reconciliation.opening.amount === -5000, 'deuda inicial: concilia');
ok(!ids(r).includes('savings'), 'abonos a capital cuentan antes de recomendar ahorrar más');
ok(!r.notes.some(n => n.id === 'noInterest'), 'con intereses registrados no avisa');
r = year({ debts: [debt(5000, { interestRate: 20 })], transactions: [inc(30000, '2026-02-01'), { type: 'debt_payment', amount: 1000, date: '2026-03-01', debtId: 'D' }] });
ok(r.notes.some(n => n.id === 'noInterest' && n.count === 1), 'avisa pago sin intereses');
const sv = r.recommendations.find(x => x.id === 'savings');
eq(sv && sv.impact, 2000, 'faltante de ahorro descuenta los abonos (10 % de 30.000 − 1.000)');
r = year({ debts: [debt(500, { direction: 'receivable' })], transactions: [{ type: 'debt_payment', amount: 220, interestAmount: 20, date: '2026-03-01', debtId: 'D' }] });
ok(r.summary.income === 20 && r.reconciliation.unexplained === 0, 'préstamo por cobrar: interés es ingreso y concilia');

// ---------- Saldos iniciales y patrimonio negativo ----------
r = year({ accounts: [acc('A', 200), acc('T', -900, { type: 'credit_card' }), acc('V', 70, { openedAt: '2025-06-01' })], debts: [debt(4000)], transactions: [inc(1000, '2026-02-01'), exp(400, '2026-02-02')] });
let c = r.reconciliation;
eq([c.startNW, c.flow, c.opening.amount, c.endNW, c.unexplained], [70, 600, -4700, -4030, 0], 'saldos iniciales explican el patrimonio negativo');
eq([c.end.assets, c.end.liabilities], [870, 4900], 'desglose de activos y deudas');
eq(c.opening.items.map(i => i.id), ['D', 'T', 'A'], 'saldos iniciales por impacto; excluye los de años anteriores');

// ---------- Valorización ----------
r = year({ investments: [inv({ openingContributed: 1000, valuations: [{ date: '2026-02-01', value: 1000, at: '1970' }, { date: '2026-06-01', value: 1300, at: '2026-06-01T10' }] })],
  assets: [{ id: 'C', name: 'Moto', kind: 'vehicle', valuations: [{ date: '2025-05-01', value: 800 }, { date: '2026-05-01', value: 600 }] }],
  transactions: [inc(500, '2026-01-05'), { type: 'investment', amount: 100, date: '2026-03-01', investmentId: 'I' }] });
c = r.reconciliation;
eq([c.opening.amount, c.valuation.amount, c.unexplained], [1000, 0, 0], 'valorización: +200 inversión y −200 moto');
eq(c.valuation.items.map(i => i.amount), [200, -200], 'valorización por ítem');

// ---------- Casos detectados sin tocar los cálculos globales ----------
r = year({ accounts: [acc('A', 1000)], debts: [debt(300)], transactions: [{ type: 'debt_payment', amount: 200, date: '2026-02-01', debtId: 'D' }, { type: 'debt_payment', amount: 500, date: '2026-03-01', debtId: 'D' }] });
c = r.reconciliation;
eq([c.overpaid.amount, c.unexplained, c.overpaid.movements.map(m => [m.tx.id, m.amount])], [-400, 0, [['t1', 400]]], 'pago mayor que la deuda: monto y movimiento');
ok(ids(r).includes('anomalies'), 'recomienda revisar el pago de más');
r = year({ accounts: [acc('A', 1000)], investments: [inv()], transactions: [{ type: 'investment', amount: 300, date: '2026-02-01', investmentId: 'I' }, { type: 'investment_withdrawal', amount: 450, date: '2026-03-01', investmentId: 'I' }] });
c = r.reconciliation;
eq([c.overdrawn.amount, c.unexplained, c.overdrawn.movements.map(m => m.tx.id)], [150, 0, ['t1']], 'retiro mayor que la inversión');
r = year({ accounts: [acc('A', 0), acc('U', 900, { currency: 'USD' })], debts: [debt(300)], transactions: [{ type: 'debt_payment', amount: 50, date: '2026-03-01', debtId: 'D', accountId: 'U' }, exp(10, '2026-03-02', { accountId: 'U' })] });
c = r.reconciliation;
eq([c.foreign.amount, c.unexplained, c.foreign.movements.length], [50, 0, 1], 'operación entre monedas: solo la que cambia el patrimonio');
r = X.build(make({ accounts: [acc('A', 1000)], debts: [debt(300)], transactions: [{ type: 'debt_payment', amount: 500, date: '2026-03-01', debtId: 'D' }] }), { from: '2026-04-01', to: '2026-04-30', prevFrom: '2026-03-01', prevTo: '2026-03-31' });
eq([r.reconciliation.overpaid.amount, r.reconciliation.unexplained], [0, 0], 'el exceso de un período anterior no se repite');

// ---------- Diferencia sin explicar ----------
r = year({ transactions: [inc(1000, '2026-02-01'), exp(250, '2026-02-02', { accountId: 'BORRADA' })] });
c = r.reconciliation;
eq([c.unexplained, c.suspects.length, r.recommendations[0].id], [250, 1, 'unexplained'], 'cuenta inexistente: diferencia visible, no forzada a 0');
ok(balances(c), 'la suma con la diferencia da el patrimonio final');
r = year({ investments: [inv({ openingContributed: 700 })] });
eq([r.reconciliation.opening.amount, r.reconciliation.unexplained], [700, -700], 'capital guardado que el patrimonio no refleja queda sin explicar');

// ---------- Programados ----------
r = year({ transactions: [inc(1000, '2026-10-15'), exp(100, '2026-10-16'), exp(50, '2027-01-01')] });
eq([r.cut, r.summary.net, r.scheduled.count, r.scheduled.expense, r.reconciliation.unexplained], ['2026-10-15', 1000, 1, 100, 0], 'corta en hoy (incluido) y separa lo programado');
r = X.build(make({ transactions: [inc(5, '2026-08-31')] }), { from: '2026-08-01', to: '2026-08-31', prevFrom: '2026-07-01', prevTo: '2026-07-31' });
eq([r.cut, r.isCut, r.summary.income, r.scheduled.count], ['2026-08-31', false, 5, 0], 'período cerrado: corta en su último día');

// ---------- Categorías y fuentes completas ----------
const cats = S.DEFAULT_CATEGORIES.filter(x => x.kind === 'expense').slice(0, 8), srcs = S.DEFAULT_CATEGORIES.filter(x => x.kind === 'income').slice(0, 7);
r = year({ transactions: cats.map((k, i) => exp(100.1 * (i + 1), '2026-02-01', { categoryId: k.id })).concat(srcs.map((k, i) => inc(33.33 * (i + 1), '2026-02-01', { categoryId: k.id })),
  [exp(7.07, '2026-02-01', { categoryId: null }), exp(3, '2026-02-01', { categoryId: 'no-existe' }), inc(9.99, '2026-02-01', { categoryId: undefined })]) });
const full = x => U.round2(sum(x.top) + (x.rest ? x.rest.amount : 0));
eq([full(r.expenseRows), full(r.incomeRows)], [r.summary.expense, r.summary.income], 'categorías y fuentes suman exactamente sus totales');
eq([r.expenseRows.top.length, r.expenseRows.rest.count, r.incomeRows.rest.count], [5, 4, 3], 'top 5 + resto');
ok(r.categories.filter(x => x.name === 'Sin categoría').length === 1 && r.categories.find(x => x.id === null).amount === 10.07, 'sin categoría agrupado en una fila');
ok(r.incomeCategories.some(x => x.name === 'Sin fuente' && x.amount === 9.99), 'ingreso sin fuente visible');

// ---------- Otros y recomendaciones ----------
r = year({ transactions: [inc(1000, '2026-02-01'), exp(20, '2026-02-02', { categoryId: 'cat_otros' }), exp(80, '2026-02-03', { categoryId: 'cat_otros' }), exp(100, '2026-02-04'), exp(60, '2026-02-05', { categoryId: 'cat_ahorro' }), exp(50, '2025-02-04')] });
ok(r.comparable, 'mismos meses con datos: comparable');
eq([r.others.amount, r.others.list.map(x => x.amount)], [100, [80, 20]], 'detalle de Otros de mayor a menor');
eq(r.recommendations.map(x => [x.id, x.impact]), [['others', 100], ['savings', 100], ['savingAsExpense', 60], ['category:cat_alimentacion', 50]], 'recomendaciones ordenadas por impacto');
ok(r.recommendations.every(x => /\$/.test(x.text) && x.action), 'cada recomendación trae cifra y acción');
ok(!ids(year({ transactions: [inc(1000, '2026-02-01'), exp(5, '2026-02-02', { categoryId: 'cat_otros' }), exp(95, '2026-02-02')] })).includes('others'), '"Otros" de 5 % exacto no se marca');
eq(year({ transactions: [inc(1000, '2026-02-01'), exp(80, '2026-02-02', { categoryId: 'cat_otros' })] }, { maxRecommendations: 1 }).recommendations.length, 1, 'umbrales configurables');

r = year({ transactions: [exp(100, '2026-02-04'), exp(100, '2026-03-04'), exp(50, '2025-02-04')] });
ok(!r.comparable && r.notes.some(n => n.id === 'partialPrev') && !ids(r).some(i => i.startsWith('category:')), 'período anterior con menos meses: avisa y no recomienda por categoría');

// ---------- Cada recomendación lleva a sus movimientos exactos ----------
const tipOf = (x, id) => x.recommendations.find(t => t.id === id), txIds = t => t.movements.map(m => m.tx.id);
r = year({ transactions: [inc(1000, '2026-02-01'), exp(20, '2026-02-02', { categoryId: 'cat_otros' }), exp(80, '2026-02-03', { categoryId: 'cat_otros' }), exp(40, '2026-02-04'), exp(60, '2026-02-05', { categoryId: 'cat_ahorro' }),
  exp(70, '2026-02-06', { categoryId: 'cat_inversiones' }), exp(60, '2026-02-07'), exp(50, '2025-02-04'), exp(999, '2026-10-20')] });
eq(txIds(tipOf(r, 'others')), ['t2', 't1'], 'Otros: sus movimientos, el mayor primero');
eq(txIds(tipOf(r, 'savingAsExpense')), ['t5', 't4'], 'ahorro como gasto: los de ambas categorías');
eq([txIds(tipOf(r, 'category:cat_alimentacion')), tipOf(r, 'category:cat_alimentacion').categoryId], [['t6', 't3'], 'cat_alimentacion'], 'categoría que subió: solo los del período, sin anteriores ni programados');
eq([txIds(tipOf(r, 'savings')), tipOf(r, 'savings').route], [[], 'metas'], 'subir el ahorro no tiene un movimiento concreto: va a metas');
r = year({ transactions: [inc(10, '2026-02-01'), exp(30, '2026-02-02', { categoryId: 'no-existe' })] });
eq(txIds(tipOf(r, 'deficit')), ['t1'], 'déficit: movimientos de la mayor categoría, también sin categoría válida');
r = year({ transactions: [exp(250, '2026-02-02', { accountId: 'BORRADA' })] });
eq([txIds(tipOf(r, 'unexplained')), tipOf(r, 'unexplained').route], [['t0'], null], 'diferencia sin explicar: lleva al movimiento');
r = year({ accounts: [acc('A', 1000)], debts: [debt(300, { interestRate: 20 })], transactions: [{ type: 'debt_payment', amount: 500, date: '2026-03-01', debtId: 'D' }] });
eq([txIds(tipOf(r, 'anomalies')), r.notes.find(n => n.id === 'noInterest').movements.map(m => m.tx.id)], [['t0'], ['t0']], 'pago de más y aviso sin intereses: llevan al pago');

// ---------- Deuda nueva: una compra a crédito se resta una sola vez ----------
const card = o => acc('T', 0, Object.assign({ name: 'Tarjeta ficticia', type: 'credit_card' }, o));
const after = x => [x.indicators.unassigned, x.indicators.principalPaid, x.indicators.newDebt, x.indicators.unassignedAfterDebt];
const bank = t => { const d = make(t); return [X.build(d, YEAR), L.accountBalance(d, 'A', '2026-10-15')]; };
const loan = (amount, date, o) => Object.assign({ type: 'loan_received', amount, date, debtId: 'D' }, o);
const pay = (amount, date, o) => Object.assign({ type: 'debt_payment', amount, date, debtId: 'D' }, o);
let cash;
[r, cash] = bank({ debts: [debt(0)], transactions: [inc(1000, '2026-02-01'), loan(100, '2026-02-02'), exp(100, '2026-02-02'), pay(100, '2026-03-01')] });
eq([after(r), cash], [[900, 100, 100, 900], 900], 'compra a crédito (deuda) pagada en el período: resta una sola vez');
[r, cash] = bank({ accounts: [acc('A', 0), card()], transactions: [inc(1000, '2026-02-01'), exp(100, '2026-02-02', { accountId: 'T' }), { type: 'transfer', amount: 100, date: '2026-03-01', toAccountId: 'T' }] });
eq([after(r), cash], [[900, 100, 100, 900], 900], 'compra con tarjeta-cuenta pagada en el período: resta una sola vez');
[r, cash] = bank({ accounts: [acc('A', 0), card()], transactions: [inc(1000, '2026-02-01'), exp(100, '2026-02-02', { accountId: 'T' })] });
eq([after(r), cash], [[900, 0, 100, 1000], 1000], 'compra con tarjeta sin pagar: el dinero sigue en la cuenta');
[r, cash] = bank({ accounts: [acc('A', 0), card({ initialBalance: -400, openedAt: '2026-02-01' })], debts: [debt(300)], transactions: [inc(1000, '2026-02-01'), pay(60, '2026-03-01', { interestAmount: 10 }), { type: 'transfer', amount: 150, date: '2026-03-01', toAccountId: 'T' }] });
eq([after(r), cash, r.debts.total.opening, r.debts.total.registered], [[990, 200, 0, 790], 790, 700, 700], 'los saldos iniciales no son deuda nueva');
eq(r.debts.rows.map(x => [x.kind, x.opening, x.added, x.paid, x.interest, x.balance, x.gap]), [['card', 400, 0, 150, 0, 250, 0], ['debt', 300, 0, 50, 10, 250, 0]], 'tabla de deudas: cada fila cuadra');
r = year({ accounts: [acc('A', 0), card()], transactions: [inc(1000, '2026-02-01'), exp(500, '2026-02-02', { accountId: 'T' }), { type: 'transfer', amount: 500, date: '2026-03-01', toAccountId: 'T' }] });
ok(r.indicators.debtReduction === 0 && tipOf(r, 'savings').impact === 100, 'pagar compras del mismo período no cuenta como ahorro');
r = year({ accounts: [acc('A', 0), card()], transactions: [{ type: 'transfer', amount: 150, date: '2026-02-01', toAccountId: 'T' }, exp(100, '2026-02-02', { accountId: 'T' })] });
eq([r.debts.rows.length, r.indicators.newDebt], [0, 0], 'comprar con saldo a favor de la tarjeta no crea deuda');
r = year({ debts: [debt(300, { interestRate: 24, monthlyPayment: 50 })], transactions: [pay(500, '2026-03-01'), loan(70, '2026-10-20')] });
eq(r.debts.rows.map(x => [x.balance, x.gap, x.rate, x.payment, x.added]), [[0, 200, 24, 50, 0]], 'pago de más visible, tasa y cuota; lo programado no cuenta');
r = year({ debts: [debt(300, { kind: 'credit_card' }), debt(80, { id: 'R', direction: 'receivable' })], transactions: [exp(100, '2026-02-02', { paymentMethod: 'Tarjeta de crédito' }), pay(100, '2026-03-01')] });
eq([r.notes.find(n => n.id === 'cardFromBank').movements.map(m => m.tx.id), r.debts.rows.map(x => x.id)], [['t0'], ['D']], 'avisa compra con tarjeta descontada del banco; lo que te deben no es deuda');

// ---------- El margen del mes (página Mes) coincide con Informes ----------
const FEB = { from: '2026-02-01', to: '2026-02-28', prevFrom: '2026-01-01', prevTo: '2026-01-31' };
/** Mismo mes en ambos lados: [margen, sin asignar después de deudas, saldo del banco]. */
const both = t => { const d = make(t), x = X.build(d, FEB); return [A.monthMargin(d, '2026-02').margin, x.indicators.unassignedAfterDebt, L.accountBalance(d, 'A', FEB.to), x]; };
const withCard = tx => ({ accounts: [acc('A', 0), card()], transactions: [inc(1000, '2026-02-01')].concat(tx) });
const buy = (amount, date) => exp(amount, date, { accountId: 'T' });
const toCard = (amount, date) => ({ type: 'transfer', amount, date, toAccountId: 'T' });
let m = both(withCard([buy(100, '2026-02-02'), toCard(100, '2026-02-20')]));
eq(m.slice(0, 3), [900, 900, 900], 'margen = Informes: tarjeta como cuenta');
m = both({ debts: [debt(0)], transactions: [inc(1000, '2026-02-01'), loan(100, '2026-02-02'), exp(100, '2026-02-02'), pay(100, '2026-02-20')] });
eq(m.slice(0, 3), [900, 900, 900], 'margen = Informes: deuda con desembolso, compra y pago');
m = both({ debts: [debt(300)], transactions: [inc(1000, '2026-02-01'), exp(100, '2026-02-02', { paymentMethod: 'Tarjeta de crédito' }), pay(100, '2026-02-20')] });
eq(m.slice(0, 3), [800, 800, 800], 'margen = Informes: sin desembolso registrado');

// ---------- Avance en efectivo y devolución ----------
const flows = x => { const w = x.debts.rows[0]; return [w.added, w.paid, w.balance, w.gap]; };
m = both(withCard([{ type: 'transfer', amount: 200, date: '2026-02-05', accountId: 'T', toAccountId: 'A' }]));
eq([m.slice(0, 3), flows(m[3])], [[1200, 1200, 1200], [200, 0, 200, 0]], 'avance desde tarjeta: es deuda nueva');
m = both(withCard([buy(100, '2026-02-02'), inc(40, '2026-02-10', { accountId: 'T', categoryId: 'cat_otros_ing' })]));
eq([m.slice(0, 3), flows(m[3]), m[3].debts.total.refunded], [[1000, 1000, 1000], [60, 0, 60, 0], 40], 'devolución: baja la deuda nueva y no es abono');
m = both(withCard([buy(100, '2026-01-20'), inc(100, '2026-02-10', { accountId: 'T', categoryId: 'cat_otros_ing' })]));
eq([m.slice(0, 3), flows(m[3])], [[1000, 1000, 1000], [-100, 0, 0, 0]], 'devolución de una compra de otro mes: deuda nueva negativa, sin abono');
m = both(withCard([buy(100, '2026-02-02'), toCard(100, '2026-02-05'), inc(100, '2026-02-10', { accountId: 'T', categoryId: 'cat_otros_ing' })]));
eq([m[0] === m[1], flows(m[3])], [true, [100, 100, 0, 0]], 'devolución después de pagar: queda como saldo a favor');

// ---------- Cupo diario: la misma compra a crédito se resta una sola vez ----------
const OCT = '2026-10-0';
/** Cupo de un mes con ingreso de 1.000: (1.000 − lo que ya se comprometió) ÷ 17 días que quedan. */
const quota = (tx, o) => F.advisor.monthClose(make(Object.assign({ accounts: [acc('A', 0), card()], debts: [debt(0)], transactions: [inc(1000, OCT + '1')].concat(tx) }, o))).dailyAllowance;
const daily = v => U.round2(v / 17), none = { nature: 'fixed' }; // gasto fijo: sin ritmo variable que proyectar
eq(quota([exp(100, OCT + '2', Object.assign({ accountId: 'T' }, none)), toCard(100, OCT + '5')]), daily(900), 'cupo: tarjeta como cuenta, compra y pago');
eq(quota([loan(100, OCT + '2'), exp(100, OCT + '2', none), pay(100, OCT + '5')]), daily(900), 'cupo: deuda con desembolso, compra y pago');
eq(quota([exp(100, OCT + '2', none), pay(100, OCT + '5')], { debts: [debt(300)] }), daily(800), 'cupo: sin desembolso registrado');
eq(quota([exp(100, OCT + '2', Object.assign({ accountId: 'T' }, none))]), daily(900), 'cupo: la compra con tarjeta sin pagar sí lo baja');
eq([quota([loan(500, OCT + '2')]), quota([{ type: 'transfer', amount: 200, date: OCT + '5', accountId: 'T', toAccountId: 'A' }])], [daily(1000), daily(1000)], 'cupo: ni un préstamo ni un avance lo suben');
eq(quota([toCard(150, OCT + '5')], { accounts: [acc('A', 0), card({ initialBalance: -400 })] }), daily(850), 'cupo: pagar deuda anterior de la tarjeta lo baja');
eq(quota([exp(100, '2026-09-20', { accountId: 'T' }), inc(100, OCT + '6', { accountId: 'T', categoryId: 'cat_otros_ing' })], {}) <= daily(1000), true, 'cupo: una devolución de otro mes no lo sube');
eq(quota([loan(100, OCT + '2'), exp(100, OCT + '2', none)], { recurring: [{ id: 'r', name: 'Pago ficticio', type: 'debt_payment', amount: 100, accountId: 'A', debtId: 'D', frequency: 'monthly', nextDate: '2026-10-20', startDate: '2026-10-20', anchorDay: 20, active: true }] }), daily(900), 'cupo: el pago programado de esa compra tampoco se resta dos veces');

// ---------- Exportación ----------
const db = make({ transactions: [inc(1000, '2026-02-01', { description: 'Nómina; ficticia' })] });
const csv = IO.parseCSV(IO.transactionsCSV(db, A.filterTransactions(db, { from: '2026-01-01', to: '2026-12-31' }).reverse())).rows;
ok(['fecha', 'tipo', 'categoria', 'cuenta', 'descripcion', 'valor'].every(h => csv[0].includes(h)) && csv.length === 2, 'CSV con las columnas pedidas');

// ---------- Datos de ejemplo: la identidad se cumple mes a mes ----------
(async () => {
  const St = F.Store;
  await St.init(new F.storage.MemoryAdapter(S.STORES));
  await F.demo.load(St);
  let months = 0;
  for (const k of U.monthRange(L.firstDataMonth(St), U.currentMonthKey())) {
    const x = X.build(St, { from: U.monthStart(k), to: U.monthEnd(k), prevFrom: U.monthStart(U.addMonthKey(k, -1)), prevTo: U.monthEnd(U.addMonthKey(k, -1)) });
    months++;
    ok(Math.abs(x.reconciliation.unexplained) < 0.01, 'demo ' + k + ': concilia', x.reconciliation.unexplained);
    const overdraft = U.sum(St.all('accounts').filter(a => a.type !== 'credit_card' && a.currency === 'COP'), a => Math.max(0, -L.accountBalance(St, a.id, x.cut)));
    ok(x.debts.rows.every(d => Math.abs(d.gap) < 0.01) && Math.abs(x.debts.total.balance - x.reconciliation.end.debts + overdraft - x.reconciliation.end.cardDebt) < 0.01, 'demo ' + k + ': la tabla de deudas cuadra con el patrimonio', x.debts);
    const mm = A.monthMargin(St, k);
    if (k < U.currentMonthKey()) ok(Math.abs(mm.margin - mm.scheduledIn + mm.scheduled + mm.goalsPending - x.indicators.unassignedAfterDebt) < 0.01, 'demo ' + k + ': margen del mes = Informes (sin programados ni metas)', mm);
    ok(full(x.expenseRows) === x.summary.expense && full(x.incomeRows) === x.summary.income, 'demo ' + k + ': categorías y fuentes completas');
  }
  ok(months > 6, 'demo cubre varios meses', months);
  console.log(passed + ' pruebas de Informes correctas, ' + failed + ' fallidas');
  process.exit(failed ? 1 : 0);
})();
