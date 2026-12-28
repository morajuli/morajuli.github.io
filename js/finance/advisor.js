/* =========================================================================
 * finance/advisor.js — Motor de análisis y recomendaciones.
 *
 *  · monthClose:   cierre proyectado del mes (ingresos esperados, gasto fijo
 *                  pendiente, ritmo variable mezclado con el historial),
 *                  curva acumulada de gasto y cupo diario.
 *  · rule503020:   necesidades / gustos / ahorro sobre el ingreso.
 *  · categoryPace: cada categoría frente a su promedio de 3 meses.
 *  · score:        puntaje de salud financiera 0–100 con sus componentes.
 *  · tips:         recomendaciones concretas, con impacto en dinero.
 *
 * Sin DOM: se prueba en Node. Todo es descriptivo, no asesoría profesional.
 * ========================================================================= */
(function (F) {
  'use strict';
  const U = F.utils, L = F.ledger, A = F.analytics, R = F.recurring;
  const AVG_DAYS = 30.44;
  const NEEDS_IDS = new Set(['cat_deudas', 'cat_impuestos', 'cat_comisiones']);
  const SAVING_IDS = new Set(['cat_ahorro', 'cat_inversiones']);

  /** Gasto por día del mes (índice 0 = día 1). Solo moneda base. */
  function dailyExpense(db, key) {
    const dim = U.daysInMonth(key);
    const out = new Array(dim).fill(0);
    for (const tx of A.txInRange(db, U.monthStart(key), U.monthEnd(key))) {
      if (tx.date > U.today()) continue;
      for (const it of L.flowItems(tx, db)) if (it.kind === 'expense') out[Number(tx.date.slice(8, 10)) - 1] += it.amount;
    }
    return out;
  }
  function cumulative(arr, upto) {
    let run = 0;
    return arr.map((v, i) => { run += v; return upto !== undefined && i >= upto ? null : U.round2(run); });
  }

  /** Movimientos programados (recurrentes no confirmados) del mes, por tipo. */
  function scheduled(db, key) {
    const r = { income: 0, expense: 0, fixedExpense: 0, saving: 0, debt: 0 };
    if (key !== U.currentMonthKey()) return r;
    for (const o of R.scheduledBetween(db, U.monthStart(key), U.monthEnd(key))) {
      const rule = o.rule, amt = U.num(rule.amount);
      if (rule.type === 'income') r.income += amt;
      else if (rule.type === 'expense') {
        r.expense += amt;
        const c = db.get('categories', rule.categoryId);
        if ((rule.nature || (c && c.nature)) === 'fixed') r.fixedExpense += amt;
      } else if (rule.type === 'saving' || rule.type === 'investment') r.saving += amt;
      else if (rule.type === 'debt_payment') { const d = db.get('debts', rule.debtId); if (!d || d.direction === 'payable') r.debt += amt; }
    }
    for (const k of Object.keys(r)) r[k] = U.round2(r[k]);
    return r;
  }

  /**
   * Cierre proyectado de un mes.
   * Ingreso esperado = registrado + programado; si queda por debajo del 90 % del
   *   promedio de 3 meses y no hay programación, se usa el promedio (marcado como estimado).
   * Gasto proyectado = gastado + fijos pendientes + ritmo variable × días restantes, donde
   *   ritmo = w·(ritmo del mes) + (1−w)·(ritmo histórico), w = días transcurridos ÷ días del mes.
   */
  function monthClose(db, key) {
    key = key || U.currentMonthKey();
    const s = A.monthSummary(db, key);
    const isCur = key === U.currentMonthKey();
    const dim = U.daysInMonth(key);
    const d = A.elapsedDays(key);
    const av = A.averages(db, key, 3);
    const sch = scheduled(db, key);
    const w = dim ? d / dim : 1;
    const curVarDaily = d > 0 ? s.variable / d : 0;
    const histVarDaily = av.months ? av.variable / AVG_DAYS : curVarDaily;
    const varDaily = isCur ? (av.months ? w * curVarDaily + (1 - w) * histVarDaily : curVarDaily) : curVarDaily;
    const left = isCur ? dim - d : 0;

    const expectedFixed = isCur ? Math.max(s.fixed + sch.fixedExpense, av.months ? av.fixed : 0) : s.fixed;
    const fixedPending = Math.max(0, expectedFixed - s.fixed);
    const otherScheduled = isCur ? Math.max(0, sch.expense - sch.fixedExpense) : 0;
    const projExpense = U.round2(s.expense + fixedPending + otherScheduled + varDaily * left);

    const incomeConfirmed = U.round2(s.income + sch.income);
    let projIncome = incomeConfirmed, incomeEstimated = false;
    if (isCur && av.months && incomeConfirmed < av.income * 0.9) { projIncome = av.income; incomeEstimated = true; }
    projIncome = U.round2(projIncome);

    // La deuda nueva compensa los abonos (esa compra ya se restó como gasto), pero nunca aumenta el
    // cupo: comprar a crédito o recibir un préstamo no es dinero disponible para gastar.
    const debts = A.debtTable(db, s.from, s.to).total;
    const debtOut = Math.max(0, debts.paid + sch.debt - debts.added);
    const committed = U.round2(s.saving + s.investment + sch.saving + debtOut);
    const projNet = U.round2(projIncome - projExpense);
    const projRate = projIncome > 0 ? projNet / projIncome * 100 : null;

    // Cupo diario: lo que queda para gasto variable sin quedar en negativo tras compromisos
    const goalsPending = isCur ? A.monthMargin(db, key).goalsPending : 0;
    const room = projIncome - s.expense - fixedPending - otherScheduled - committed - goalsPending;
    const daysLeftInclToday = isCur ? Math.max(1, dim - d + 1) : 0;
    const spentToday = isCur ? dailyExpense(db, key)[d - 1] || 0 : 0;
    const dailyAllowance = isCur ? U.round2(Math.max(0, room + spentToday) / daysLeftInclToday) : null;

    // Curvas acumuladas
    const cur = dailyExpense(db, key);
    const curCum = cumulative(cur, isCur ? d : undefined);
    const prevKey = U.addMonthKey(key, -1);
    const prevCum = prevKey >= L.firstDataMonth(db) ? cumulative(dailyExpense(db, prevKey)) : [];
    const avgCum = new Array(dim).fill(0);
    if (av.months) {
      for (const k of av.keys) {
        const c = cumulative(dailyExpense(db, k));
        for (let i = 0; i < dim; i++) avgCum[i] += (c[Math.min(i, c.length - 1)] || 0) / av.months;
      }
    }
    const projLine = new Array(dim).fill(null);
    if (isCur && d > 0) {
      const start = curCum[d - 1] || 0;
      for (let i = d - 1; i < dim; i++) projLine[i] = U.round2(start + (projExpense - start) * (i - (d - 1)) / Math.max(1, dim - d));
    }
    const sameDayPrev = isCur && prevCum.length ? prevCum[Math.min(d, prevCum.length) - 1] : null;
    const sameDayAvg = isCur && av.months ? U.round2(avgCum[d - 1]) : null;

    return {
      key, isCur, days: d, daysInMonth: dim, weight: w, summary: s, avg: av, scheduled: sch,
      income: s.income, incomeConfirmed, projIncome, incomeEstimated, incomeGap: U.round2(Math.max(0, projIncome - incomeConfirmed)),
      expense: s.expense, fixedPending: U.round2(fixedPending), otherScheduled: U.round2(otherScheduled), varDaily: U.round2(varDaily),
      projExpense, projNet, projRate, committed, goalsPending: U.round2(goalsPending), dailyAllowance,
      dailyAvg: d > 0 ? U.round2(s.expense / d) : 0, sameDayPrev, sameDayAvg,
      series: { cur: curCum, prev: prevCum, avg: av.months ? avgCum.map(U.round2) : [], proj: projLine }
    };
  }

  /** Agrupa el gasto de un resumen en necesidades / gustos / ahorro. */
  function bucketize(db, sum) {
    let needs = sum.principalPaid || 0, wants = 0, explicitSaving = (sum.saving || 0) + (sum.investment || 0);
    for (const [id, amt] of sum.expenseByCategory) {
      const c = db.get('categories', id);
      if (SAVING_IDS.has(id)) { explicitSaving += amt; continue; }
      if (NEEDS_IDS.has(id) || (c && c.group === 'Necesidades')) needs += amt;
      else if (c && (c.group === 'Estilo de vida' || c.group === 'Otros')) wants += amt;
      else if (c && c.nature === 'fixed') needs += amt;
      else wants += amt;
    }
    return { needs, wants, explicitSaving };
  }

  /**
   * Regla 50/30/20 sobre el promedio de los últimos 3 meses completos
   * (más estable que un mes en curso). Ahorro = Ingreso − Necesidades − Gustos.
   */
  function rule503020(db, key) {
    key = key || U.currentMonthKey();
    const av = A.averages(db, key, 3);
    let income, b, basis;
    if (av.months) {
      income = av.income;
      const acc = { needs: 0, wants: 0, explicitSaving: 0 };
      for (const r of av.rows) { const x = bucketize(db, r); acc.needs += x.needs; acc.wants += x.wants; acc.explicitSaving += x.explicitSaving; }
      b = { needs: acc.needs / av.months, wants: acc.wants / av.months, explicitSaving: acc.explicitSaving / av.months };
      basis = 'promedio de ' + av.months + (av.months === 1 ? ' mes completo' : ' meses completos');
    } else {
      const s = A.monthSummary(db, key);
      income = s.income; b = bucketize(db, s); basis = 'mes en curso';
    }
    const saving = income - b.needs - b.wants;
    const pct = v => income > 0 ? v / income * 100 : null;
    return {
      basis, income: U.round2(income),
      needs: { amount: U.round2(b.needs), pct: pct(b.needs), target: 50 },
      wants: { amount: U.round2(b.wants), pct: pct(b.wants), target: 30 },
      saving: { amount: U.round2(saving), pct: pct(saving), target: 20, explicit: U.round2(b.explicitSaving) }
    };
  }

  /** Cada categoría de gasto frente a su promedio de 3 meses, con proyección al cierre. */
  function categoryPace(db, key) {
    key = key || U.currentMonthKey();
    const mc = monthClose(db, key);
    const s = mc.summary, av = mc.avg;
    const ids = new Set([...s.expenseByCategory.keys()]);
    for (const r of av.rows) for (const id of r.expenseByCategory.keys()) ids.add(id);
    const left = mc.isCur ? mc.daysInMonth - mc.days : 0, w = mc.weight;
    return [...ids].map(id => {
      const c = db.get('categories', id);
      const cur = U.round2(s.expenseByCategory.get(id) || 0);
      const avg = av.months ? U.round2(U.sum(av.rows, r => r.expenseByCategory.get(id) || 0) / av.months) : 0;
      const fixed = c && c.nature === 'fixed';
      let proj = cur;
      if (mc.isCur) {
        if (fixed) proj = Math.max(cur, avg);
        else { const curRate = mc.days ? cur / mc.days : 0, histRate = avg / AVG_DAYS; proj = cur + (av.months ? w * curRate + (1 - w) * histRate : curRate) * left; }
      }
      proj = U.round2(proj);
      return { id, name: c ? c.name : 'Sin categoría', color: c ? c.color : '#8b93a0', fixed, cur, avg, proj, diff: U.round2(proj - avg), pct: U.pctChange(proj, avg) };
    }).filter(x => x.cur > 0 || x.avg > 0).sort((a, b) => b.proj - a.proj);
  }

  /** Gastos pequeños y frecuentes del mes ("gastos hormiga"). */
  function smallExpenses(db, key) {
    const limit = U.getBaseCurrency() === 'COP' ? 25000 : 10;
    let count = 0, total = 0;
    for (const tx of A.txInRange(db, U.monthStart(key), U.monthEnd(key))) {
      if (tx.type !== 'expense' || tx.date > U.today() || tx.amount > limit) continue;
      const c = db.get('categories', tx.categoryId);
      if ((tx.nature || (c && c.nature)) === 'fixed') continue;
      count++; total += tx.amount;
    }
    return { limit, count, total: U.round2(total) };
  }

  const clamp01 = x => Math.max(0, Math.min(1, x));
  /**
   * Puntaje de salud financiera (0–100), suma de componentes:
   *  ahorro 25 · fondo de emergencia 20 · carga de deudas 20 · control del gasto 15 ·
   *  inversión 10 · crecimiento patrimonial 10.  Un componente sin datos no suma ni resta:
   *  el puntaje se reescala sobre los componentes disponibles.
   */
  function score(db, key) {
    key = key || U.currentMonthKey();
    const h = A.health(db);
    const m = id => (h.metrics.find(x => x.id === id) || {}).value;
    const mc = monthClose(db, key);
    const parts = [];
    const add = (id, label, max, ratio, valueTxt, hint) => { if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return; parts.push({ id, label, max, points: Math.round(max * clamp01(ratio)), value: valueTxt, hint }); };
    const sr = m('savingsRate');
    add('saving', 'Margen disponible', 25, sr === null ? null : sr / 20, sr === null ? '—' : U.pct(sr, 0), 'Meta: 20 % o más del ingreso');
    const em = m('emergency');
    add('emergency', 'Fondo de emergencia', 20, em === null ? null : em / 6, em === null ? '—' : U.plainNumber(em, 1) + ' meses', 'Meta: 3 a 6 meses de gastos');
    const dti = m('dti');
    add('debt', 'Cuotas de deuda / ingreso', 20, dti === null ? null : 1 - (dti - 15) / 25, dti === null ? '—' : U.pct(dti, 0), 'Sano: 15 % o menos; riesgo sobre 40 %');
    if (mc.avg.months && mc.avg.expense > 0) {
      const over = (mc.projExpense - mc.avg.expense) / mc.avg.expense;
      add('control', 'Gasto vs. tu promedio', 15, 1 - over / 0.3, (over >= 0 ? '+' : '−') + U.pct(Math.abs(over) * 100, 0), 'Proyección del mes frente a tu promedio de 3 meses');
    }
    const ir = m('investmentRate');
    add('invest', 'Tasa de inversión', 10, ir === null ? null : ir / 10, ir === null ? '—' : U.pct(ir, 0), 'Meta: 10 % del ingreso');
    const g = m('nwGrowth12');
    add('growth', 'Crecimiento patrimonial 12 meses', 10, g === null ? null : 0.5 + g / 20, g === null ? '—' : U.signedPct(g, 0), 'Positivo y por encima de la inflación');
    const maxSum = U.sum(parts, p => p.max);
    const total = maxSum ? Math.round(U.sum(parts, p => p.points) / maxSum * 100) : null;
    const level = total === null ? null : total >= 80 ? 'Excelente' : total >= 60 ? 'Buena' : total >= 40 ? 'Regular' : 'En riesgo';
    return { total, level, parts, basis: h.basisTxt };
  }

  /** Recomendaciones ordenadas por prioridad. level: alert | warn | tip | good */
  function tips(db, key) {
    key = key || U.currentMonthKey();
    const out = [];
    const mc = monthClose(db, key);
    const r = rule503020(db, key);
    const h = A.health(db);
    const m = id => (h.metrics.find(x => x.id === id) || {}).value;
    const money = v => U.money(v);
    const inc = mc.avg.months ? mc.avg.income : mc.projIncome;

    if (mc.isCur && mc.projNet < 0 && mc.projIncome > 0) {
      const left = Math.max(1, mc.daysInMonth - mc.days);
      out.push({ level: 'alert', icon: 'alert', title: 'Vas camino a cerrar el mes en negativo', text: 'Al ritmo actual terminarías con ' + money(mc.projNet) + '. Para equilibrar, baja el gasto variable a ' + money(Math.max(0, mc.dailyAllowance || 0)) + ' por día durante los ' + left + ' días que quedan.', impact: -mc.projNet, route: 'gastos' });
    }
    const pace = categoryPace(db, key).filter(c => !c.fixed && c.avg > 0 && c.proj > c.avg * 1.2 && c.diff >= Math.max(inc * 0.02, U.getBaseCurrency() === 'COP' ? 30000 : 10)).sort((a, b) => b.diff - a.diff);
    for (const c of pace.slice(0, 2)) {
      out.push({ level: 'warn', icon: 'expense', title: c.name + ' va ' + U.pct(c.pct, 0) + ' sobre tu promedio', text: (mc.isCur ? 'Proyectas ' : 'Gastaste ') + money(c.proj) + ' frente a ' + money(c.avg) + ' habitual. Volver a tu promedio libera ' + money(c.diff) + ' este mes.', impact: c.diff, route: 'gastos' });
    }
    const sr = m('savingsRate');
    if (sr !== null && inc > 0) {
      if (sr < 0) out.push({ level: 'alert', icon: 'alert', title: 'Estás gastando más de lo que ganas', text: 'En los últimos meses tus gastos superan tus ingresos por ' + money(Math.abs(sr) / 100 * inc) + ' al mes. Revisa primero los gustos (' + U.pct(r.wants.pct, 0) + ' de tu ingreso).', impact: Math.abs(sr) / 100 * inc, route: 'ahorro' });
      else if (sr < 20) out.push({ level: 'tip', icon: 'coins', title: 'Lleva tu margen disponible al 20 %', text: 'Hoy tu margen disponible es el ' + U.pct(sr, 0) + ' de tu ingreso. Liberar ' + money((20 - sr) / 100 * inc) + ' más al mes, apenas recibas el pago, te pone en la meta.', impact: (20 - sr) / 100 * inc, route: 'metas' });
      else out.push({ level: 'good', icon: 'check', title: 'Buen margen disponible', text: 'Te queda el ' + U.pct(sr, 0) + ' de tu ingreso después de gastos, por encima del 20 % recomendado.', impact: 0 });
    }
    const em = m('emergency');
    const avgExp = h.avgExpense6;
    if (em !== null && avgExp > 0 && em < 3) {
      const target = avgExp * 3, missing = Math.max(0, target - h.emergency.amount);
      const monthly = Math.max(missing / 12, 0);
      out.push({ level: em < 1 ? 'alert' : 'warn', icon: 'shield', title: 'Fondo de emergencia: ' + U.plainNumber(em, 1) + ' meses', text: 'Lo recomendado son 3 a 6 meses de gastos (' + money(target) + ' para 3 meses). Te faltan ' + money(missing) + ': con ' + money(monthly) + ' al mes lo completas en un año.', impact: monthly, route: 'metas' });
    }
    const dti = m('dti');
    if (dti !== null && dti > 30) out.push({ level: dti > 40 ? 'alert' : 'warn', icon: 'debt', title: 'Las cuotas se llevan el ' + U.pct(dti, 0) + ' de tu ingreso', text: 'Lo sano es menos del 30 %. Prioriza abonar a la deuda con mayor tasa de interés y evita nuevos créditos de consumo hasta bajar de ese nivel.', impact: 0, route: 'deudas' });
    for (const d of db.all('debts')) {
      if (d.kind !== 'revolving' || d.direction !== 'payable' || d.archived) continue;
      const sm = L.debtSummary(db, d, U.today()), rv = sm.revolving;
      if (!rv || sm.balance <= 0) continue;
      if (rv.utilization !== null && rv.utilization >= 70) out.push({ level: rv.utilization >= 90 ? 'alert' : 'warn', icon: 'debt', title: d.name + ': usas el ' + U.pct(rv.utilization, 0) + ' del cupo', text: 'Te quedan ' + money(rv.available) + ' disponibles. Usar más del 30% del cupo afecta tu puntaje en centrales de riesgo; evita nuevos usos hasta bajarlo.', impact: 0, route: 'deudas' });
      const mn = rv.minimum, best = rv.planned || (rv.in12 && { totalInterest: rv.in12.totalInterest, months: 12 });
      if (!rv.planned && rv.in12 && (mn.months === null || mn.months > 18) && mn.totalInterest - rv.in12.totalInterest >= Math.max(sm.balance * 0.1, 1)) {
        out.push({ level: 'tip', icon: 'debt', title: 'Pagar solo el mínimo de ' + d.name + ' te cuesta ' + money(mn.totalInterest) + ' en intereses', text: (mn.months === null ? 'Con el mínimo no terminas de pagarlo nunca. ' : 'Con el mínimo tardas ' + mn.months + ' meses. ') + 'Pagando ' + money(rv.in12.payment) + ' al mes sales en 12 meses y ahorras ' + money(mn.totalInterest - best.totalInterest) + '.', impact: (mn.totalInterest - best.totalInterest) / 12, route: 'deudas' });
      }
    }
    if (r.wants.pct !== null && r.wants.pct > 35) out.push({ level: 'tip', icon: 'pie', title: 'Gustos en ' + U.pct(r.wants.pct, 0) + ' del ingreso', text: 'La regla 50/30/20 sugiere 30 %. Bajar a ese nivel libera ' + money((r.wants.pct - 30) / 100 * r.income) + ' al mes para ahorro o deudas.', impact: (r.wants.pct - 30) / 100 * r.income, route: 'gastos' });
    const se = smallExpenses(db, key);
    if (se.count >= 8) out.push({ level: 'tip', icon: 'coins', title: 'Gastos hormiga: ' + se.count + ' compras pequeñas', text: 'Compras de hasta ' + money(se.limit) + ' suman ' + money(se.total) + ' este mes. Recortar la mitad equivale a ' + money(se.total / 2 * 12) + ' al año.', impact: se.total / 2, route: 'movimientos' });
    const subs = R.subscriptionsSummary(db);
    if (subs.count && inc > 0 && subs.monthly > inc * 0.04) out.push({ level: 'tip', icon: 'repeat', title: 'Suscripciones: ' + money(subs.monthly) + ' al mes', text: 'Son ' + money(subs.annual) + ' al año en ' + subs.count + ' servicio(s). Cancela las que no usaste en el último mes.', impact: 0, route: 'recurrentes' });
    const ir = m('investmentRate');
    if (em !== null && em >= 3 && (dti === null || dti <= 30) && (ir === null || ir < 5) && sr !== null && sr >= 10) out.push({ level: 'tip', icon: 'trending', title: 'Ya puedes invertir', text: 'Tu fondo de emergencia está completo y tus deudas bajo control. Destinar el 10 % del ingreso (' + money(inc * 0.1) + ' al mes) a inversión hace crecer tu patrimonio.', impact: 0, route: 'inversiones' });
    if (mc.isCur && mc.projNet >= 0 && mc.avg.months && mc.projExpense < mc.avg.expense * 0.95) out.push({ level: 'good', icon: 'check', title: 'Gastas menos que de costumbre', text: 'Proyectas ' + money(mc.projExpense) + ', ' + money(mc.avg.expense - mc.projExpense) + ' por debajo de tu promedio. Aparta esa diferencia antes de que se vaya en otra cosa.', impact: 0, route: 'metas' });
    const order = { alert: 0, warn: 1, tip: 2, good: 3 };
    return out.sort((a, b) => order[a.level] - order[b.level] || b.impact - a.impact);
  }

  F.advisor = { monthClose, rule503020, categoryPace, smallExpenses, score, tips, dailyExpense };
})(typeof window !== 'undefined' ? (window.FIN = window.FIN || {}) : (globalThis.FIN = globalThis.FIN || {}));
