/* =========================================================================
 * ui/views/rules.js — "Usar siempre para este comercio": guardar la regla,
 * ofrecer aplicarla a lo anterior y administrarla en Ajustes.
 * La lógica está en io/categorize.js.
 * ========================================================================= */
(function (F) {
  'use strict';
  const U = F.utils, S = F.schema, St = F.Store, ui = F.ui, vh = F.vh, Z = F.categorize;
  const esc = U.escapeHTML;
  const fail = e => ui.toast('No se pudo guardar: ' + e.message, { type: 'error' });
  const catName = id => (St.get('categories', id) || { name: 'categoría eliminada' }).name;

  /** Texto de la opción, o '' si no hay un nombre al cual asociar la regla. */
  function offer(merchant, person) {
    const name = String(merchant || '').replace(/^env[ií]o a\s+/i, '');
    return Z.merchantKey(merchant).length < 2 ? '' : 'Usar siempre para ' + (person ? 'esta persona' : 'este comercio') + ': ' + name;
  }

  /** Muestra los movimientos en "Otros" que coinciden y cambia solo los marcados. */
  function askPast(rule) {
    const list = Z.pastInOthers(St, rule);
    if (!list.length) return;
    const m = ui.modal({
      title: 'Movimientos anteriores en «Otros»',
      body: '<p>' + (list.length === 1 ? 'Hay 1 movimiento de' : 'Hay ' + list.length + ' movimientos de') + ' <b>' + esc(rule.name) + '</b> en «Otros». ¿Quieres pasarlos a <b>' + esc(catName(rule.categoryId)) + '</b>?</p><div class="past-list">' +
        list.map(t => '<label class="past-row"><input type="checkbox" checked value="' + esc(t.id) + '"><span>' + esc(t.description) + '<small class="muted">' + esc(U.dateLabel(t.date)) + ' · ' + esc((St.get('accounts', t.accountId) || {}).name || '') + '</small></span>' + ui.amt(t.amount, { currency: (St.get('accounts', t.accountId) || {}).currency }) + '</label>').join('') + '</div>',
      footer: '<button type="button" class="btn ghost" data-close>No cambiar</button><button type="button" class="btn primary" data-go></button>'
    });
    const go = m.el.querySelector('[data-go]'), picked = () => [...m.el.querySelectorAll('.past-row input:checked')].map(i => i.value);
    const count = () => { const n = picked().length; go.textContent = 'Cambiar ' + n; go.disabled = !n; };
    m.el.addEventListener('change', count); count();
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        const before = await Z.applyToPast(St, rule, picked());
        m.close();
        ui.toast(before.length === 1 ? '1 movimiento cambiado' : before.length + ' movimientos cambiados', { timeout: 9000, action: { label: 'Deshacer', fn: () => {
          // Solo se devuelve la categoría: si se editó algo más, se respeta.
          const put = before.map(b => ({ b, now: St.get('transactions', b.id) })).filter(x => x.now && x.now.categoryId === rule.categoryId)
            .map(x => Object.assign({}, x.now, { categoryId: x.b.categoryId, subcategory: x.b.subcategory || '', updatedAt: new Date().toISOString() }));
          if (put.length) St.applyOps([{ store: 'transactions', put }]).catch(fail);
        } } });
      } catch (e) { go.disabled = false; fail(e); }
    });
  }
  /** Guarda la regla y pregunta por los movimientos anteriores. */
  async function remember(data) {
    try {
      const { rule, prev } = await Z.saveRule(St, data);
      ui.toast('Regla guardada: ' + rule.name + ' → ' + catName(rule.categoryId), { action: { label: 'Deshacer', fn: () => {
        (prev ? St.applyOps([{ store: 'settings', put: [prev] }]) : Z.removeRule(St, rule.id)).catch(fail);
      } } });
      askPast(rule);
    } catch (e) { fail(e); }
  }

  // ============================ Ajustes ============================
  function card() {
    const list = Z.rules(St);
    return vh.card('Reglas de categorías', '<p class="muted small">Un comercio o una persona con regla siempre usa la misma categoría en los mensajes y extractos. Se crean al revisar un mensaje, con «Usar siempre».</p>' +
      (list.length ? '<ul class="rule-list">' + list.map(r => {
        const c = St.get('categories', r.categoryId);
        return '<li><i class="dot" style="background:' + esc((c && c.color) || '#888') + '"></i><span class="rule-name">' + esc(r.name) + '<small class="muted">' + esc(catName(r.categoryId)) + ' · ' + (r.type === 'income' ? 'ingreso' : 'gasto') + (r.person ? ' · persona' : '') + (c && c.archived ? ' · categoría archivada: no se aplica' : '') + '</small></span>' +
          '<button class="btn small ghost" data-rule-edit="' + esc(r.id) + '" aria-label="Editar la regla de ' + esc(r.name) + '">Editar</button><button class="btn small ghost" data-rule-del="' + esc(r.id) + '" aria-label="Borrar la regla de ' + esc(r.name) + '">Borrar</button></li>';
      }).join('') + '</ul>' : '<p>Aún no tienes reglas.</p>'), { icon: 'tag', cls: 'rules-card' });
  }
  function edit(rule) {
    const cats = St.all('categories').filter(c => c.kind === rule.type && (!c.archived || c.id === rule.categoryId) && !Z.isOther(c.id)).sort((a, b) => a.name.localeCompare(b.name));
    const m = ui.modal({
      title: 'Editar regla', size: 'small',
      body: '<form novalidate><label class="field" data-field="name"><span class="lbl">' + (rule.person ? 'Persona' : 'Comercio') + '</span><input name="name" maxlength="80" autocomplete="off" value="' + esc(rule.name) + '"><span class="hint">' +
        (rule.person ? 'Se aplica cuando el nombre es exactamente este.' : 'Se aplica cuando el nombre empieza así: «Exito» incluye «Exito Calle 80».') + '</span></label>' +
        '<label class="field" data-field="categoryId"><span class="lbl">Categoría</span><select name="categoryId">' + ui.options(cats.map(c => ({ value: c.id, label: c.name })), rule.categoryId) + '</select></label><div class="form-errors"></div></form>',
      footer: '<button type="button" class="btn ghost" data-close>Cancelar</button><button type="button" class="btn primary" data-go>Guardar</button>'
    });
    const form = m.el.querySelector('form');
    const save = async () => {
      try {
        const r = await Z.saveRule(St, { name: form.elements.name.value, categoryId: form.elements.categoryId.value, type: rule.type, person: rule.person }, rule.id);
        m.close(); ui.toast('Regla actualizada'); askPast(r.rule);
      } catch (e) { if (e.errors) ui.showErrors(form, e.errors); else fail(e); }
    };
    form.addEventListener('submit', e => { e.preventDefault(); save(); });
    m.el.querySelector('[data-go]').addEventListener('click', save);
  }
  function bind(el) {
    el.querySelectorAll('[data-rule-edit]').forEach(b => b.addEventListener('click', () => { const r = St.get('settings', b.dataset.ruleEdit); if (r) edit(r); }));
    el.querySelectorAll('[data-rule-del]').forEach(b => b.addEventListener('click', () => {
      const r = St.get('settings', b.dataset.ruleDel);
      if (r) Z.removeRule(St, r.id).then(() => ui.toast('Regla borrada', { action: { label: 'Deshacer', fn: () => St.applyOps([{ store: 'settings', put: [r] }]).catch(fail) } }), fail);
    }));
  }

  F.rulesUI = { offer, remember, askPast, card, bind };
})(typeof window !== 'undefined' ? (window.FIN = window.FIN || {}) : (globalThis.FIN = globalThis.FIN || {}));
