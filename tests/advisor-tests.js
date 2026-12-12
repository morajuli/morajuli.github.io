/* Pruebas del motor de análisis y recomendaciones.  Uso:  node tests/advisor-tests.js */
'use strict';
const F = require('./harness.js');
const U = F.utils, S = F.schema, St = F.Store, AD = F.advisor;

let passed = 0, failed = 0;
function ok(cond, name, extra) { if (cond) passed++; else { failed++; console.log('✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); } }
function near(a, b, name, eps) { ok(Math.abs(a - b) <= (eps || 0.5), name, { got: a, expected: b }); }
function finite(o, path, bad) {
  if (typeof o === 'number' && !Number.isFinite(o)) bad.push(path);
  else if (o && typeof o === 'object' && !(o instanceof Map)) for (const k of Object.keys(o)) finite(o[k], path + '.' + k, bad);
  return bad;
}

(async () => {
  // ---------- Caso controlado ----------
  U.setNow('2026-10-10T12:00:00');
  await St.init(new F.storage.MemoryAdapter(S.STORES));
  const acc = await St.save('accounts', { name: 'Banco', type: 'bank', currency: 'COP', initialBalance: 0, openedAt: '2026-06-01' });
  const tx = (date, type, amount, categoryId) => St.save('transactions', { date, type, amount, accountId: acc.id, categoryId });
  // Tres meses completos idénticos: ingreso 3.000.000, arriendo 1.000.000 (fijo), mercado 600.000 (variable) repartido
  for (const m of ['2026-07', '2026-08', '2026-09']) {
    await tx(m + '-01', 'income', 3000000, 'cat_salario');
    await tx(m + '-02', 'expense', 1000000, 'cat_vivienda');
    for (let d = 5; d <= 25; d += 5) await tx(m + '-' + U.pad(d), 'expense', 120000, 'cat_alimentacion');
  }
  // Mes en curso (día 10): aún no llega el salario ni se paga el arriendo; mercado 240.000
  await tx('2026-10-05', 'expense', 120000, 'cat_alimentacion');
  await tx('2026-10-10', 'expense', 120000, 'cat_alimentacion');

  const mc = AD.monthClose(St, '2026-10');
  ok(mc.incomeEstimated, 'sin salario registrado se estima con el promedio');
  near(mc.projIncome, 3000000, 'ingreso proyectado = promedio');
  near(mc.fixedPending, 1000000, 'arriendo pendiente incluido');
  // variable: w = 10/31; ritmo mes = 24.000/día; histórico = 600.000/30,44
  const w = 10 / 31, rate = w * 24000 + (1 - w) * (600000 / 30.44);
  near(mc.projExpense, 240000 + 1000000 + rate * 21, 'gasto proyectado mezcla ritmo e historial', 5);
  ok(mc.projNet > 0, 'el mes no se proyecta en negativo solo porque el salario no ha llegado', mc.projNet);
  ok(mc.dailyAllowance > 0, 'cupo diario positivo', mc.dailyAllowance);
  ok(mc.series.cur.length === 31 && mc.series.cur[9] === 240000 && mc.series.cur[10] === null, 'curva acumulada hasta hoy');
  ok(mc.series.proj[30] !== null && Math.abs(mc.series.proj[30] - mc.projExpense) < 1, 'línea de proyección termina en el gasto proyectado');

  const r = AD.rule503020(St, '2026-10');
  near(r.needs.pct, 1600000 / 3000000 * 100, 'necesidades = arriendo + alimentación');
  near(r.wants.pct, 0, 'sin gustos');
  near(r.saving.pct, 1400000 / 3000000 * 100, 'ahorro = ingreso − necesidades − gustos');

  const pace = AD.categoryPace(St, '2026-10');
  const viv = pace.find(p => p.id === 'cat_vivienda');
  ok(viv && viv.proj === 1000000 && viv.cur === 0, 'categoría fija proyecta al menos su promedio');

  const sc = AD.score(St, '2026-10');
  ok(sc.total >= 0 && sc.total <= 100, 'puntaje entre 0 y 100', sc.total);
  ok(sc.parts.length >= 3, 'puntaje con componentes');

  const t = AD.tips(St, '2026-10');
  ok(t.some(x => x.title.indexOf('Fondo de emergencia') === 0), 'recomienda fondo de emergencia (no hay ahorros)');
  ok(t.every(x => ['alert', 'warn', 'tip', 'good'].includes(x.level)), 'niveles válidos');

  // Sobregasto en una categoría variable con historial
  for (let d = 1; d <= 10; d++) await tx('2026-10-' + U.pad(d), 'expense', 90000, 'cat_alimentacion');
  const t2 = AD.tips(St, '2026-10');
  ok(t2.some(x => x.title.indexOf('Alimentación') === 0), 'detecta categoría muy por encima del promedio', t2.map(x => x.title));

  // ---------- Datos de ejemplo: todo finito ----------
  U.setNow('2026-12-12T10:00:00');
  await St.init(new F.storage.MemoryAdapter(S.STORES));
  await F.demo.load(St);
  const all = { mc: AD.monthClose(St), r: AD.rule503020(St), p: AD.categoryPace(St), s: AD.score(St), t: AD.tips(St), past: AD.monthClose(St, '2026-08') };
  const bad = finite(all, 'demo', []);
  ok(bad.length === 0, 'resultados finitos con datos de ejemplo', bad.slice(0, 5));
  ok(all.past.projExpense === all.past.expense && all.past.dailyAllowance === null, 'mes cerrado: proyección = real');

  // ---------- Base vacía ----------
  await St.init(new F.storage.MemoryAdapter(S.STORES));
  const e = { mc: AD.monthClose(St), r: AD.rule503020(St), s: AD.score(St), t: AD.tips(St) };
  ok(finite(e, 'vacío', []).length === 0, 'base vacía sin NaN');

  console.log('\n' + passed + ' pruebas correctas, ' + failed + ' fallidas');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
