/* =========================================================================
 * ui/views/dashboard.js — Pantalla de inicio: lo más importante primero.
 * ========================================================================= */
(function (F) {
  'use strict';
  const U = F.utils, L = F.ledger, A = F.analytics, R = F.recurring, St = F.Store, ui = F.ui, vh = F.vh;
  const esc = U.escapeHTML;

  function welcome() {
    return '<section class="welcome">' +
      '<h1>Tu sistema financiero personal</h1>' +
      '<p>Registra ingresos, gastos, ahorro, inversiones y deudas. Con el tiempo verás cómo evolucionan tu flujo de caja y tu patrimonio.</p>' +
      (F.Store.adapter && F.Store.adapter.kind === 'firestore' ? '<div class="privacy-note">' + ui.icon('lock') + '<div><strong>Tus datos están en tu cuenta.</strong> Se sincronizan con todos tus dispositivos y solo tu usuario puede leerlos. Sin internet sigues trabajando: los cambios se suben solos al reconectar.</div></div>' : '<div class="privacy-note">' + ui.icon('lock') + '<div><strong>Tus datos se quedan en este dispositivo.</strong> Se guardan en el almacenamiento local del navegador (IndexedDB). No se envían a ningún servidor, no hay analítica ni publicidad. Exporta respaldos con frecuencia.</div></div>') +
      '<ol class="steps"><li><strong>Crea tus cuentas</strong> con su saldo de hoy (banco, Nequi, efectivo, tarjeta…).</li><li><strong>Registra movimientos</strong> con el botón <b>+</b>: valor, categoría, cuenta y listo.</li><li><strong>Añade</strong> metas, presupuestos, inversiones y deudas cuando quieras.</li></ol>' +
      '<div class="welcome-actions"><button class="btn primary" data-act="new-account">' + ui.icon('wallet') + 'Crear mi primera cuenta</button>' +
      '<button class="btn" data-act="load-demo">Cargar datos de ejemplo</button>' +
      '<button class="btn ghost" data-act="import-backup">' + ui.icon('upload') + 'Importar respaldo</button></div></section>';
  }

  function pendingBlock() {
    const pend = R.pending(St);
    if (!pend.length) return '';
    const shown = pend.slice(0, 5);
    return vh.card('Pendientes por confirmar', '<div class="pending-list">' + shown.map(p => {
      const r = p.rule;
      const sign = r.type === 'income' ? 1 : r.type === 'expense' || r.type === 'debt_payment' ? -1 : 0;
      return '<div class="pending"><div><strong>' + esc(r.name) + '</strong><span class="muted">' + esc(U.relativeDayLabel(p.date)) + ' · ' + esc(F.schema.TX_TYPES[r.type].label) + '</span></div>' +
        '<span>' + (sign ? ui.amt(sign * r.amount, { sign: true, colored: true }) : ui.amt(r.amount)) + '</span>' +
        '<div class="pending-actions"><button class="btn small primary" data-confirm-rec="' + esc(r.id) + '">Registrar</button><button class="btn small ghost" data-edit-rec-tx="' + esc(r.id) + '">Editar</button><button class="btn small ghost" data-skip-rec="' + esc(r.id) + '">Omitir</button></div></div>';
    }).join('') + (pend.length > shown.length ? '<p class="muted small">Y ' + (pend.length - shown.length) + ' más.</p>' : '') + '</div>', { cls: 'pending-card', icon: 'clock', sub: 'Pagos recurrentes cuya fecha ya llegó. Confirma para registrarlos con el valor real.' });
  }

  /** Cabecera abierta: lo disponible hoy, cierre proyectado y cupo diario (sin tarjeta). */
  function hero(mc) {
    const nw = L.netWorthAt(St, U.today());
    const monthName = U.MONTHS[Number(U.today().slice(5, 7)) - 1];
    const chips = [];
    if (mc.projIncome || mc.expense) chips.push('<span class="hero-chip ' + (mc.projNet >= 0 ? 'up' : 'down') + '">' + ui.icon(mc.projNet >= 0 ? 'up' : 'down', 'tiny') + (mc.projNet >= 0 ? '+' : '−') + esc(U.money(Math.abs(mc.projNet), { compact: Math.abs(mc.projNet) >= 1e7 })) + ' al cierre de ' + esc(monthName) + '</span>');
    if (mc.dailyAllowance !== null && (mc.projIncome || mc.expense)) chips.push('<span class="hero-chip neutral">' + ui.icon('clock', 'tiny') + 'Puedes gastar ' + esc(U.money(mc.dailyAllowance)) + ' por día</span>');
    return '<section class="hero" aria-label="Resumen de hoy">' +
      '<span class="hero-label">Disponible hoy</span><div class="hero-value">' + ui.amt(nw.available) + '</div>' +
      (chips.length ? '<div class="hero-sub">' + chips.join('') + '</div>' : '') +
      '<div class="hero-strip">' +
      '<a href="#/patrimonio"><span>Patrimonio</span>' + ui.amt(nw.netWorth) + '</a>' +
      '<a href="#/metas"><span>Ahorrado</span>' + ui.amt(nw.savings) + '</a>' +
      '<a href="#/inversiones"><span>Invertido</span>' + ui.amt(nw.invested) + '</a>' +
      '<a href="#/deudas"><span>Deudas</span>' + ui.amt(nw.debts + nw.cardDebt) + '</a>' +
      '</div>' + (nw.foreign.length ? '<p class="hero-foot">' + ui.icon('info', 'tiny') + ' ' + nw.foreign.length + ' cuenta(s) en otra moneda no se suman (sin conversión).</p>' : '') + '</section>';
  }

  /** Pulso del mes: gráfica de ritmo de gasto + cifras proyectadas. */
  function monthPulse(mc) {
    const ahead = mc.sameDayAvg !== null ? mc.series.cur[mc.days - 1] - mc.sameDayAvg : null;
    const paceTxt = ahead === null ? '' : '<p class="sec-sub">Al día ' + mc.days + ' llevas ' + esc(U.money(mc.series.cur[mc.days - 1] || 0)) + ': ' + esc(U.money(Math.abs(ahead))) + (ahead > 0 ? ' más' : ' menos') + ' que tu promedio a esta altura.</p>';
    return vh.section('Tu mes', paceTxt + '<div class="chart-box" data-pace></div>' +
      vh.statPanel([
        ['Ingresos', ui.amt(mc.projIncome), mc.incomeEstimated ? 'incluye ' + esc(U.money(mc.incomeGap, { compact: true })) + ' estimado' : mc.scheduled.income ? 'incluye programados' : 'registrados'],
        ['Gasto proyectado', ui.amt(mc.projExpense), 'llevas ' + esc(U.money(mc.expense, { compact: true }))],
        ['Ahorro proyectado', mc.projRate === null ? '—' : U.pct(mc.projRate, 0), 'meta 20 %']
      ], 'three'), { action: '<a class="link" href="#/mes">Análisis</a>' });
  }

  /** Salud financiera + las recomendaciones más importantes. */
  function healthTips() {
    const sc = F.advisor.score(St);
    const tips = F.advisor.tips(St);
    return vh.section('Salud financiera', vh.healthBlock(sc, true) + vh.tipList(tips, 3), { action: '<a class="link" href="#/mes">Ver todo</a>' }) ;
  }

  function balanceSheet() {
    const nw = L.netWorthAt(St, U.today());
    const row = (l, v, href) => '<a class="bs-row" href="' + href + '"><span>' + esc(l) + '</span>' + ui.amt(v) + '</a>';
    return vh.card('Resumen actual', '<div class="bs">' +
      '<div class="bs-col"><h3>Activos</h3>' + row('Dinero en cuentas', nw.spending, '#/cuentas') + row('Efectivo', nw.cash, '#/cuentas') + row('Ahorros', nw.savings, '#/cuentas') +
      row('Inversiones', nw.invested, '#/inversiones') + (nw.receivables ? row('Dinero que me deben', nw.receivables, '#/deudas') : '') + (nw.otherAssets ? row('Otros activos', nw.otherAssets, '#/patrimonio') : '') +
      '<div class="bs-total"><span>Total activos</span>' + ui.amt(nw.assets) + '</div></div>' +
      '<div class="bs-col"><h3>Pasivos</h3>' + row('Tarjetas de crédito', nw.cardDebt, '#/cuentas') + row('Deudas y préstamos', nw.debts, '#/deudas') + (nw.otherLiabilities ? row('Otros pasivos', nw.otherLiabilities, '#/patrimonio') : '') +
      '<div class="bs-total"><span>Total pasivos</span>' + ui.amt(nw.liabilities) + '</div></div></div>' +
      '<div class="bs-net"><span>Patrimonio neto = Activos − Pasivos</span>' + ui.amt(nw.netWorth) + '</div>', { action: '<a class="link" href="#/patrimonio">Evolución</a>' });
  }

  function goalsBlock() {
    const goals = St.all('goals').filter(g => !g.archived);
    if (!goals.length) return '';
    return vh.card('Metas', '<div class="goal-mini">' + goals.slice(0, 4).map(g => {
      const p = L.goalProgress(St, g);
      return '<a href="#/metas" class="gm"><div class="gm-top"><span>' + esc(g.name) + '</span><b>' + U.pct(p.pct, 0) + '</b></div>' + ui.progress(p.pct, p.completed ? 'done' : '') + '<span class="muted small">' + esc(U.money(p.current)) + ' de ' + esc(U.money(p.target)) + '</span></a>';
    }).join('') + '</div>', { action: '<a class="link" href="#/metas">Ver metas</a>' });
  }

  function upcomingBlock() {
    const up = R.upcoming(St, 14);
    const debts = St.all('debts').filter(d => d.direction === 'payable' && d.dueDay && !d.archived && L.debtBalanceAt(St, d, U.today()) > 0 && !St.all('recurring').some(r => r.debtId === d.id && r.active));
    const items = up.map(o => ({ date: o.date, name: o.rule.name, amount: o.rule.amount, type: o.rule.type }));
    for (const d of debts) {
      let due = U.today().slice(0, 8) + U.pad(Math.min(d.dueDay, U.daysInMonth(U.currentMonthKey())));
      if (due <= U.today()) { const nk = U.addMonthKey(U.currentMonthKey(), 1); due = nk + '-' + U.pad(Math.min(d.dueDay, U.daysInMonth(nk))); }
      if (U.daysBetween(U.today(), due) <= 14) items.push({ date: due, name: (d.kind === 'revolving' ? 'Pago ' : 'Cuota ') + d.name, amount: L.debtMonthlyDue(St, d, U.today()), type: 'debt_payment' });
    }
    if (!items.length) return '';
    items.sort((a, b) => a.date < b.date ? -1 : 1);
    return vh.card('Próximos 14 días', '<ul class="upcoming">' + items.slice(0, 8).map(i => '<li><span class="up-date">' + esc(U.dateLabel(i.date, { year: false })) + '</span><span class="up-name">' + esc(i.name) + '</span>' + ui.amt((i.type === 'income' ? 1 : -1) * i.amount, { sign: true, colored: i.type === 'income' }) + '</li>').join('') + '</ul>', { action: '<a class="link" href="#/calendario">Calendario</a>', icon: 'calendar' });
  }

  function backupNudge() {
    const st = St.settings();
    if (St.isEmpty()) return '';
    if (St.adapter && St.adapter.kind === 'firestore') return '';   // ya están en la nube
    const last = st.lastBackupAt ? U.daysBetween(st.lastBackupAt.slice(0, 10), U.today()) : null;
    if (last !== null && last < 30) return '';
    return '<div class="nudge">' + ui.icon('shield') + '<span>' + (last === null ? 'Aún no has exportado un respaldo.' : 'Tu último respaldo fue hace ' + last + ' días.') + ' Los datos viven solo en este navegador.</span><button class="btn small" data-act="export-backup">Exportar respaldo</button></div>';
  }

  function render(el) {
    if (St.isEmpty()) {
      el.innerHTML = '<div class="page dash">' + welcome() + '</div>';
      return;
    }
    const mc = F.advisor.monthClose(St);
    const recent = F.analytics.filterTransactions(St, {}).filter(t => t.date <= U.today()).slice(0, 8);
    el.innerHTML = '<div class="page dash">' +
      '<div class="dash-top">' + hero(mc) + '<div class="dash-quick">' + vh.quickActions() + vh.frequentRow() + '</div></div>' +
      backupNudge() +
      '<div class="dash-grid">' +
      '<div class="col">' + F.inboxUI.block() + pendingBlock() + monthPulse(mc) + vh.card('Últimos movimientos', vh.txList(recent), { action: '<a class="link" href="#/movimientos">Ver todos</a>' }) + '</div>' +
      '<div class="col">' + healthTips() + upcomingBlock() + goalsBlock() + '</div>' +
      '</div>' + balanceSheet() + '</div>';
    vh.bindFrequent(el);
    vh.mountPace(el.querySelector('[data-pace]'), mc, 180);
    const g = el.querySelector('[data-gauge]');
    if (g) F.charts.mount(g, { type: 'gauge', value: F.advisor.score(St).total, size: 96, stroke: 9, label: 'Salud financiera' });
  }

  F.views.inicio = { title: 'Inicio', render };
})(typeof window !== 'undefined' ? (window.FIN = window.FIN || {}) : (globalThis.FIN = globalThis.FIN || {}));
