/* =========================================================================
 * io/categorize.js — Qué categoría le toca a un comercio.
 *
 * Orden: regla guardada por la persona → historial del mismo comercio →
 * palabras clave (RULES de io/statement.js, la misma lista de los extractos).
 * Si nada es claro no se adivina: queda sin categoría y se revisa.
 * "Otros" nunca se asigna sola ni se usa para aprender.
 *
 * Cada regla es un registro de la colección «settings» con id propio, aparte de
 * la configuración ('main'). Así se sincroniza y se respalda sin cambiar la base
 * de datos, y dos dispositivos que crean reglas distintas no se pisan.
 *   { id: 'rule:tipo:clave', kind: 'categoryRule', type, key, name, categoryId, person }
 * Sin DOM: se prueba en Node.
 * ========================================================================= */
(function (F) {
  'use strict';
  const U = F.utils, S = F.schema;
  const isOther = id => id === S.FALLBACK_EXPENSE_CATEGORY || id === S.FALLBACK_INCOME_CATEGORY;
  // Palabras que solas no identifican un comercio: "Tienda" no es "Tienda Don Jose".
  const GENERIC = new Set('el la los las de del en y a almacen almacenes bar cafe cafeteria comercio compra drogueria farmacia hotel mercado minimercado movimiento nomina pago panaderia restaurante super supermercado tienda transferencia'.split(' '));

  /** Clave de un comercio o persona: sin tildes, signos ni prefijos ("Envío a Ana Ruiz" → "ana ruiz"). */
  function merchantKey(s) {
    return U.normalizeText(s).split(/[^a-z0-9]+/).filter(Boolean).join(' ').replace(/^(envio a|compra en|pago en|pago pse) /, '').slice(0, 80);
  }
  const startsWith = (a, b) => a === b || a.startsWith(b + ' ');
  function sameMerchant(a, b) {
    if (a.length < 2 || b.length < 2) return false;
    if (a === b) return true;
    const [long, short] = a.length > b.length ? [a, b] : [b, a];
    return short.length >= 3 && startsWith(long, short) && !short.split(' ').every(w => GENERIC.has(w));
  }

  // ================= Reglas de la persona =================
  const ruleId = (type, key) => 'rule:' + type + ':' + key;
  const isRule = r => !!r && r.kind === 'categoryRule';
  function rules(St) { return St.all('settings').filter(isRule).sort((a, b) => a.name.localeCompare(b.name)); }
  /** Una regla de persona exige el nombre exacto; una de comercio cubre sus sucursales ("Exito" → "Exito Calle 80"). */
  function ruleMatches(rule, type, key, person) {
    return rule.type === type && !!key && (rule.person || person ? rule.key === key : startsWith(key, rule.key));
  }
  function usable(St, categoryId, type) {
    const c = St.get('categories', categoryId);
    return !!c && !c.archived && c.kind === type && !isOther(c.id);
  }
  function findRule(St, type, description, person) {
    const key = merchantKey(description);
    return rules(St).filter(r => ruleMatches(r, type, key, person) && usable(St, r.categoryId, type)).sort((a, b) => b.key.length - a.key.length)[0] || null;
  }
  /** Crea o cambia una regla. oldId: la que se está editando. Devuelve { rule, prev }. */
  async function saveRule(St, data, oldId) {
    const key = merchantKey(data.name), id = ruleId(data.type, key), prev = St.get('settings', id) || null, now = new Date().toISOString();
    const rule = { id, kind: 'categoryRule', type: data.type, key, name: String(data.name || '').replace(/^env[ií]o a\s+/i, '').trim(), categoryId: data.categoryId, person: !!data.person,
      createdAt: (prev && prev.createdAt) || now, updatedAt: now };
    const v = S.validateCategoryRule(rule, St.ctx());
    if (!v.ok) throw new F.ValidationError(v.errors);
    if (oldId && oldId !== id && prev) throw new F.ValidationError({ name: 'Ya hay una regla para ese nombre.' });
    await St.applyOps([{ store: 'settings', put: [rule], del: oldId && oldId !== id ? [oldId] : [] }]);
    return { rule, prev };
  }
  function removeRule(St, id) { return St.applyOps([{ store: 'settings', del: [id] }]); }
  /** Movimientos anteriores de ese comercio que siguen en "Otros". */
  function pastInOthers(St, rule) {
    return St.all('transactions').filter(t => t.type === rule.type && isOther(t.categoryId) && ruleMatches(rule, t.type, merchantKey(t.description), false)).sort((a, b) => (a.date < b.date ? 1 : -1));
  }
  /** Cambia solo los movimientos indicados que todavía estén en "Otros". Devuelve cómo estaban. */
  async function applyToPast(St, rule, ids) {
    const before = ids.map(id => St.get('transactions', id)).filter(t => t && isOther(t.categoryId)).map(t => U.deepClone(t)), now = new Date().toISOString();
    if (before.length) await St.applyOps([{ store: 'transactions', put: before.map(t => Object.assign({}, t, { categoryId: rule.categoryId, subcategory: '', updatedAt: now })) }]);
    return before;
  }

  // ================= Historial =================
  /** Categorías usadas con el mismo comercio, de la más a la menos usada. */
  function history(St, type, description) {
    const key = merchantKey(description), found = new Map();
    for (const t of St.all('transactions')) {
      if (t.type !== type || !t.description || !usable(St, t.categoryId, type) || !sameMerchant(key, merchantKey(t.description))) continue;
      const h = found.get(t.categoryId) || { categoryId: t.categoryId, count: 0, last: '' };
      h.count++; if (t.date > h.last) h.last = t.date;
      found.set(t.categoryId, h);
    }
    return [...found.values()].sort((a, b) => b.count - a.count || (a.last < b.last ? 1 : -1));
  }

  /**
   * p: { description, type, person }
   * → { categoryId (segura, o ''), suggestion (para revisar, o ''), source: 'rule'|'history'|'keywords'|'', reason }
   */
  function resolve(St, p) {
    const none = (reason, suggestion) => ({ categoryId: '', suggestion: suggestion || '', source: '', reason });
    if (!p || (p.type !== 'income' && p.type !== 'expense')) return none('');
    if (merchantKey(p.description).length < 2) return none('No sé qué categoría usar.');
    const sure = (categoryId, source) => ({ categoryId, suggestion: categoryId, source, reason: '' });
    const rule = findRule(St, p.type, p.description, p.person);
    if (rule) return sure(rule.categoryId, 'rule');
    const h = history(St, p.type, p.description);
    if (p.person) return none('Es un envío a una persona.', h.length ? h[0].categoryId : '');
    if (h.length > 1) return none('Has usado varias categorías con este comercio.', h[0].categoryId);
    if (h.length) return sure(h[0].categoryId, 'history');
    const byWord = F.statement.ruleCategory(U.normalizeText(p.description), p.type);
    return usable(St, byWord, p.type) ? sure(byWord, 'keywords') : none('No sé qué categoría usar.');
  }

  F.categorize = { isOther, isRule, merchantKey, sameMerchant, rules, findRule, saveRule, removeRule, pastInOthers, applyToPast, history, resolve };
})(typeof window !== 'undefined' ? (window.FIN = window.FIN || {}) : (globalThis.FIN = globalThis.FIN || {}));
