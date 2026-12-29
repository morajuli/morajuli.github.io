/* =========================================================================
 * ui/views/inbox.js — Bandeja de mensajes: tarjeta "Por revisar" en Inicio y
 * configuración para MacroDroid en Ajustes. La lógica está en storage/inbox.js.
 * ========================================================================= */
(function (F) {
  'use strict';
  const U = F.utils, S = F.schema, St = F.Store, ui = F.ui, vh = F.vh, T = F.inboxTools;
  const esc = U.escapeHTML;
  const SHOWN = 5;
  const CHIPS = 6;
  let expanded = false, bank = '';
  const picks = new Map();        // mensaje → { categoryId, always }: lo elegido antes de guardar

  // ============================ Por revisar (Inicio) ============================
  /** Categoría elegida con un toque; si no, la sugerida. */
  function choice(r) {
    const pick = picks.get(r.item.id) || {};
    const categoryId = pick.categoryId || r.preset.categoryId || '';
    return { categoryId, always: !!pick.always, tx: r.unclear ? (categoryId ? r.txWith(categoryId) : null) : r.tx };
  }
  /** Las categorías que más se usan, a un toque. Solo cuando la app no sabe cuál es. */
  function categoryPicker(r, ch) {
    if (!r.unclear) return '';
    const cats = F.txForm.categoriesByUsage(r.preset.type).filter(c => !F.categorize.isOther(c.id)), top = cats.slice(0, CHIPS);
    for (const id of [r.preset.categoryId, ch.categoryId]) { const c = id && !top.some(x => x.id === id) && cats.find(x => x.id === id); if (c) top.push(c); }
    const id = esc(r.item.id), offer = ch.categoryId && !F.categorize.isOther(ch.categoryId) && F.rulesUI.offer(r.merchant, r.person);
    return '<div class="msg-cats"><div class="chips small" role="group" aria-label="Categoría">' + top.map(c => '<button type="button" class="chip' + (c.id === ch.categoryId ? ' on' : '') + '" aria-pressed="' + (c.id === ch.categoryId) + '" data-msg-cat="' + esc(c.id) + '" data-msg="' + id + '"><i class="dot" style="background:' + esc(c.color || '#888') + '"></i>' + esc(c.name) + (c.id === r.preset.categoryId ? '<small>sugerida</small>' : '') + '</button>').join('') +
      '<select class="chip-select" data-msg-cat-all="' + id + '" aria-label="Todas las categorías"><option value="">Todas…</option>' + F.txForm.groupedCategoryOptions(r.preset.type, ch.categoryId) + '</select></div>' +
      (offer ? '<label class="switch"><input type="checkbox" data-msg-always="' + id + '"' + (ch.always ? ' checked' : '') + '><span>' + esc(offer) + '</span></label>' : '') + '</div>';
  }
  function row(r) {
    const p = r.preset, it = r.item, ch = choice(r);
    const sign = p.type === 'income' ? 1 : p.type === 'expense' || p.type === 'debt_payment' ? -1 : 0;
    const name = x => (x ? x.name : '');
    const from = name(St.get('accounts', p.accountId)), to = name(St.get('accounts', p.toAccountId));
    const meta = [U.relativeDayLabel(p.date), from && to ? from + ' → ' + to : from || (to && '→ ' + to), r.unclear ? '' : name(St.get('categories', p.categoryId))].filter(Boolean).join(' · ');
    const btn = (act, label, cls) => '<button class="btn small ' + cls + '" data-msg-act="' + act + '" data-msg="' + esc(it.id) + '">' + label + '</button>';
    return '<div class="pending"><div><strong>' + esc(p.description || S.TX_TYPES[p.type].label) + '</strong><span class="muted">' + esc(meta) + '</span></div>' +
      '<span>' + (p.amount ? (sign ? ui.amt(sign * p.amount, { sign: true, colored: true }) : ui.amt(p.amount)) : '—') + '</span>' +
      '<div class="msg-info"><span class="badge warn">' + esc(r.reason) + '</span>' + '<p class="msg-text">' + esc((it.source && !U.normalizeText(it.text).startsWith(U.normalizeText(it.source)) ? it.source + ': ' : '') + F.bankText.maskNumbers(it.text)) + '</p></div>' + categoryPicker(r, ch) +
      '<div class="pending-actions">' + (ch.tx ? btn('save', 'Guardar', 'primary') + btn('edit', 'Editar', 'ghost') : btn('edit', 'Completar y guardar', 'primary')) + btn('discard', 'Descartar', 'ghost') + '</div></div>';
  }
  function blockHTML() {
    const list = F.inbox ? F.inbox.reviews() : [];
    if (!list.length) return '';
    const shown = expanded ? list : list.slice(0, SHOWN);
    return vh.card('Por revisar', '<div class="pending-list">' + shown.map(row).join('') +
      (list.length > SHOWN ? '<button class="link-btn" data-msg-more>' + (expanded ? 'Ver menos' : 'Ver los otros ' + (list.length - SHOWN)) + '</button>' : '') + '</div>',
      { cls: 'pending-card', icon: 'list', action: '<span class="badge warn" aria-label="' + list.length + ' por revisar">' + list.length + '</span>', sub: 'Mensajes de tus bancos que necesitan tu confirmación.' });
  }
  /** Espacio que refresh() actualiza sin volver a dibujar toda la pantalla. */
  function block() { return F.inbox ? '<div data-inbox-block>' + blockHTML() + '</div>' : ''; }

  function undo(txs) {
    Promise.all(txs.map(t => St.remove('transactions', t.id)))
      .then(() => ui.toast(txs.length > 1 ? 'Se quitaron los movimientos' : 'Movimiento eliminado'), e => ui.toast(e.message, { type: 'error' }));
  }
  const label = tx => S.TX_TYPES[tx.type].label + ' registrado · ' + U.money(tx.amount) + (tx.description ? ' · ' + tx.description : '');

  /** Avisos de lo que se registró solo. Si llegan muchos juntos, uno solo para todos. */
  let queue = [], queueTimer = null;
  function notifySaved(tx) {
    queue.push(tx);
    clearTimeout(queueTimer);
    queueTimer = setTimeout(() => {
      const txs = queue; queue = [];
      if (txs.length <= 2) for (const t of txs) ui.toast(label(t), { timeout: 9000, action: { label: 'Deshacer', fn: () => undo([t]) } });
      else ui.toast('Se registraron ' + txs.length + ' movimientos desde tus mensajes', { timeout: 9000, action: { label: 'Deshacer', fn: () => undo(txs) } });
    }, 700);
  }

  async function act(name, id) {
    const box = F.inbox, r = box && box.reviews().find(x => x.item.id === id);
    if (!r) { ui.toast('Ese mensaje ya se procesó.'); refresh(); return; }
    const ch = choice(r);
    const always = categoryId => { if (r.merchant) F.rulesUI.remember({ name: r.merchant, type: r.preset.type, person: r.person, categoryId }).then(() => box.pump()); };
    if (name === 'save') {
      if (!ch.tx) return act('edit', id);
      try { const tx = await box.save(r.item, ch.tx); picks.delete(id); ui.toast(label(tx), { action: { label: 'Deshacer', fn: () => undo([tx]) } }); if (r.unclear && ch.always) always(tx.categoryId); }
      catch (e) { ui.toast('No se pudo guardar: ' + e.message, { type: 'error' }); }
    } else if (name === 'edit') {
      box.hold.add(id);                      // que no se registre solo mientras la persona lo edita
      const m = F.txForm.open({
        type: r.preset.type, preset: Object.assign({}, r.preset, { categoryId: ch.categoryId, remember: ch.always }), title: 'Revisar mensaje',
        remember: F.rulesUI.offer(r.merchant, r.person),
        onSaved: (tx, o) => { picks.delete(id); if (o.remember && tx.type === r.preset.type) always(tx.categoryId); },
        save: tx => { if (!box.find(id)) throw new Error('ese mensaje ya se registró en otro dispositivo.'); return box.save(r.item, tx); }
      });
      const watch = setInterval(() => { if (!m.el.isConnected) { clearInterval(watch); box.hold.delete(id); box.pump(); } }, 500);
    } else if (name === 'discard') {
      if (await ui.confirmDialog({ title: 'Descartar mensaje', message: 'El mensaje se borrará de tu bandeja y no se registrará ningún movimiento. ¿Continuar?', confirmText: 'Descartar', danger: true })) {
        const it = box.find(id);
        if (it) { box.discard(it); ui.toast('Mensaje descartado'); }
      }
    }
  }

  // ============================ Ajustes ============================
  function copyRow(title, id, value) {
    return '<div class="copy-row"><div class="copy-head"><span class="lbl">' + title + '</span><button class="btn small" data-msg-copy="' + id + '">Copiar</button></div><code data-copy-src="' + id + '">' + esc(value) + '</code></div>';
  }
  function cardBody() {
    const box = F.inbox, key = box.activeKey(), n = box.reviews().length;
    let h = '<p>MacroDroid envía el mensaje de tu banco a tu cuenta de Firebase, sin abrir la app. Aquí se registra o queda en <b>Por revisar</b>.</p>';
    if (box.error) h += '<div class="alert error">' + ui.icon('alert') + '<div><strong>Firebase no permite leer la bandeja.</strong><p>Publica las reglas nuevas de Firestore y vuelve a abrir la app.</p></div></div>';
    h += '<p class="msg-state">' + (key ? '<span class="badge">Activa</span>' : '<span class="badge muted">Desactivada</span>') + ' ' + n + ' por revisar · ' + box.conf.ignored + ' ignorados (códigos, publicidad, rechazos y facturas)</p>';
    h += '<div class="btn-row">' + (key ? '<button class="btn" data-msg-set="test">Enviar mensaje de prueba</button><button class="btn" data-msg-set="regen">Regenerar clave</button><button class="btn ghost" data-msg-set="off">Desactivar</button>'
      : '<button class="btn primary" data-msg-set="gen">Generar clave</button>') + '</div>';
    h += '<label class="switch"><input type="checkbox" data-msg-auto' + (box.conf.auto ? ' checked' : '') + '><span>Registrar automáticamente<small class="muted"> · solo si el valor, la cuenta y la categoría son seguros. Apagado, todo va a «Por revisar».</small></span></label>';
    if (key) {
      const q = T.request(F.cloud.config(), key, 'm_{system_time_ms}', '{lvjson=mensaje}', bank || 'Banco');
      h += '<details class="more"><summary>Datos para MacroDroid</summary><div class="more-body">' +
        '<p>Haz una macro por cada banco.</p><ol class="steps">' +
        '<li>Crea una <b>variable local</b> de tipo <b>diccionario</b> llamada <code>mensaje</code>. Como primera acción de la macro, guarda en ella una entrada con la clave <code>stringValue</code> y el texto del mensaje como valor: <code>{sms_message}</code> para SMS o <code>{notification}</code> para notificaciones.</li>' +
        '<li>Agrega la acción <b>HTTP Request</b> con el método <b>POST</b> y el tipo de contenido <code>application/json</code>. Copia estos datos:</li></ol>' +
        '<label class="field"><span class="lbl">Nombre del banco, como aparece en tu cuenta de la app</span><input data-msg-bank maxlength="100" value="' + esc(bank) + '" placeholder="Banco" autocomplete="off"></label>' +
        copyRow('URL', 'url', q.url) + copyRow('Encabezado', 'header', q.header) + copyRow('Cuerpo', 'body', q.body) +
        '<p class="muted small">El diccionario convierte el mensaje en JSON válido, con sus comillas, barras y saltos de línea. No escribas el texto del mensaje directamente en el cuerpo: unas comillas bastarían para que se pierda.</p>' +
        '<p class="muted small">El cuerpo contiene tu clave. Quien la tenga puede agregar mensajes a tu bandeja, pero no leer nada. No la compartas; si se filtra, toca «Regenerar clave» y copia el cuerpo otra vez.</p></div></details>';
    }
    return h + '<p class="muted small">Cada mensaje se guarda completo en tu cuenta de Firebase hasta que se registra, se ignora o lo descartas; después se borra. Limita la macro al remitente de tu banco y excluye los mensajes con claves o códigos, para que no salgan del teléfono. Los mensajes de más de ' + T.MAX_TEXT + ' caracteres no entran.</p>';
  }
  /** Solo existe con cuenta en la nube. */
  function card() { return F.inbox ? vh.card('Mensajes automáticos', '<div data-inbox-card>' + cardBody() + '</div>', { icon: 'bolt' }) : ''; }

  async function setting(name, btn) {
    const box = F.inbox;
    if (name === 'regen' && !(await ui.confirmDialog({ title: 'Regenerar clave', message: 'La clave actual dejará de recibir mensajes. Los pendientes se conservan. Tendrás que copiar el cuerpo nuevo en MacroDroid.', confirmText: 'Regenerar' }))) return;
    if (name === 'off' && !(await ui.confirmDialog({ title: 'Desactivar mensajes', message: 'No entrarán más mensajes. Los pendientes se conservan en «Por revisar».', confirmText: 'Desactivar' }))) return;
    btn.disabled = true;
    try {
      if (name === 'test') { await box.sendTest(F.cloud.config()); ui.toast('Mensaje de prueba enviado: míralo en Inicio, en «Por revisar».', { timeout: 6000 }); }
      else if (name === 'off') { await box.deactivate(); ui.toast('Mensajes automáticos desactivados'); }
      else { await box.generate(); ui.toast(name === 'regen' ? 'Clave nueva lista: copia el cuerpo en MacroDroid.' : 'Clave lista'); }
    } catch (e) { ui.toast(e.code ? F.cloud.errorText(e) : e.message, { type: 'error', timeout: 7000 }); }
    btn.disabled = false;
    refresh();
  }

  // ============================ Actualización y eventos ============================
  function refresh() {
    const b = document.querySelector('[data-inbox-block]');
    if (b) b.innerHTML = blockHTML();
    const c = document.querySelector('[data-inbox-card]');
    if (c && !(document.activeElement && document.activeElement.matches('[data-msg-bank]'))) {
      const open = c.querySelector('details[open]');
      c.innerHTML = cardBody();
      const d = c.querySelector('details');
      if (open && d) d.open = true;
    }
  }
  function init() {
    document.addEventListener('click', e => {
      const t = e.target.closest('[data-msg-act],[data-msg-cat],[data-msg-more],[data-msg-set],[data-msg-copy]');
      if (!t || !F.inbox) return;
      e.preventDefault();
      if (t.dataset.msgCat) pick(t.dataset.msg, { categoryId: t.dataset.msgCat });
      else if (t.dataset.msgAct) act(t.dataset.msgAct, t.dataset.msg);
      else if (t.hasAttribute('data-msg-more')) { expanded = !expanded; refresh(); }
      else if (t.dataset.msgSet) setting(t.dataset.msgSet, t);
      else {
        const src = document.querySelector('[data-copy-src="' + t.dataset.msgCopy + '"]');
        Promise.resolve().then(() => navigator.clipboard.writeText(src.textContent)).then(() => ui.toast('Copiado'), () => ui.toast('No se pudo copiar: selecciona el texto y cópialo a mano.', { type: 'error' }));
      }
    });
    const pick = (id, patch) => { picks.set(id, Object.assign({}, picks.get(id), patch)); refresh(); };
    document.addEventListener('change', e => {
      const t = e.target;
      if (!F.inbox) return;
      if (t.matches('[data-msg-auto]')) F.inbox.setAuto(t.checked);
      else if (t.matches('[data-msg-cat-all]') && t.value) pick(t.dataset.msgCatAll, { categoryId: t.value });
      else if (t.matches('[data-msg-always]')) pick(t.dataset.msgAlways, { always: t.checked });
    });
    document.addEventListener('input', e => {
      if (!e.target.matches('[data-msg-bank]') || !F.inbox) return;
      bank = e.target.value.trim();
      const src = document.querySelector('[data-copy-src="body"]');
      if (src) src.textContent = T.request(F.cloud.config(), F.inbox.activeKey(), 'm_{system_time_ms}', '{lvjson=mensaje}', bank || 'Banco').body;
    });
  }

  F.inboxUI = { block, card, refresh, notifySaved, init };
})(typeof window !== 'undefined' ? (window.FIN = window.FIN || {}) : (globalThis.FIN = globalThis.FIN || {}));
