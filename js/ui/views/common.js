/* =========================================================================
 * ui/views/common.js — Piezas de interfaz compartidas por las vistas.
 * ========================================================================= */
(function (F) {
  'use strict';
  const U = F.utils, S = F.schema, St = F.Store, ui = F.ui;
  const esc = U.escapeHTML;

  F.views = F.views || {};

  function card(title, body, opts) {
    opts = opts || {};
    return '<section class="card ' + (opts.cls || '') + '"' + (opts.id ? ' id="' + opts.id + '"' : '') + '>' +
      (title ? '<header class="card-head"><h2>' + (opts.icon ? ui.icon(opts.icon) : '') + esc(title) + '</h2>' + (opts.action || '') + '</header>' : '') +
      (opts.sub ? '<p class="card-sub">' + opts.sub + '</p>' : '') + body + '</section>';
  }
  function kpi(label, valueHTML, sub, cls) {
    return '<div class="kpi ' + (cls || '') + '"><span class="kpi-label">' + esc(label) + '</span><span class="kpi-value">' + valueHTML + '</span>' + (sub ? '<span class="kpi-sub">' + sub + '</span>' : '') + '</div>';
  }
  function pageHead(title, sub, actions) {
    return '<div class="page-head"><div><h1>' + esc(title) + '</h1>' + (sub ? '<p>' + sub + '</p>' : '') + '</div>' + (actions ? '<div class="page-actions">' + actions + '</div>' : '') + '</div>';
  }
  function monthPicker(key, route) {
    const cur = U.currentMonthKey();
    return '<div class="month-picker" data-route="' + esc(route) + '">' +
      '<button class="icon-btn" data-month-step="-1" aria-label="Mes anterior">' + ui.icon('left') + '</button>' +
      '<label class="mp-label"><span>' + esc(U.monthLabel(key)) + '</span><input type="month" value="' + esc(key) + '" data-month-input aria-label="Elegir mes"></label>' +
      '<button class="icon-btn" data-month-step="1" aria-label="Mes siguiente"' + (key >= cur ? ' disabled' : '') + '>' + ui.icon('chevright') + '</button></div>';
  }
  function yearPicker(year, route) {
    const cy = Number(U.today().slice(0, 4));
    return '<div class="month-picker" data-route="' + esc(route) + '">' +
      '<button class="icon-btn" data-year-step="-1" aria-label="Año anterior">' + ui.icon('left') + '</button>' +
      '<span class="mp-label"><span>' + esc(String(year)) + '</span></span>' +
      '<button class="icon-btn" data-year-step="1" aria-label="Año siguiente"' + (Number(year) >= cy ? ' disabled' : '') + '>' + ui.icon('chevright') + '</button></div>';
  }

  const TYPE_ICON = { income: 'income', expense: 'expense', transfer: 'swap', saving: 'coins', investment: 'trending', investment_withdrawal: 'trending', debt_payment: 'debt', loan_received: 'debt', loan_given: 'debt' };

  /** Signo de un movimiento visto desde el patrimonio/flujo. */
  function txSign(tx) {
    if (tx.type === 'income') return 1;
    if (tx.type === 'expense') return -1;
    if (tx.type === 'debt_payment') { const d = St.get('debts', tx.debtId); return d && d.direction === 'receivable' ? 1 : -1; }
    return 0;
  }
  function txTitle(tx) {
    if (tx.description) return tx.description;
    const c = St.get('categories', tx.categoryId);
    if (c) return tx.subcategory || c.name;
    if (tx.type === 'transfer' || tx.type === 'saving') return S.TX_TYPES[tx.type].label + ' a ' + ((St.get('accounts', tx.toAccountId) || {}).name || '—');
    if (tx.investmentId) return ((St.get('investments', tx.investmentId) || {}).name) || S.TX_TYPES[tx.type].label;
    if (tx.debtId) return ((St.get('debts', tx.debtId) || {}).name) || S.TX_TYPES[tx.type].label;
    return S.TX_TYPES[tx.type].label;
  }
  function txMeta(tx, opts) {
    const parts = [];
    const c = St.get('categories', tx.categoryId);
    const acc = St.get('accounts', tx.accountId), to = St.get('accounts', tx.toAccountId);
    if (tx.type === 'transfer' || tx.type === 'saving') parts.push((acc ? acc.name : '—') + ' → ' + (to ? to.name : '—'));
    else {
      if (c) parts.push(c.name + (tx.subcategory && tx.description ? ' · ' + tx.subcategory : ''));
      else parts.push(S.TX_TYPES[tx.type].label);
      if (acc) parts.push(acc.name);
    }
    if (opts && opts.date) parts.push(U.dateLabel(tx.date, { year: tx.date.slice(0, 4) !== U.today().slice(0, 4) }));
    return parts.join(' · ');
  }
  function txRow(tx, opts) {
    const t = S.TX_TYPES[tx.type];
    const sign = txSign(tx);
    const acc = St.get('accounts', tx.accountId);
    const cur = acc ? acc.currency : undefined;
    const c = St.get('categories', tx.categoryId);
    const color = c && (tx.type === 'expense' || tx.type === 'income') ? c.color : null;
    const amount = sign === 0 ? '<span class="amt neutral">' + esc(U.money(tx.amount, { currency: cur })) + '</span>' : ui.amt(sign * tx.amount, { sign: true, colored: true, currency: cur });
    const tags = (tx.tags || []).length ? '<span class="tags">' + tx.tags.map(x => '#' + esc(x)).join(' ') + '</span>' : '';
    const future = tx.date > U.today() ? '<span class="badge">Programado</span>' : '';
    const flags = (tx.recurringId ? ui.icon('repeat', 'tiny') : '') + (tx.origin === 'message' ? '<span class="badge muted">mensaje</span>' : '') + (tx.isDemo ? '<span class="badge muted">demo</span>' : '');
    const interest = tx.type === 'debt_payment' && tx.interestAmount > 0 ? '<span class="tags">incluye ' + esc(U.money(tx.interestAmount)) + ' de intereses</span>' : '';
    return '<button class="tx-row" data-edit-tx="' + esc(tx.id) + '">' +
      '<span class="tx-ico t-' + t.color + '"' + (color ? ' style="--c:' + esc(color) + '"' : '') + '>' + ui.icon(TYPE_ICON[tx.type]) + '</span>' +
      '<span class="tx-main"><span class="tx-title">' + esc(txTitle(tx)) + flags + '</span><span class="tx-meta">' + esc(txMeta(tx, opts)) + '</span>' + tags + interest + '</span>' +
      '<span class="tx-amt">' + amount + future + '</span></button>';
  }
  /** Lista agrupada por día con total del día (solo ingresos − gastos). */
  function txList(list, opts) {
    opts = opts || {};
    if (!list.length) return opts.empty || ui.emptyState('list', 'Sin movimientos', 'Registra tu primer movimiento con el botón +.');
    let h = '<div class="tx-list">';
    let day = null;
    const limit = opts.limit || list.length;
    const byDay = new Map();
    for (const tx of list.slice(0, limit)) { if (!byDay.has(tx.date)) byDay.set(tx.date, []); byDay.get(tx.date).push(tx); }
    for (const [d, items] of byDay) {
      day = d;
      const net = items.reduce((a, t) => a + txSign(t) * t.amount + (t.type === 'debt_payment' ? 0 : 0), 0);
      h += '<div class="tx-day"><span>' + esc(U.relativeDayLabel(d)) + '</span>' + (net ? ui.amt(net, { sign: true }) : '') + '</div>';
      h += items.map(t => txRow(t)).join('');
    }
    void day;
    return h + '</div>';
  }

  function barRow(label, amount, pct, color, extra) {
    return '<div class="bar-row"><div class="bar-top"><span class="bar-label">' + (color ? '<i class="dot" style="background:' + esc(color) + '"></i>' : '') + esc(label) + '</span><span class="bar-val">' + ui.amt(amount) + (extra || '') + '</span></div>' +
      '<div class="bar-track"><span style="width:' + U.clamp(pct, 0, 100).toFixed(1) + '%;' + (color ? 'background:' + esc(color) : '') + '"></span></div></div>';
  }

  /** Fila de acciones redondas (registrar en un toque). */
  function quickActions() {
    const items = [['expense', 'Gasto', 'expense'], ['income', 'Ingreso', 'income'], ['transfer', 'Transferir', 'swap'], ['saving', 'Ahorro', 'coins']];
    return '<nav class="actions" aria-label="Registrar">' +
      items.map(([k, l, ic]) => '<button class="action t-' + S.TX_TYPES[k].color + '" data-add-tx="' + k + '"><span class="action-ico">' + ui.icon(ic) + '</span><span class="action-lbl">' + l + '</span></button>').join('') +
      '<button class="action t-sms" data-act="paste-sms"><span class="action-ico">' + ui.icon('sms') + '</span><span class="action-lbl">Desde SMS</span></button></nav>';
  }

  /** Gastos e ingresos que más repites (últimos 90 días): se registran con un toque. */
  function frequentItems(limit) {
    const since = U.addDays(U.today(), -90);
    const groups = new Map();
    for (const t of St.all('transactions')) {
      if (t.date < since || t.date > U.today() || (t.type !== 'expense' && t.type !== 'income') || !t.categoryId) continue;
      const key = t.type + '|' + t.categoryId + '|' + U.normalizeText(t.description || t.subcategory || '');
      const g = groups.get(key);
      if (!g) groups.set(key, { count: 1, last: t });
      else { g.count++; if (t.date > g.last.date) g.last = t; }
    }
    return [...groups.values()].filter(g => g.count >= 2).sort((a, b) => b.count - a.count || (a.last.date < b.last.date ? 1 : -1)).slice(0, limit || 6);
  }
  function frequentRow() {
    const items = frequentItems(8);
    if (!items.length) return '';
    return '<section class="freq" aria-label="Frecuentes"><h2 class="sec-title">' + ui.icon('bolt') + 'Frecuentes</h2><div class="freq-row">' + items.map((g, i) => {
      const t = g.last, c = St.get('categories', t.categoryId);
      const label = t.description || t.subcategory || (c ? c.name : '');
      return '<button class="freq-pill" data-freq="' + i + '"><i class="dot" style="background:' + esc((c && c.color) || '#888') + '"></i><span>' + esc(label) + '</span><small>' + esc(U.money(t.amount, { compact: t.amount >= 1e6 })) + '</small></button>';
    }).join('') + '</div></section>';
  }
  /** Conecta los botones de Frecuentes de una vista ya pintada. */
  function bindFrequent(root) {
    const items = frequentItems(8);
    root.querySelectorAll('[data-freq]').forEach(b => b.addEventListener('click', () => {
      const g = items[Number(b.dataset.freq)];
      if (!g) return;
      const t = g.last;
      F.txForm.open({ type: t.type, preset: { categoryId: t.categoryId, subcategory: t.subcategory || '', description: t.description || '', accountId: t.accountId, amount: t.amount, nature: t.nature || '', person: t.person || 'personal' } });
    }));
  }

  function deltaLine(cur, prev, label, invert) {
    const p = U.pctChange(cur, prev);
    return ui.delta(p, { invert }) + ' <span class="muted">' + esc(label) + '</span>';
  }

  /** Comparación tabular: métrica | actual | referencia | variación */
  function compareTable(rows, curLabel, refLabel) {
    return '<div class="table-wrap"><table class="tbl"><thead><tr><th></th><th>' + esc(curLabel) + '</th><th>' + esc(refLabel) + '</th><th>Variación</th></tr></thead><tbody>' +
      rows.map(r => '<tr><th>' + esc(r[0]) + '</th><td>' + (r.pct ? U.pct(r[1]) : ui.amt(r[1])) + '</td><td>' + (r[2] === null || r[2] === undefined ? '—' : r.pct ? U.pct(r[2]) : ui.amt(r[2])) + '</td><td>' +
        (r.pct ? (r[1] !== null && r[2] !== null && r[1] !== undefined && r[2] !== undefined ? U.plainNumber(r[1] - r[2], 1) + ' pp' : '—') : ui.delta(U.pctChange(r[1], r[2]), { invert: r.invert })) + '</td></tr>').join('') + '</tbody></table></div>';
  }

  // ------------- Lenguaje visual abierto: secciones sobre el fondo, sin tarjetas -------------
  /** Sección abierta: título sobre el fondo y contenido debajo. */
  function section(title, body, opts) {
    opts = opts || {};
    return '<section class="sec ' + (opts.cls || '') + '">' + (title ? '<header class="sec-head"><h2>' + esc(title) + '</h2>' + (opts.action || '') + '</header>' : '') +
      (opts.sub ? '<p class="sec-sub">' + opts.sub + '</p>' : '') + body + '</section>';
  }
  /** Panel de cifras en una sola superficie con divisiones finas. items: [label, valueHTML, subHTML] */
  function statPanel(items, cls) {
    return '<div class="stats ' + (cls || '') + '">' + items.map(([l, v, s]) => '<div class="stat"><span class="stat-l">' + esc(l) + '</span><span class="stat-v">' + v + '</span>' + (s ? '<span class="stat-s">' + s + '</span>' : '') + '</div>').join('') + '</div>';
  }
  const TIP_ICON = { alert: 'alert', warn: 'alert', tip: 'bolt', good: 'check' };
  /** Lista de recomendaciones del motor de análisis. */
  function tipList(list, limit) {
    if (!list.length) return '<p class="muted">Con un par de meses de movimientos aparecerán recomendaciones personalizadas.</p>';
    return '<ul class="tips">' + list.slice(0, limit || list.length).map(t => '<li class="tip ' + t.level + '"><span class="tip-ico">' + ui.icon(t.icon || TIP_ICON[t.level]) + '</span><div class="tip-body"><strong>' + esc(t.title) + '</strong><p>' + esc(t.text) + '</p>' +
      (t.route ? '<a class="link" href="#/' + t.route + '">' + ({ gastos: 'Ver gastos', metas: 'Ir a metas', deudas: 'Ver deudas', ahorro: 'Ver ahorro', movimientos: 'Ver movimientos', recurrentes: 'Ver suscripciones', inversiones: 'Ver inversiones' }[t.route] || 'Ver') + '</a>' : '') + '</div></li>').join('') + '</ul>';
  }
  /** Bloque de salud financiera: medidor + componentes. */
  function healthBlock(sc, compact) {
    const parts = compact ? '' : '<ul class="score-parts">' + sc.parts.map(p => '<li><div class="sp-top"><span>' + esc(p.label) + '</span><b>' + esc(p.value) + '</b></div><div class="sp-bar"><span style="width:' + (p.points / p.max * 100).toFixed(0) + '%"></span></div><small>' + esc(p.hint) + ' · ' + p.points + '/' + p.max + ' pts</small></li>').join('') + '</ul>';
    return '<div class="health' + (compact ? ' compact' : '') + '"><div class="health-g" data-gauge></div><div class="health-t"><strong class="health-level lv-' + (sc.total === null ? 'na' : sc.total >= 80 ? 'a' : sc.total >= 60 ? 'b' : sc.total >= 40 ? 'c' : 'd') + '">' + esc(sc.level || 'Sin datos suficientes') + '</strong>' +
      '<span class="muted small">Basado en ' + esc(sc.basis) + '</span></div></div>' + parts;
  }
  /** Gráfica de ritmo de gasto acumulado del mes. */
  function mountPace(el, mc, height) {
    if (!el) return;
    const n = mc.daysInMonth;
    const labels = Array.from({ length: n }, (_, i) => 'Día ' + (i + 1));
    const short = Array.from({ length: n }, (_, i) => String(i + 1));
    const series = [{ name: mc.isCur ? 'Este mes' : U.monthLabel(mc.key), values: mc.series.cur, color: 'var(--expense)', area: true }];
    if (mc.series.avg.length) series.push({ name: 'Tu promedio', values: mc.series.avg, color: 'var(--muted-line)', dashed: true });
    if (mc.series.prev.length) series.push({ name: 'Mes anterior', values: mc.series.prev.slice(0, n), color: 'var(--saving)', dashed: true });
    if (mc.isCur) series.push({ name: 'Proyección', values: mc.series.proj, color: 'var(--expense)', dashed: true });
    F.charts.mount(el, { type: 'line', labels, shortLabels: short, series, height: height || 200, title: 'Gasto acumulado del mes' });
  }

  F.vh = { section, statPanel, tipList, healthBlock, mountPace, card, kpi, pageHead, monthPicker, yearPicker, txRow, txList, txSign, txTitle, barRow, quickActions, frequentRow, bindFrequent, deltaLine, compareTable, TYPE_ICON };
})(typeof window !== 'undefined' ? (window.FIN = window.FIN || {}) : (globalThis.FIN = globalThis.FIN || {}));
