/* =========================================================================
 * ui/views/report.js — Página Informes. Solo pinta: los cálculos están en
 * finance/report.js.
 * ========================================================================= */
(function (F) {
  'use strict';
  const U = F.utils, L = F.ledger, A = F.analytics, St = F.Store, ui = F.ui, vh = F.vh, C = F.charts;
  const esc = U.escapeHTML;
  const KIND = { account: 'Cuenta', debt: 'Deuda', investment: 'Inversión', asset: 'Otro activo o pasivo' };

  // Se conserva entre repintados (p. ej. al editar un movimiento desde el informe).
  const state = { mode: 'month', ref: null, from: '', to: '' };
  const opened = new Set();

  const isMonth = r => /^\d{4}-\d{2}$/.test(r || ''), isQuarter = r => /^\d{4}-Q[1-4]$/.test(r || ''), isYear = r => /^\d{4}$/.test(r || '');
  const thisYear = () => U.today().slice(0, 4);
  function defaultRef(mode) { return mode === 'month' ? U.currentMonthKey() : mode === 'quarter' ? thisYear() + '-Q' + U.quarterOf(U.today()) : thisYear(); }
  function currentRef() {
    const valid = { month: isMonth, quarter: isQuarter, year: isYear }[state.mode];
    return valid && valid(state.ref) ? state.ref : defaultRef(state.mode);
  }

  /** Período elegido → { from, to, label, prevFrom, prevTo, prevLabel } o null si el rango no es válido. */
  function period() {
    let from, to, label;
    if (state.mode === 'custom') {
      from = state.from || U.monthStart(U.currentMonthKey()); to = state.to || U.today();
      if (!U.isValidDate(from) || !U.isValidDate(to) || from > to) return null;
      label = U.dateLabel(from) + ' – ' + U.dateLabel(to);
    } else ({ from, to, label } = A.periodRange(state.mode, currentRef()));
    const prev = A.previousRange(state.mode, from, to), pk = U.monthKey(prev.from);
    const prevLabel = state.mode === 'year' ? prev.from.slice(0, 4) : state.mode === 'month' ? U.monthLabel(pk).toLowerCase()
      : state.mode === 'quarter' ? 'trimestre ' + U.quarterOf(prev.from) + ' de ' + prev.from.slice(0, 4) : U.dateLabel(prev.from) + ' – ' + U.dateLabel(prev.to);
    return { from, to, label, prevFrom: prev.from, prevTo: prev.to, prevLabel };
  }

  function refInput() {
    const years = [];
    for (let y = Number(thisYear()); y >= Number(L.firstDataMonth(St).slice(0, 4)); y--) years.push(String(y));
    if (state.mode === 'month') return '<input type="month" data-r="ref" aria-label="Mes" value="' + esc(currentRef()) + '">';
    if (state.mode === 'quarter') return '<select data-r="ref" aria-label="Trimestre">' + ui.options(years.flatMap(y => [4, 3, 2, 1].map(q => ({ value: y + '-Q' + q, label: 'T' + q + ' ' + y }))), currentRef()) + '</select>';
    if (state.mode === 'year') return '<select data-r="ref" aria-label="Año">' + ui.options(years, currentRef()) + '</select>';
    return '<input type="date" data-r="from" aria-label="Desde" value="' + esc(state.from || U.monthStart(U.currentMonthKey())) + '"><input type="date" data-r="to" aria-label="Hasta" value="' + esc(state.to || U.today()) + '">';
  }

  // ---------------- Piezas ----------------
  const signed = v => ui.amt(v, { sign: true, colored: true });
  /** Fila etiqueta + valor; la nota va debajo para que nada se corte al imprimir. */
  function line(label, valueHTML, note, cls) {
    return '<div class="rep-line ' + (cls || '') + '"><span>' + esc(label) + (note ? '<small>' + note + '</small>' : '') + '</span><b>' + valueHTML + '</b></div>';
  }
  function fold(id, summaryHTML, body) {
    return '<details class="rep-fold" data-fold="' + id + '"' + (opened.has(id) ? ' open' : '') + '><summary>' + summaryHTML + '</summary>' + body + '</details>';
  }
  /** `note`: texto antes del monto que importa cuando no es el valor total del movimiento. */
  function txRows(list, note) { return '<div class="tx-list">' + list.map(x => vh.txRow(x.tx || x, { date: true }) + (note ? '<p class="rep-extra">' + note + ': <b>' + ui.amt(x.amount) + '</b></p>' : '')).join('') + '</div>'; }
  const nMov = n => n + ' movimiento' + (n === 1 ? '' : 's');

  function headline(r) {
    const s = r.summary;
    const vs = (k, invert) => (!r.hasPrev ? '' : !r.comparable ? esc(r.prevLabel) + ': ' + esc(U.money(r.vs[k].prev)) : r.vs[k].pct === null ? 'antes ' + esc(U.money(r.vs[k].prev)) : ui.delta(r.vs[k].pct, { invert }) + ' vs ' + esc(r.prevLabel));
    return vh.statPanel([
      ['Ingresos', ui.amt(s.income), vs('income')], ['Gastos', ui.amt(s.expense), vs('expense', true)],
      ['Flujo neto', ui.amt(s.net, { colored: true }), 'ingresos − gastos'],
      ['Patrimonio al cierre', r.netWorthEnd ? ui.amt(r.netWorthEnd.netWorth, { colored: true }) : '—', r.netWorthEnd ? 'al ' + esc(U.dateLabel(r.cut)) : '']
    ], 'rep-stats');
  }

  function coverageText(r) {
    const c = r.coverage;
    if (!c.count) return 'Sin movimientos en el período.';
    return nMov(c.count) + ' · ' + c.monthsWithData + ' de ' + c.monthsTotal + (c.monthsTotal === 1 ? ' mes' : ' meses') + ' con datos.';
  }

  const TIP_ROWS = 3, TIP_MAX = 10;
  const ROUTE_LABEL = { cuentas: 'Ver mis cuentas', metas: 'Ir a metas' };
  const categoryHref = (r, id) => '#/movimientos?period=custom&from=' + r.from + '&to=' + r.cut + '&categoryId=' + encodeURIComponent(id);
  /** Movimientos exactos de una recomendación o aviso: al tocar uno se abre ese movimiento. */
  function tipMovements(r, t) {
    const list = t.movements || [];
    if (!list.length) return '';
    // Sin categoría no hay filtro equivalente en Movimientos: se muestran todos aquí.
    const shown = t.categoryId ? list.slice(0, TIP_MAX) : list;
    const rows = l => l.map(x => vh.txRow(x.tx, { date: true }) + (Math.abs(x.amount) !== x.tx.amount ? '<p class="rep-extra">Por revisar: <b>' + ui.amt(Math.abs(x.amount)) + '</b></p>' : '')).join('');
    const more = shown.slice(TIP_ROWS);
    return '<div class="rep-tip-tx no-print"><p class="muted small">Toca un movimiento para abrirlo:</p><div class="tx-list">' + rows(shown.slice(0, TIP_ROWS)) + '</div>' +
      (more.length ? fold('tip-' + t.id, 'Ver ' + more.length + ' más', '<div class="tx-list">' + rows(more) + '</div>') : '') +
      (list.length > shown.length ? '<a class="link" href="' + esc(categoryHref(r, t.categoryId)) + '">Ver todos los de esta categoría</a>' : '') + '</div>';
  }

  function improve(r) {
    const notes = r.notes.length ? '<div class="rep-notes">' + ui.icon('info') + '<div><strong>Antes de decidir: datos por completar</strong><ul>' + r.notes.map(n => '<li>' + esc(n.text) + tipMovements(r, n) + '</li>').join('') + '</ul></div></div>' : '';
    const list = r.recommendations.length ? '<ol class="tips">' + r.recommendations.map(t => '<li class="tip ' + t.level + '"><span class="tip-ico">' + ui.icon(t.level === 'tip' ? 'bolt' : 'alert') + '</span><div class="tip-body"><strong>' + esc(t.title) + '</strong><p>' + esc(t.text) + '</p><p><b>Qué hacer:</b> ' + esc(t.action) + '</p>' + tipMovements(r, t) +
      (t.route ? '<a class="link no-print" href="#/' + t.route + '">' + (ROUTE_LABEL[t.route] || 'Abrir') + '</a>' : '') + '</div></li>').join('') + '</ol>'
      : '<p class="muted">' + (r.summary.count ? 'Ninguna regla encontró algo por corregir en este período.' : 'Registra movimientos para recibir recomendaciones.') + '</p>';
    return vh.section('Qué mejorar', notes + list, { sub: 'Ordenado por impacto en pesos.' });
  }

  function indicators(r) {
    const i = r.indicators, s = r.summary, p = r.prevIndicators;
    const card = (label, v, prev, formula) => '<div class="rep-ind"><span class="metric-label">' + label + '</span><strong>' + U.pct(v, 1) + '</strong><small>' + formula + '</small>' + (p && prev !== null ? '<small>' + esc(r.prevLabel) + ': ' + U.pct(prev, 1) + '</small>' : '') + '</div>';
    return vh.section('Indicadores', '<div class="rep-inds">' +
      card('Margen disponible', i.marginPct, p && p.marginPct, 'Flujo neto ÷ ingresos') + card('Tasa de ahorro', i.savingsPct, p && p.savingsPct, '(Ahorro + inversión) ÷ ingresos') + '</div>' +
      (s.income ? '' : '<p class="muted small">Sin ingresos en el período no se pueden calcular porcentajes.</p>') +
      '<div class="rep-box">' + line('Flujo neto', ui.amt(s.net)) + line('Ahorro', ui.amt(-s.saving)) + line('Inversión', ui.amt(-s.investment)) +
      line('Dinero sin asignar', ui.amt(i.unassigned), 'Flujo neto − ahorro − inversión', 'total') +
      line('Abonos a capital de deudas', ui.amt(-i.principalPaid), 'No son gasto: bajan lo que debes. Incluyen los pagos a tarjetas.') +
      line('Deuda nueva del período', ui.amt(i.newDebt), 'Compras a crédito, avances y desembolsos, menos devoluciones. Se suma porque esas compras ya se restaron como gasto.') +
      line('Sin asignar después de deudas', ui.amt(i.unassignedAfterDebt, { colored: true }), '', 'total') + '</div>');
  }

  function reconciliation(r) {
    const c = r.reconciliation;
    if (!c) return vh.section('Conciliación del patrimonio', '<p class="muted">El período aún no empieza.</p>');
    const items = (id, x) => (x.items.length ? fold(id, 'Ver detalle (' + x.items.length + ')', x.items.map(i => line(i.name, signed(i.amount), KIND[i.kind] + (i.date ? ' · ' + esc(U.dateLabel(i.date)) : ''))).join('')) : '');
    const affected = (id, label, x, note, extra) => (x.amount || x.movements.length ? line(label, signed(x.amount), note) + (x.movements.length ? fold(id, 'Ver ' + nMov(x.movements.length) + ' por revisar', txRows(x.movements, extra)) : '') : '');
    const cols = [['Activos', [['Cuentas', 'spending'], ['Efectivo', 'cash'], ['Ahorros', 'savings'], ['Inversiones', 'invested'], ['Por cobrar', 'receivables'], ['Otros activos', 'otherAssets']], 'assets'],
      ['Deudas', [['Tarjetas y sobregiros', 'cardDebt'], ['Créditos', 'debts'], ['Otros pasivos', 'otherLiabilities']], 'liabilities']];
    const balance = '<div class="rep-cols">' + cols.map(([title, rows, k]) => '<div class="rep-box"><h3>' + title + '</h3>' +
      rows.filter(([, f]) => c.start[f] || c.end[f]).map(([l, f]) => line(l, ui.amt(c.end[f]), 'al inicio ' + esc(U.money(c.start[f])))).join('') +
      line('Total ' + title.toLowerCase(), ui.amt(c.end[k]), 'al inicio ' + esc(U.money(c.start[k])), 'total') + '</div>').join('') + '</div>';
    return vh.section('Conciliación del patrimonio', '<div class="rep-box">' +
      line('Patrimonio inicial', ui.amt(c.startNW), 'al ' + esc(U.dateLabel(U.addDays(c.from, -1)))) +
      line('Flujo neto', signed(c.flow), 'Ingresos − gastos del período') +
      line('Saldos iniciales y ajustes', signed(c.opening.amount), 'Lo que ya tenías o debías al registrar cada cuenta, deuda o inversión en el período. Los ajustes de saldo se guardan aquí.') + items('opening', c.opening) +
      line('Valorización', signed(c.valuation.amount), 'Cambio de valor de inversiones y otros activos') + items('valuation', c.valuation) +
      affected('overpaid', 'Pagos mayores que el saldo de una deuda', c.overpaid, 'Salieron de tu cuenta, pero la deuda no baja de 0', 'Exceso sobre el saldo') +
      affected('overdrawn', 'Retiros mayores que el valor de una inversión', c.overdrawn, 'Entraron a tu cuenta, pero la inversión no baja de 0', 'Exceso sobre el valor') +
      affected('foreign', 'Operaciones entre monedas', c.foreign, 'Cambian el patrimonio sin pasar por el flujo. No hay conversión de moneda.', 'Efecto en el patrimonio') +
      line('Diferencia sin explicar', ui.amt(c.unexplained, { sign: true }), Math.abs(c.unexplained) < 0.01 ? 'Todo el cambio está explicado' : 'Falta un registro o hay un dato por corregir', c.unexplained ? 'alert' : '') +
      (c.unexplained && c.suspects.length ? fold('suspects', 'Ver ' + nMov(c.suspects.length) + ' con cuenta, deuda o inversión faltante', txRows(c.suspects, 'Efecto sin explicar')) : '') +
      line('Patrimonio final', ui.amt(c.endNW, { colored: true }), 'al ' + esc(U.dateLabel(c.to)), 'total') + '</div>' + balance);
  }

  function debts(r) {
    const d = r.debts, t = d.total;
    if (r.future) return '';
    if (!d.rows.length) return vh.section('Deudas', '<p class="muted">Sin deudas en el período.</p>');
    const cell = v => '<td>' + ui.amt(v) + '</td>', text = v => '<td>' + (v === null ? '<span class="muted">—</span>' : v) + '</td>';
    const gaps = d.rows.filter(x => Math.abs(x.gap) > 0.01), overdraft = U.round2(r.reconciliation.end.cardDebt - U.sum(d.rows.filter(x => x.kind === 'card'), x => x.balance));
    const notes = ['Saldo inicial + deuda nueva − abonos = saldo. Los saldos que ya traías al registrar una deuda están en el saldo inicial, no en deuda nueva.']
      .concat(d.rows.some(x => x.kind === 'card') ? ['Las tarjetas registradas como cuenta no guardan tasa ni cuota. Sus intereses cargados ya están dentro de deuda nueva.'] : [],
        t.refunded ? ['La deuda nueva ya descuenta ' + U.money(t.refunded) + ' de devoluciones en tarjetas.'] : [],
        gaps.map(x => x.name + ' no cuadra por ' + U.money(Math.abs(x.gap)) + ': hay pagos mayores que el saldo, pagos desde otra moneda o movimientos sin deuda. Revisa la conciliación.'),
        overdraft > 0.01 ? ['No incluye ' + U.money(overdraft) + ' de sobregiros en otras cuentas.'] : []);
    return vh.section('Deudas', '<div class="rep-box table-wrap" tabindex="0" role="region" aria-label="Tabla de deudas"><table class="tbl rep-debts"><thead><tr><th>Deuda</th><th>Saldo inicial</th><th>Deuda nueva</th><th>Abonos</th><th>Intereses</th><th>' + (r.isCut ? 'Saldo actual' : 'Saldo al cierre') + '</th><th>Tasa EA</th><th>Cuota</th></tr></thead><tbody>' +
      d.rows.map(x => '<tr><th>' + esc(x.name) + '</th>' + cell(x.opening) + cell(x.added) + cell(x.paid) + cell(x.interest) + cell(x.balance) + text(x.rate === null ? null : U.pct(x.rate, 1)) + text(x.payment === null ? null : ui.amt(x.payment) + (x.paymentIsMinimum ? ' <small class="muted">mín.</small>' : '')) + '</tr>').join('') +
      '</tbody><tfoot><tr><th>Total</th>' + cell(t.opening) + cell(t.added) + cell(t.paid) + cell(t.interest) + cell(t.balance) + '<td></td><td></td></tr></tfoot></table></div>' +
      notes.map(n => '<p class="muted small">' + esc(n) + '</p>').join(''));
  }

  function coverage(r) {
    const c = r.coverage;
    if (!c.count) return '';
    return vh.section('Cobertura de los datos', '<div class="rep-box">' + line('Primera fecha con movimientos', esc(U.dateLabel(c.first))) + line('Última fecha con movimientos', esc(U.dateLabel(c.last))) +
      line('Meses con datos', c.monthsWithData + ' de ' + c.monthsTotal, c.missing.length ? 'Sin datos: ' + esc(c.missing.map(k => U.monthLabel(k, true)).join(', ')) : '') + '</div>');
  }

  function evolution(r) {
    const m = r.months, a = m.average;
    if (!m.withData) return '';
    const cell = v => '<td>' + ui.amt(v) + '</td>', net = v => '<td>' + ui.amt(v, { colored: true }) + '</td>';
    return vh.section('Evolución mensual', (m.rows.length > 1 ? '<div class="chart-box"><div data-rep-chart></div></div>' : '') +
      '<div class="rep-box table-wrap"><table class="tbl"><thead><tr><th>Mes</th><th>Ingresos</th><th>Gastos</th><th>Flujo neto</th></tr></thead><tbody>' +
      m.rows.map(x => '<tr><th>' + esc(U.monthLabel(x.key, true)) + '</th>' + (x.hasData ? cell(x.income) + cell(x.expense) + net(x.net) : '<td colspan="3" class="muted">Sin datos</td>') + '</tr>').join('') +
      '</tbody><tfoot><tr><th>Promedio</th>' + cell(a.income) + cell(a.expense) + net(a.net) + '</tr></tfoot></table></div>',
      { sub: 'Promedio calculado sobre ' + m.withData + (m.withData === 1 ? ' mes' : ' meses') + ' con datos.' });
  }

  function breakdown(id, title, data, sum, unit, empty) {
    const row = c => vh.barRow(c.name, c.amount, c.share, c.color, ' <small class="muted">' + U.pct(c.share, 1) + '</small>');
    const rest = data.rest;
    return vh.section(title, '<div class="rep-box">' + (data.top.length ? '<div class="bars">' + data.top.map(row).join('') + '</div>' +
      (rest ? fold(id, '<span>Resto (' + rest.count + ' ' + (rest.count === 1 ? unit[0] : unit[1]) + ')</span><span>' + ui.amt(rest.amount) + ' <small class="muted">' + U.pct(rest.share, 1) + '</small></span>', '<div class="bars">' + rest.items.map(row).join('') + '</div>') : '') +
      line('Total', ui.amt(sum), '', 'total') : '<p class="muted">' + empty + '</p>') + '</div>');
  }

  function others(r) {
    const o = r.others;
    if (!o.count) return '';
    const n = F.report.THRESHOLDS.othersTop;
    const href = categoryHref(r, o.categoryId);
    return vh.section('Qué hay en «' + o.name + '»', '<div class="rep-box">' + txRows(o.list.slice(0, n)) + '</div>' + (o.count > n ? '<p class="no-print"><a class="link" href="' + esc(href) + '">Ver los ' + o.count + '</a></p>' : ''),
      { sub: ui.amt(o.amount) + ' en ' + nMov(o.count) + ' (' + U.pct(o.share, 1) + ' del gasto)' + (o.count > n ? '; se muestran los ' + n + ' más grandes' : '') + '. <span class="no-print">Toca uno para cambiarle la categoría.</span>' });
  }

  function scheduledBlock(r) {
    const p = r.scheduled;
    if (!p.count) return '';
    return vh.section('Programados', '<div class="rep-box">' + line('Ingresos programados', ui.amt(p.income)) + line('Gastos programados', ui.amt(p.expense)) + line('Efecto neto', signed(p.net), '', 'total') +
      fold('scheduled', 'Ver ' + nMov(p.count), txRows(p.list)) + '</div>', { sub: 'Tienen fecha posterior a hoy y no están incluidos en ninguna cifra del informe.' });
  }

  function tags(r) {
    if (!r.byTag.length) return '';
    return vh.section('Gasto por etiqueta', '<div class="rep-box">' + r.byTag.slice(0, 5).map(t => line('#' + t.id, ui.amt(t.amount))).join('') + '</div>', { sub: 'Un gasto con varias etiquetas aparece en cada una.' });
  }

  function reportHTML(r, label) {
    const partial = r.isCut && !r.future ? ' El período no ha terminado: las cifras van hasta hoy' + (r.comparable ? ' y se comparan con el período anterior completo.' : '.') : '';
    return '<article class="report"><header class="rep-head"><h2>Informe · ' + esc(label) + '</h2><p>' + esc(U.dateLabel(r.from)) + ' al ' + esc(U.dateLabel(r.future ? r.to : r.cut)) + ' · Generado el ' + esc(U.dateLabel(U.today())) + '</p>' +
      '<p>' + esc(coverageText(r)) + esc(partial) + '</p>' + (r.hasPrev ? '' : '<p><b>Sin datos de ' + esc(r.prevLabel) + ' para comparar.</b></p>') + '</header>' +
      headline(r) + improve(r) + indicators(r) + reconciliation(r) + debts(r) + evolution(r) +
      '<div class="rep-cols">' + breakdown('restExpense', 'Gastos por categoría', r.expenseRows, r.summary.expense, ['categoría', 'categorías'], 'Sin gastos en el período.') +
      breakdown('restIncome', 'Fuentes de ingreso', r.incomeRows, r.summary.income, ['fuente', 'fuentes'], 'Sin ingresos en el período.') + '</div>' +
      others(r) + tags(r) + scheduledBlock(r) + coverage(r) + '</article>';
  }

  function summaryCSV(r, label) {
    const s = r.summary, i = r.indicators, c = r.reconciliation;
    const n = v => (typeof v === 'number' ? String(U.round2(v)).replace('.', ',') : v === null || v === undefined ? '' : v);
    const v = r.coverage, d = r.debts, t = d.total;
    const rows = [['Desde', r.from], ['Hasta', r.cut], ['Primera fecha con movimientos', v.first], ['Última fecha con movimientos', v.last], ['Meses con datos', v.monthsWithData], ['Meses del período', v.monthsTotal], ['Ingresos', s.income], ['Gastos', s.expense], ['Flujo neto', s.net], ['Ahorro', s.saving], ['Inversión', s.investment],
      ['Margen disponible %', i.marginPct], ['Tasa de ahorro %', i.savingsPct], ['Dinero sin asignar', i.unassigned], ['Abonos a capital', i.principalPaid], ['Deuda nueva del período', i.newDebt], ['Sin asignar después de deudas', i.unassignedAfterDebt]]
      .concat(c ? [['Patrimonio inicial', c.startNW], ['Saldos iniciales y ajustes', c.opening.amount], ['Valorización', c.valuation.amount], ['Pagos mayores que la deuda', c.overpaid.amount], ['Retiros mayores que la inversión', c.overdrawn.amount],
        ['Operaciones entre monedas', c.foreign.amount], ['Diferencia sin explicar', c.unexplained], ['Patrimonio final', c.endNW]] : [])
      .concat(d.rows.length ? [[], ['Deuda', 'Saldo inicial', 'Deuda nueva', 'Abonos', 'Intereses', r.isCut ? 'Saldo actual' : 'Saldo al cierre', 'Tasa EA %', 'Cuota']] : [],
        d.rows.map(x => [x.name, x.opening, x.added, x.paid, x.interest, x.balance, x.rate, x.payment]), d.rows.length ? [['Total deudas', t.opening, t.added, t.paid, t.interest, t.balance]] : [])
      .concat([[], ['Categoría de gasto', 'Valor', '% del total']], r.categories.map(x => [x.name, x.amount, x.share]), [[], ['Fuente de ingreso', 'Valor', '% del total']], r.incomeCategories.map(x => [x.name, x.amount, x.share]));
    return F.io.toCSV(['Período', label], rows.map(x => x.map(n)));
  }

  // ---------------- Página ----------------
  function render(el) {
    el.innerHTML = '<div class="page">' + F.views._analysisTabs('informes') + vh.pageHead('Informes', 'Qué pasó con tu dinero y qué puedes mejorar.') +
      '<div class="report-controls no-print"><select data-r="mode" aria-label="Tipo de período">' + ui.options({ month: 'Mes', quarter: 'Trimestre', year: 'Año', custom: 'Rango personalizado' }, state.mode) + '</select><span data-ref>' + refInput() + '</span>' +
      '<button class="btn ghost" data-print>' + ui.icon('file') + 'Imprimir / PDF</button><button class="btn ghost" data-csv="tx">' + ui.icon('download') + 'Movimientos CSV</button><button class="btn ghost" data-csv="summary">' + ui.icon('download') + 'Resumen CSV</button></div><div data-report></div></div>';
    const host = el.querySelector('[data-report]');
    let last = null;
    const draw = () => {
      const p = period();
      last = null;
      if (!p) { host.innerHTML = '<p class="field-error">Rango inválido: la fecha inicial debe ser anterior a la final.</p>'; return; }
      const r = F.report.build(St, p);
      last = { r, label: p.label };
      host.innerHTML = reportHTML(r, p.label);
      const chart = host.querySelector('[data-rep-chart]'), rows = r.months.rows, v = f => rows.map(x => (x.hasData ? x[f] : null));
      if (chart) C.mount(chart, { type: 'bar', title: 'Ingresos, gastos y flujo neto por mes', labels: rows.map(x => U.monthLabel(x.key)), shortLabels: rows.map(x => U.monthLabel(x.key, true)), series: [
        { name: 'Ingresos', color: 'var(--income)', values: v('income') }, { name: 'Gastos', color: 'var(--expense)', values: v('expense') }, { name: 'Flujo neto', color: 'var(--saving)', values: v('net') }] });
      host.querySelectorAll('[data-fold]').forEach(d => d.addEventListener('toggle', () => { if (printing) return; if (d.open) opened.add(d.dataset.fold); else opened.delete(d.dataset.fold); }));
    };
    el.querySelector('.report-controls').addEventListener('change', e => {
      const k = e.target.dataset.r;
      if (!k) return;
      state[k] = e.target.value;
      if (k === 'mode') { state.ref = defaultRef(state.mode); el.querySelector('[data-ref]').innerHTML = refInput(); }
      draw();
    });
    el.querySelector('[data-print]').addEventListener('click', () => window.print());
    el.querySelectorAll('[data-csv]').forEach(b => b.addEventListener('click', () => {
      if (!last) return;
      const { r, label } = last, tx = b.dataset.csv === 'tx';
      const csv = tx ? F.io.transactionsCSV(St, A.filterTransactions(St, { from: r.from, to: r.cut }).reverse()) : summaryCSV(r, label);
      ui.download((tx ? 'movimientos-' : 'informe-') + r.from + '_' + r.cut + '.csv', csv, 'text/csv;charset=utf-8');
    }));
    draw();
  }

  // Al imprimir se abren los desplegables y luego vuelven a su estado.
  let printing = false;
  window.addEventListener('beforeprint', () => { printing = true; document.querySelectorAll('.report details').forEach(d => { d.dataset.was = d.open ? '1' : ''; d.open = true; }); });
  window.addEventListener('afterprint', () => { document.querySelectorAll('.report details').forEach(d => { d.open = d.dataset.was === '1'; }); setTimeout(() => { printing = false; }, 100); });

  F.views.informes = { title: 'Informes', render };
})(window.FIN);
