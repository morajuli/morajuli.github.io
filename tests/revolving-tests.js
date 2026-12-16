/* Pruebas del crédito rotativo (cupo de consumo).  Uso:  node tests/revolving-tests.js */
'use strict';
const F = require('./harness.js');
const U = F.utils, S = F.schema, St = F.Store, L = F.ledger, A = F.analytics, AD = F.advisor;

let passed = 0, failed = 0;
function ok(cond, name, extra) { if (cond) passed++; else { failed++; console.log('✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); } }
function near(a, b, name, eps) { ok(typeof a === 'number' && Math.abs(a - b) <= (eps || 0.5), name, { got: a, expected: b }); }
async function throws(fn, name) { try { await fn(); ok(false, name + ' (no lanzó error)'); } catch (e) { ok(true, name); } }

(async () => {
  U.setNow('2026-10-10T12:00:00');
  await St.init(new F.storage.MemoryAdapter(S.STORES));
  const bank = await St.save('accounts', { name: 'Banco', type: 'bank', currency: 'COP', initialBalance: 0, openedAt: '2026-01-01' });
  const base = { counterparty: 'Banco', direction: 'payable', kind: 'revolving', interestRate: 0, monthlyPayment: 0, startDate: '2026-07-10' };

  // ---------- Validación ----------
  await throws(() => St.save('debts', Object.assign({}, base, { name: 'Sin cupo', openingBalance: 0, principal: 0, revolvingMode: 'term', termMonths: 36 })), 'exige el cupo aprobado');
  await throws(() => St.save('debts', Object.assign({}, base, { name: 'Sin modo', creditLimit: 1000000, openingBalance: 0, principal: 0 })), 'exige el modo de pago mínimo');
  await throws(() => St.save('debts', Object.assign({}, base, { name: 'Plazo 0', creditLimit: 1000000, openingBalance: 0, principal: 0, revolvingMode: 'term', termMonths: 0 })), 'plazo entre 1 y 120');
  await throws(() => St.save('debts', Object.assign({}, base, { name: 'Pct 0', creditLimit: 1000000, openingBalance: 0, principal: 0, revolvingMode: 'percent', minPaymentPct: 0 })), 'porcentaje mayor que 0');
  await throws(() => St.save('debts', Object.assign({}, base, { name: 'Me deben', direction: 'receivable', creditLimit: 1000000, openingBalance: 0, principal: 0, revolvingMode: 'term', termMonths: 12 })), 'un rotativo no puede ser «me deben»');

  // ---------- Modo plazo: cada uso a 36 meses ----------
  const rot = await St.save('debts', Object.assign({}, base, { name: 'Rotativo', creditLimit: 10000000, principal: 10000000, openingBalance: 3600000, revolvingMode: 'term', termMonths: 36 }));
  for (const d of ['2026-08-10', '2026-09-10', '2026-10-10']) await St.save('transactions', { date: d, type: 'debt_payment', amount: 100000, interestAmount: 0, accountId: bank.id, debtId: rot.id });
  await St.save('transactions', { date: '2026-10-01', type: 'loan_received', amount: 1200000, accountId: bank.id, debtId: rot.id });
  let d = St.get('debts', rot.id);
  let p = L.revolvingPlan(St, d, U.today());
  near(p.balance, 4500000, 'saldo usado = inicial − abonos + nuevo uso');
  near(p.capital, 100000 + 1200000 / 36, 'capital del mes = cuota de cada uso');
  near(p.minimum, p.capital, 'sin tasa, el mínimo es solo capital');
  ok(p.months === 36 && p.finishes, 'termina cuando vence el último uso (36 meses)', p.months);
  near(p.totalInterest, 0, 'sin tasa no hay intereses');
  let sm = L.debtSummary(St, d, U.today());
  near(sm.revolving.utilization, 45, 'uso del cupo 45 %');
  near(sm.revolving.available, 5500000, 'cupo disponible');
  near(sm.progress, 45, 'la barra muestra el uso del cupo');
  near(sm.revolving.in12.payment, 4500000 / 12, 'pago para salir en 12 meses sin tasa');

  // Con tasa 24 % EA
  await St.save('debts', Object.assign({}, d, { interestRate: 24 }));
  d = St.get('debts', rot.id);
  const r = Math.pow(1.24, 1 / 12) - 1;
  p = L.revolvingPlan(St, d, U.today());
  near(p.interest, 4500000 * r, 'interés del mes sobre el saldo');
  near(p.minimum, 100000 + 1200000 / 36 + 4500000 * r, 'mínimo = capital + intereses');
  ok(p.totalInterest > 0 && p.months === 36, 'con tasa sigue en 36 meses y suma intereses', p);
  near(L.debtMonthlyDue(St, d, U.today()), p.minimum, 'cuota mensual del rotativo = mínimo');

  // Abono extra: los usos se escalan al saldo real
  await St.save('transactions', { date: '2026-10-10', type: 'debt_payment', amount: 2250000, interestAmount: 0, accountId: bank.id, debtId: rot.id });
  p = L.revolvingPlan(St, d, U.today());
  near(p.capital, (100000 + 1200000 / 36) / 2, 'abonar la mitad del saldo reduce el capital mensual a la mitad');

  // Lo que planea pagar el usuario
  await St.save('debts', Object.assign({}, d, { monthlyPayment: 500000 }));
  d = St.get('debts', rot.id);
  sm = L.debtSummary(St, d, U.today());
  ok(sm.revolving.planned && sm.revolving.planned.totalInterest < sm.revolving.minimum.totalInterest, 'pagar más que el mínimo ahorra intereses', sm.revolving);
  near(L.debtMonthlyDue(St, d, U.today()), 500000, 'si planea pagar más, esa es la cuota');
  near(sm.amortization.totalInterest, sm.revolving.planned.totalInterest, 'intereses por pagar según el plan propio');

  // ---------- Modo porcentaje ----------
  const pc = await St.save('debts', Object.assign({}, base, { name: 'Cupo %', creditLimit: 2000000, principal: 2000000, openingBalance: 1000000, startDate: '2026-10-01', revolvingMode: 'percent', minPaymentPct: 10, minPaymentFloor: 50000 }));
  p = L.revolvingPlan(St, St.get('debts', pc.id), U.today());
  near(p.minimum, 100000, 'mínimo = 10 % del saldo');
  ok(p.months === 17 && p.finishes, '10 % con piso de $50.000 termina en 17 meses', p.months);

  const trap = await St.save('debts', Object.assign({}, base, { name: 'Trampa', creditLimit: 1200000, principal: 1200000, openingBalance: 1000000, startDate: '2026-10-01', interestRate: 30, revolvingMode: 'percent', minPaymentPct: 1, minPaymentFloor: 0 }));
  p = L.revolvingPlan(St, St.get('debts', trap.id), U.today());
  ok(!p.finishes && p.months === null, 'con 1 % del saldo no se termina en 50 años', p.months);
  ok(p.totalInterest > 1000000, 'el mínimo cuesta más en intereses que la deuda', p.totalInterest);
  sm = L.debtSummary(St, St.get('debts', trap.id), U.today());
  ok(sm.revolving.utilization > 80, 'uso del cupo alto', sm.revolving.utilization);

  // ---------- Integración: indicadores y consejos ----------
  const h = A.health(St);
  const dti = h.metrics.find(m => m.id === 'dti');
  ok(dti.inputs[0][1] >= 500000, 'las cuotas de deuda incluyen los rotativos', dti.inputs);
  const t = AD.tips(St, '2026-10');
  ok(t.some(x => /Trampa: usas el \d+ ?% del cupo/.test(x.title)), 'avisa del uso alto del cupo', t.map(x => x.title));
  ok(t.some(x => /Pagar solo el mínimo de Trampa/.test(x.title)), 'avisa del costo de pagar el mínimo', t.map(x => x.title));
  const bad = [];
  (function scan(o, path) { if (typeof o === 'number' && !Number.isFinite(o)) bad.push(path); else if (o && typeof o === 'object') for (const k of Object.keys(o)) scan(o[k], path + '.' + k); })(St.all('debts').map(x => L.debtSummary(St, x, U.today())), 'sum');
  ok(!bad.length, 'sin NaN ni infinitos en los resúmenes', bad);

  // Una deuda normal no cambia
  const cons = await St.save('debts', { name: 'Libre inversión', counterparty: 'Banco', direction: 'payable', kind: 'consumer', principal: 5000000, openingBalance: 4000000, interestRate: 24, monthlyPayment: 300000, startDate: '2026-09-01' });
  sm = L.debtSummary(St, St.get('debts', cons.id), U.today());
  ok(sm.revolving === null && sm.progress > 0, 'crédito de consumo normal sigue igual', sm.progress);

  console.log((failed ? '✗' : '✓') + ' Rotativo: ' + passed + ' correctas, ' + failed + ' fallidas');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
