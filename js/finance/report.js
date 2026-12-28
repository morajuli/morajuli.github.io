/* =========================================================================
 * finance/report.js — Cálculos de la página Informes. Funciones puras (sin DOM):
 * conciliación del patrimonio, indicadores, listas completas, evolución mensual,
 * cobertura de datos y recomendaciones por reglas.
 *
 * El informe se corta en hoy: lo que tenga fecha posterior va en "Programados".
 * No modifica los cálculos globales de ledger.js: solo detecta y explica.
 * ========================================================================= */
(function (F) {
  'use strict';
  const U = F.utils, S = F.schema, L = F.ledger, A = F.analytics;

  /** Umbrales de las recomendaciones: cámbialos aquí. Porcentajes en puntos (10 = 10 %). */
  const THRESHOLDS = {
    maxRecommendations: 5,
    othersMaxPct: 5,          // "Otros" como máximo este % del gasto
    savingsMinPct: 10,        // (ahorro + inversión + abonos a capital) mínimo este % del ingreso
    categoryRisePct: 20,      // categoría que sube más de este % frente al período anterior
    categoryMinSharePct: 2,   // …y pesa al menos este % del gasto (evita ruido)
    maxCategoryTips: 2,       // máximo de recomendaciones por categorías que suben
    unexplainedMin: 1,        // diferencia sin explicar desde este valor
    topRows: 5,               // filas visibles antes de "Resto"
    othersTop: 10             // movimientos visibles en el detalle de "Otros"
  };
  const SAVING_CATEGORIES = ['cat_ahorro', 'cat_inversiones']; // categorías de GASTO con nombre de ahorro
  const EPS = 0.005;

  const inside = (d, from, to) => !!d && d >= from && d <= to;
  const total = list => U.round2(U.sum(list, x => x.amount));
  const pctOf = (a, b) => { const x = b > 0 ? U.safeDiv(a, b) : null; return x === null ? null : x * 100; };

  // ---------------- Conciliación del patrimonio ----------------
  /** Efecto de un movimiento sobre el patrimonio según las reglas de saldos de ledger.js (sin topes en 0). */
  function netWorthEffect(tx, db) {
    const base = U.getBaseCurrency();
    let v = 0;
    for (const e of L.accountEffects(tx, db)) {
      const a = db.get('accounts', e.accountId);
      if (a && a.currency === base) v += e.delta;
    }
    if (tx.investmentId && db.get('investments', tx.investmentId)) v += L.investmentEffect(tx);
    const d = tx.debtId && db.get('debts', tx.debtId);
    if (d) v += (d.direction === 'receivable' ? 1 : -1) * L.debtEffect(tx);
    return U.round2(v);
  }
  /** Lo que el movimiento suma al flujo neto del informe. */
  function flowEffect(tx, db) {
    if (!L.inBase(tx, db)) return 0;
    return U.round2(U.sum(L.flowItems(tx, db), i => (i.kind === 'income' ? i.amount : -i.amount)));
  }
  function touchesForeign(tx, db) {
    const base = U.getBaseCurrency();
    return [tx.accountId, tx.toAccountId].some(id => { const a = id && db.get('accounts', id); return a && a.currency !== base; });
  }

  /** Recorre una deuda en orden y mide cuánto quedó por debajo de 0 (lo que debtBalanceAt recorta). */
  function debtWalk(db, debt, from, to) {
    const events = L.sortedTx(db).filter(t => t.debtId === debt.id && t.date <= to).map(tx => ({ date: tx.date, delta: L.debtEffect(tx), tx }));
    if (debt.startDate && debt.startDate <= to) {
      const at = events.findIndex(e => e.date >= debt.startDate);
      events.splice(at < 0 ? events.length : at, 0, { date: debt.startDate, delta: U.num(debt.openingBalance), tx: null });
    }
    let raw = 0, before = 0;
    const movements = [];
    for (const e of events) {
      const prev = Math.max(0, -raw);
      raw = U.round2(raw + e.delta);
      const extra = U.round2(Math.max(0, -raw) - prev);
      if (e.date < from) before = raw;
      else if (e.tx && extra > EPS) movements.push({ tx: e.tx, amount: extra });
    }
    return { excess: U.round2(Math.max(0, -raw) - Math.max(0, -before)), movements };
  }

  /**
   * Recorre aportes, retiros y valoraciones de una inversión en el mismo orden que investmentValueAt:
   * separa el capital inicial guardado, la valorización y los retiros por encima del valor.
   */
  function investmentWalk(db, inv, from, to) {
    const events = L.sortedTx(db).filter(t => t.investmentId === inv.id && t.date <= to && L.investmentEffect(t))
      .map((tx, i) => ({ date: tx.date, at: tx.createdAt || '', rank: 0, i, tx }))
      .concat(L.sortedValuations(inv).filter(v => v.date <= to).map((v, i) => ({ date: v.date, at: v.at || '', rank: 1, i, value: U.num(v.value) })));
    const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    events.sort((a, b) => cmp(a.date, b.date) || cmp(a.at, b.at) || a.rank - b.rank || a.i - b.i);
    const contributed = U.num(inv.openingContributed);
    const firstVal = events.find(e => !e.tx);
    // El capital inicial entra al patrimonio con la primera valoración guardada.
    const openingDate = firstVal ? firstVal.date : inv.startDate;
    let raw = 0, before = 0, gain = 0;
    const movements = [];
    for (const e of events) {
      if (e.tx) {
        const prev = Math.max(0, -raw);
        raw = U.round2(raw + L.investmentEffect(e.tx));
        const extra = U.round2(Math.max(0, -raw) - prev);
        if (e.date >= from && extra > EPS) movements.push({ tx: e.tx, amount: extra });
      } else {
        const step = e.value - raw - (e === firstVal ? contributed : 0);
        if (e.date >= from) gain += step;
        raw = e.value;
      }
      if (e.date < from) before = raw;
    }
    return {
      opening: inside(openingDate, from, to) ? contributed : 0, openingDate, gain: U.round2(gain),
      excess: U.round2(Math.max(0, -raw) - Math.max(0, -before)), movements
    };
  }

  /**
   * Patrimonio inicial + flujo neto + otros cambios identificados = patrimonio final.
   * Cada línea sale de datos guardados; lo que no cuadra queda en `unexplained` (nunca se fuerza a 0).
   */
  function reconcile(db, from, to) {
    const base = U.getBaseCurrency();
    const start = L.netWorthAt(db, U.addDays(from, -1)), end = L.netWorthAt(db, to);
    const flow = A.summarize(db, from, to).net;
    const opening = [], valuation = [], overpaid = [], overdrawn = [], undated = [];
    const push = (list, kind, rec, date, amount) => { amount = U.round2(amount); if (Math.abs(amount) > EPS) list.push({ kind, id: rec.id, name: rec.name, date, amount }); };

    for (const a of db.all('accounts')) {
      if (a.currency !== base) continue;
      if (!U.isValidDate(a.openedAt)) { if (U.num(a.initialBalance)) undated.push(a.name); continue; }
      if (inside(a.openedAt, from, to)) push(opening, 'account', a, a.openedAt, U.num(a.initialBalance));
    }
    for (const d of db.all('debts')) {
      const sign = d.direction === 'receivable' ? 1 : -1;
      if (!U.isValidDate(d.startDate)) { if (U.num(d.openingBalance)) undated.push(d.name); }
      else if (inside(d.startDate, from, to)) push(opening, 'debt', d, d.startDate, sign * U.num(d.openingBalance));
      const w = debtWalk(db, d, from, to);
      // Pagar de más saca el dinero de la cuenta sin bajar la deuda de 0: el patrimonio cae ese exceso.
      if (Math.abs(w.excess) > EPS) overpaid.push({ id: d.id, name: d.name, amount: U.round2(sign * w.excess), movements: w.excess > 0 ? w.movements : [] });
    }
    for (const i of db.all('investments')) {
      const w = investmentWalk(db, i, from, to);
      push(opening, 'investment', i, w.openingDate, w.opening);
      push(valuation, 'investment', i, null, w.gain);
      if (Math.abs(w.excess) > EPS) overdrawn.push({ id: i.id, name: i.name, amount: w.excess, movements: w.excess > 0 ? w.movements : [] });
    }
    for (const as of db.all('assets')) {
      const sign = as.kind === 'other_liability' ? -1 : 1;
      const vals = L.sortedValuations(as);
      const first = vals[0];
      if (!first) continue;
      const opened = inside(first.date, from, to);
      if (opened) push(opening, 'asset', as, first.date, sign * U.num(first.value));
      const ref = opened ? U.num(first.value) : L.assetValueAt(as, U.addDays(from, -1));
      if (first.date <= to) push(valuation, 'asset', as, null, sign * (L.assetValueAt(as, to) - ref));
    }

    const foreign = [], suspects = [];
    for (const tx of L.sortedTx(db)) {
      if (!inside(tx.date, from, to)) continue;
      const diff = U.round2(netWorthEffect(tx, db) - flowEffect(tx, db));
      if (Math.abs(diff) <= EPS) continue;
      (touchesForeign(tx, db) ? foreign : suspects).push({ tx, amount: diff });
    }

    const r = {
      from, to, start, end, startNW: start.netWorth, endNW: end.netWorth, change: U.round2(end.netWorth - start.netWorth), flow,
      opening: { amount: total(opening), items: opening.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)) },
      valuation: { amount: total(valuation), items: valuation },
      overpaid: { amount: total(overpaid), items: overpaid, movements: overpaid.flatMap(x => x.movements) },
      overdrawn: { amount: total(overdrawn), items: overdrawn, movements: overdrawn.flatMap(x => x.movements) },
      foreign: { amount: total(foreign), movements: foreign },
      suspects, undated
    };
    r.explained = U.round2(r.flow + r.opening.amount + r.valuation.amount + r.overpaid.amount + r.overdrawn.amount + r.foreign.amount);
    r.unexplained = U.round2(r.change - r.explained);
    return r;
  }

  // ---------------- Deudas del período ----------------
  /** Recorre una tarjeta registrada como cuenta: su deuda es el saldo negativo. */
  function cardWalk(db, card, from, to) {
    const owed = b => Math.max(0, U.round2(-b));
    const start = L.accountBalance(db, card.id, U.addDays(from, -1));
    const w = { start: owed(start), registered: 0, added: 0, paid: 0, interest: 0 };
    let balance = start, pending = inside(card.openedAt, from, to);
    const register = () => { const before = owed(balance); balance += U.num(card.initialBalance); w.registered = owed(balance) - before; pending = false; };
    for (const tx of A.txInRange(db, from, to)) {
      if (pending && tx.date >= card.openedAt) register();
      const delta = U.sum(L.accountEffects(tx, db).filter(e => e.accountId === card.id), e => e.delta);
      if (!delta) continue;
      const step = owed(balance + delta) - owed(balance);
      balance += delta;
      if (step > 0) w.added += step; else w.paid -= step;
      if (tx.type === 'expense' && tx.categoryId === S.INTEREST_CATEGORY && U.normalizeText(tx.subcategory || '').startsWith('interes')) w.interest += tx.amount;
    }
    if (pending) register();
    return w;
  }

  /**
   * Lo que debes, deuda por deuda: saldo inicial + deuda nueva − abonos = saldo.
   *  · Deudas: deuda nueva = desembolsos (Préstamo recibido); abonos = pagos sin intereses.
   *  · Tarjetas registradas como cuenta: deuda nueva = lo comprado con ella; abonos = lo que entra a ella.
   * El saldo que ya traía una deuda registrada en el período va en `opening`, nunca en deuda nueva.
   */
  function debtTable(db, from, to) {
    const rows = [];
    const add = (rec, kind, w, balance, extra) => {
      const row = Object.assign({ id: rec.id, kind, name: rec.name, opening: U.round2(w.start + w.registered), registered: U.round2(w.registered), added: U.round2(w.added), paid: U.round2(w.paid), interest: U.round2(w.interest), balance, rate: null, payment: null, paymentIsMinimum: false }, extra);
      // Pagos de más (el saldo no baja de 0) o pagos desde otra moneda: se avisa, no se fuerza.
      row.gap = U.round2(row.balance - (row.opening + row.added - row.paid));
      if (row.opening || row.added || row.paid || row.interest || row.balance) rows.push(row);
    };
    if (from <= to) {
      const list = A.txInRange(db, from, to), base = U.getBaseCurrency();
      const flows = txs => ({ added: U.sum(txs, t => (t.type === 'loan_received' ? t.amount : 0)), paid: U.sum(txs, t => (t.type === 'debt_payment' ? t.amount - L.interestOf(t) : 0)), interest: U.sum(txs, L.interestOf) });
      for (const d of db.all('debts')) {
        if (d.direction !== 'payable') continue;
        const w = Object.assign({ start: L.debtBalanceAt(db, d, U.addDays(from, -1)), registered: inside(d.startDate, from, to) ? U.num(d.openingBalance) : 0 }, flows(list.filter(t => t.debtId === d.id)));
        const minimum = d.kind === 'revolving' && !d.archived ? L.revolvingPlan(db, d, to).minimum : 0;
        add(d, 'debt', w, L.debtBalanceAt(db, d, to), { rate: d.interestRate === undefined || d.interestRate === '' ? null : d.interestRate, payment: Math.max(U.num(d.monthlyPayment), minimum) || null, paymentIsMinimum: minimum > U.num(d.monthlyPayment) });
      }
      for (const a of db.all('accounts')) if (a.type === 'credit_card' && a.currency === base) add(a, 'card', cardWalk(db, a, from, to), Math.max(0, U.round2(-L.accountBalance(db, a.id, to))));
      const orphan = flows(list.filter(t => (t.type === 'loan_received' || t.type === 'debt_payment') && !db.get('debts', t.debtId)));
      add({ id: null, name: 'Sin deuda asociada' }, 'orphan', Object.assign({ start: 0, registered: 0 }, orphan), 0);
    }
    rows.sort((a, b) => b.balance - a.balance || b.paid - a.paid);
    const t = k => U.round2(U.sum(rows, r => r[k]));
    return { rows, total: { opening: t('opening'), registered: t('registered'), added: t('added'), paid: t('paid'), interest: t('interest'), balance: t('balance') } };
  }

  // ---------------- Indicadores ----------------
  /**
   * Una compra a crédito ya se restó como gasto; su pago se resta como abono. La deuda nueva
   * compensa uno de los dos, para que la misma compra se reste una sola vez.
   */
  function indicators(db, s) {
    const allocated = U.round2(s.saving + s.investment);
    const unassigned = U.round2(s.net - allocated);
    const debts = debtTable(db, s.from, s.to).total;
    return {
      marginPct: pctOf(s.net, s.income),
      savingsPct: pctOf(allocated, s.income),
      allocated, unassigned, principalPaid: debts.paid, newDebt: debts.added, unassignedAfterDebt: U.round2(unassigned - debts.paid + debts.added),
      debtReduction: Math.max(0, U.round2(debts.paid - debts.added)), // lo que de verdad bajó la deuda
      // Gastos registrados en las categorías "Ahorro" / "Inversiones": cuentan como gasto, no como ahorro.
      savingAsExpense: U.round2(U.sum(SAVING_CATEGORIES, id => s.expenseByCategory.get(id) || 0))
    };
  }

  // ---------------- Categorías y fuentes ----------------
  /** Lista completa; lo que no tiene categoría válida queda en una sola fila. */
  function fullList(db, map, sum, missingLabel) {
    const known = new Map();
    let missing = 0;
    for (const [id, amount] of map) if (db.get('categories', id)) known.set(id, amount); else missing += amount;
    const rows = A.categoryList(db, known, sum);
    if (missing) rows.push({ id: null, name: missingLabel, color: '#8b93a0', amount: U.round2(missing), share: pctOf(missing, sum) || 0 });
    return rows.sort((a, b) => b.amount - a.amount);
  }
  /** Primeras `n` filas + resto agrupado. */
  function topAndRest(rows, n) {
    if (rows.length <= n) return { top: rows, rest: null };
    const items = rows.slice(n);
    return { top: rows.slice(0, n), rest: { count: items.length, items, amount: total(items), share: U.sum(items, x => x.share) } };
  }

  const byAmount = list => list.slice().sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  /** Gastos de una categoría, del más grande al más pequeño. `id` null: los que no tienen categoría válida. */
  function categoryMovements(db, from, to, id) {
    const list = [];
    for (const tx of A.txInRange(db, from, to)) for (const it of L.flowItems(tx, db)) {
      if (it.kind === 'expense' && (id === null ? !db.get('categories', it.categoryId) : it.categoryId === id)) list.push({ tx, amount: it.amount });
    }
    return byAmount(list);
  }
  /** Movimientos de la categoría "Otros", del más grande al más pequeño. */
  function othersDetail(db, from, to, expense) {
    const id = S.FALLBACK_EXPENSE_CATEGORY;
    const list = categoryMovements(db, from, to, id);
    const amount = total(list);
    return { categoryId: id, name: (db.get('categories', id) || {}).name || 'Otros', amount, share: pctOf(amount, expense), count: list.length, list };
  }

  // ---------------- Meses y cobertura ----------------
  function monthly(db, from, to) {
    const rows = from > to ? [] : U.monthRange(U.monthKey(from), U.monthKey(to)).map(key => {
      const a = U.monthStart(key) < from ? from : U.monthStart(key), b = U.monthEnd(key) > to ? to : U.monthEnd(key);
      const s = A.summarize(db, a, b);
      return { key, income: s.income, expense: s.expense, net: s.net, count: s.count, hasData: s.count > 0 };
    });
    const data = rows.filter(r => r.hasData);
    const avg = f => (data.length ? U.round2(U.sum(data, f) / data.length) : null);
    return { rows, withData: data.length, average: { income: avg(r => r.income), expense: avg(r => r.expense), net: avg(r => r.net) } };
  }
  function coverage(db, from, to, months) {
    const list = A.txInRange(db, from, to);
    return {
      first: list.length ? list[0].date : null, last: list.length ? list[list.length - 1].date : null, count: list.length,
      monthsWithData: months.withData, monthsTotal: months.rows.length, missing: months.rows.filter(r => !r.hasData).map(r => r.key)
    };
  }

  /** Movimientos con fecha posterior a hoy dentro del período pedido. */
  function scheduled(db, from, to, today) {
    const a = from > today ? from : U.addDays(today, 1);
    if (a > to) return { count: 0, income: 0, expense: 0, net: 0, list: [] };
    const s = A.summarize(db, a, to);
    return { count: s.count, income: s.income, expense: s.expense, net: s.net, list: A.txInRange(db, a, to) };
  }

  // ---------------- Avisos sobre los datos ----------------
  function dataNotes(db, r) {
    const out = [], c = r.coverage;
    const whole = list => byAmount(list.map(tx => ({ tx, amount: tx.amount })));
    if (c.monthsTotal > 1 && c.monthsWithData < c.monthsTotal) out.push({ id: 'months', text: 'Hay movimientos en ' + c.monthsWithData + ' de ' + c.monthsTotal + ' meses del período. Los totales pueden estar incompletos.' });
    if (!r.hasPrev) out.push({ id: 'noPrev', text: 'Sin datos de ' + r.prevLabel + ' para comparar: no se puede saber qué categorías subieron.' });
    else if (!r.comparable) out.push({ id: 'partialPrev', text: 'El período anterior (' + r.prevLabel + ') tiene datos de ' + r.prevMonths + ' mes(es) y este de ' + c.monthsWithData + ': las variaciones no son comparables y no se usan para recomendar.' });
    const txs = A.txInRange(db, r.from, r.cut);
    const noInterest = txs.filter(t => { if (t.type !== 'debt_payment' || L.interestOf(t) > 0) return false; const d = db.get('debts', t.debtId); return d && d.direction === 'payable' && U.num(d.interestRate) > 0; });
    if (noInterest.length) out.push({ id: 'noInterest', count: noInterest.length, movements: whole(noInterest), text: noInterest.length + ' pago(s) por ' + U.money(U.sum(noInterest, t => t.amount)) + ' a deudas con tasa de interés no tienen intereses registrados: todo cuenta como abono a capital y el gasto queda subestimado.' });
    // Compra "con tarjeta" descontada de una cuenta que no es tarjeta: si además se paga la tarjeta, sale dos veces de la cuenta.
    const cardIds = new Set(db.all('debts').filter(d => d.direction === 'payable' && (d.kind === 'credit_card' || d.kind === 'revolving')).map(d => d.id));
    const isCard = id => (db.get('accounts', id) || {}).type === 'credit_card';
    if (txs.some(t => (t.type === 'debt_payment' && cardIds.has(t.debtId)) || (t.type === 'transfer' && isCard(t.toAccountId)))) {
      const twice = txs.filter(t => t.type === 'expense' && t.paymentMethod === 'Tarjeta de crédito' && !isCard(t.accountId));
      if (twice.length) out.push({ id: 'cardFromBank', count: twice.length, movements: whole(twice), text: twice.length + ' compra(s) con método «Tarjeta de crédito» por ' + U.money(U.sum(twice, t => t.amount)) + ' se descontaron de una cuenta que no es una tarjeta. Si también registraste el pago de la tarjeta, se restan dos veces: cambia la cuenta por la tarjeta o registra el desembolso de la deuda.' });
    }
    const early = txs.filter(t => [t.accountId, t.toAccountId].some(id => { const a = id && db.get('accounts', id); return a && U.num(a.initialBalance) !== 0 && a.openedAt > t.date; }));
    if (early.length) out.push({ id: 'early', count: early.length, movements: whole(early), text: early.length + ' movimiento(s) tienen fecha anterior a la apertura de su cuenta. Si el saldo inicial ya los incluía, se cuentan dos veces.' });
    if (r.reconciliation && r.reconciliation.undated.length) out.push({ id: 'undated', text: 'Saldos iniciales sin fecha válida: ' + r.reconciliation.undated.join(', ') + '. No se pueden ubicar en el período.' });
    return out;
  }

  // ---------------- Qué mejorar ----------------
  /**
   * Cada recomendación lleva `movements` ([{ tx, amount }], el más grande primero) con los movimientos
   * exactos a los que se refiere; `categoryId` si todos son de una categoría; y `route` solo cuando
   * no hay un movimiento concreto que abrir.
   */
  function recommendations(db, r, th) {
    th = Object.assign({}, THRESHOLDS, th || {});
    const out = [], s = r.summary, ind = r.indicators, rec = r.reconciliation, money = v => U.money(v);
    const add = o => out.push(Object.assign({ level: 'tip', movements: [] }, o, { impact: U.round2(Math.abs(o.impact)) }));
    const inCategory = id => ({ categoryId: id, movements: categoryMovements(db, r.from, r.cut, id) });
    if (rec && Math.abs(rec.unexplained) >= th.unexplainedMin) {
      add({ id: 'unexplained', level: 'alert', impact: rec.unexplained, movements: byAmount(rec.suspects), route: rec.suspects.length ? null : 'cuentas', title: 'Aclara la diferencia de patrimonio',
        text: money(Math.abs(rec.unexplained)) + ' del cambio de patrimonio no tienen explicación en los registros.',
        action: rec.suspects.length ? 'Empieza por los ' + rec.suspects.length + ' movimiento(s) de abajo: les falta la cuenta, la deuda o la inversión.' : 'Compara el saldo de cada cuenta y deuda con tu banco.' });
    }
    if (rec) {
      const parts = [rec.overpaid, rec.overdrawn, rec.foreign];
      const n = U.sum(parts, p => p.movements.length), v = U.sum(parts, p => Math.abs(p.amount));
      if (n && v) add({ id: 'anomalies', level: 'warn', impact: v, movements: byAmount(parts.flatMap(p => p.movements)), title: 'Revisa movimientos que descuadran el patrimonio',
        text: n + ' movimiento(s) por ' + money(v) + ' pagan o retiran más que el saldo, o cruzan monedas.', action: 'Abre cada uno y corrige el valor, la deuda o la cuenta.' });
    }
    if (s.net < 0) add({ id: 'deficit', level: 'alert', impact: s.net, ...(r.categories.length ? inCategory(r.categories[0].id) : {}), title: 'Gastaste más de lo que ingresó', text: 'Los gastos superan los ingresos por ' + money(-s.net) + '.',
      action: r.categories.length ? 'Empieza por ' + r.categories[0].name + ', tu mayor gasto: ' + money(r.categories[0].amount) + '.' : 'Revisa tus gastos más grandes.' });
    const othersHigh = r.others.share !== null && r.others.share > th.othersMaxPct;
    if (othersHigh) add({ id: 'others', level: 'warn', impact: r.others.amount, categoryId: r.others.categoryId, movements: r.others.list, title: 'Clasifica lo que está en «' + r.others.name + '»',
      text: money(r.others.amount) + ' (' + U.pct(r.others.share, 1) + ' del gasto) están sin una categoría útil; lo recomendable es máximo ' + U.pct(th.othersMaxPct, 0) + '.', action: 'Abre los movimientos más grandes y cámbiales la categoría.' });
    if (ind.savingAsExpense > 0) add({ id: 'savingAsExpense', level: 'warn', impact: ind.savingAsExpense, movements: byAmount(SAVING_CATEGORIES.flatMap(id => inCategory(id).movements)), title: 'Hay ahorro registrado como gasto',
      text: money(ind.savingAsExpense) + ' están en las categorías de gasto Ahorro o Inversiones: suben tus gastos y no cuentan en tu tasa de ahorro.', action: 'Si ese dinero sigue siendo tuyo, regístralo con el tipo Ahorro o Inversión.' });
    // Bajar deuda también construye patrimonio: cuenta antes de decir que el ahorro es bajo.
    // Solo la reducción neta: pagar compras del mismo período no es ahorro.
    const effort = U.round2(ind.allocated + ind.debtReduction);
    const gap = U.round2(s.income * th.savingsMinPct / 100 - effort);
    if (s.income > 0 && gap > 0) {
      const free = U.round2(ind.unassigned - ind.debtReduction); // sin contar dinero prestado como disponible
      add({ id: 'savings', impact: gap, route: 'metas', title: 'Sube tu ahorro al ' + U.pct(th.savingsMinPct, 0) + ' del ingreso',
        text: 'Ahorro e inversión son el ' + U.pct(ind.savingsPct, 1) + ' del ingreso' + (ind.debtReduction > 0 ? ' (' + U.pct(pctOf(effort, s.income), 1) + ' si sumas ' + money(ind.debtReduction) + ' que bajaste de deudas)' : '') + '. Faltan ' + money(gap) + '.',
        action: free >= gap ? 'Tienes ' + money(free) + ' sin asignar después de deudas: mueve ' + money(gap) + ' a ahorro o inversión.'
          : free > 0 ? 'Mueve los ' + money(free) + ' sin asignar y reduce gastos por ' + money(gap - free) + '.' : 'No queda dinero sin asignar después de deudas: reduce gastos antes de aumentar el ahorro.' });
    }
    if (r.comparable) {
      const up = A.categoryComparison(db, s, r.prev).filter(c => c.prev > 0 && c.pct > th.categoryRisePct && !SAVING_CATEGORIES.includes(c.id) &&
        !(othersHigh && c.id === r.others.categoryId) && c.cur >= s.expense * th.categoryMinSharePct / 100);
      for (const c of up.sort((a, b) => b.diff - a.diff).slice(0, th.maxCategoryTips)) add({ id: 'category:' + c.id, level: 'warn', impact: c.diff, ...inCategory(c.id), title: c.name + ' subió ' + U.pct(c.pct, 0),
        text: 'Pasó de ' + money(c.prev) + ' a ' + money(c.cur) + ': ' + money(c.diff) + ' más que en ' + r.prevLabel + '.', action: 'Revisa sus movimientos y fija un presupuesto cercano a ' + money(c.prev) + '.' });
    }
    return out.sort((a, b) => b.impact - a.impact).slice(0, th.maxRecommendations);
  }

  // ---------------- Informe completo ----------------
  /** p: { from, to, prevFrom, prevTo, prevLabel } */
  function build(db, p, thresholds) {
    const th = Object.assign({}, THRESHOLDS, thresholds || {});
    const today = U.today();
    const cut = p.to > today ? today : p.to;
    const future = p.from > today;
    const r = Object.assign(A.report(db, p.from, cut, p.prevFrom, p.prevTo), {
      to: p.to, cut, future, isCut: cut < p.to, prevLabel: p.prevLabel || U.dateLabel(p.prevFrom) + ' – ' + U.dateLabel(p.prevTo)
    });
    const s = r.summary;
    r.hasPrev = r.prev.count > 0;
    r.indicators = indicators(db, s);
    r.prevIndicators = r.hasPrev ? indicators(db, r.prev) : null;
    r.categories = fullList(db, s.expenseByCategory, s.expense, 'Sin categoría');
    r.incomeCategories = fullList(db, s.incomeByCategory, s.income, 'Sin fuente');
    r.expenseRows = topAndRest(r.categories, th.topRows);
    r.incomeRows = topAndRest(r.incomeCategories, th.topRows);
    r.others = othersDetail(db, p.from, cut, s.expense);
    r.months = monthly(db, p.from, cut);
    // Comparar con un período que tiene menos meses de datos daría subidas falsas.
    r.prevMonths = r.hasPrev ? monthly(db, p.prevFrom, p.prevTo).withData : 0;
    r.comparable = r.hasPrev && r.prevMonths >= r.months.withData;
    r.debts = debtTable(db, p.from, cut);
    r.coverage = coverage(db, p.from, cut, r.months);
    r.scheduled = scheduled(db, p.from, p.to, today);
    r.reconciliation = future ? null : reconcile(db, p.from, cut);
    r.notes = s.count ? dataNotes(db, r) : [];
    r.recommendations = s.count || r.reconciliation ? recommendations(db, r, th) : [];
    return r;
  }

  F.report = { THRESHOLDS, build, reconcile, debtTable, indicators, fullList, topAndRest, categoryMovements, othersDetail, monthly, coverage, scheduled, dataNotes, recommendations, netWorthEffect };
})(typeof window !== 'undefined' ? (window.FIN = window.FIN || {}) : (globalThis.FIN = globalThis.FIN || {}));
