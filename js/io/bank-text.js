/* =========================================================================
 * io/bank-text.js — Convierte el texto de un SMS o notificación de banco o
 * billetera (Bancolombia, Nequi, Davivienda, Daviplata, Nu, tarjetas…) en un
 * movimiento sugerido. No envía nada a ningún lado: solo lee el texto que la
 * persona comparte, pega o recibe por un enlace de automatización.
 * Sin DOM: se puede probar en Node.
 * ========================================================================= */
(function (F) {
  'use strict';
  const U = F.utils;

  const INCOME = ['recibiste', 'te enviaron', 'te envio', 'te consignaron', 'te transfirieron', 'te llego', 'te abonaron', 'abono a tu', 'abono en tu', 'abono de nomina',
    'pago de nomina', 'consignacion', 'deposito', 'transferencia recibida', 'recepcion de transferencia', 'reembolso', 'devolucion', 'reintegro', 'ingreso'];
  const WITHDRAW = ['retiro', 'retiraste', 'sacaste'];
  const EXPENSE = ['compra', 'compraste', 'pagaste', 'pago', 'enviaste', 'transferiste', 'transferencia', 'debito', 'cargo', 'cobro', 'avance'];

  /** Monto en formato de SMS: $45.900,00 · $45,900.00 · COP 45.900 · 45900 */
  function parseSmsAmount(s) {
    s = String(s).replace(/\s/g, '');
    const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
    let int = s, dec = '';
    const decAt = Math.max(lastDot, lastComma);
    if (decAt >= 0 && /^\d{1,2}$/.test(s.slice(decAt + 1))) { int = s.slice(0, decAt); dec = s.slice(decAt + 1); }
    int = int.replace(/[.,]/g, '');
    if (!/^\d+$/.test(int)) return NaN;
    const n = Number(int + (dec ? '.' + dec : ''));
    return Number.isFinite(n) && n > 0 ? U.round2(n) : NaN;
  }

  const AMOUNT_RE = /(?:\$|cop|col\$|valor(?:\s+de)?|por)\s*:?\s*(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/i;
  const AMOUNT_LOOSE = /(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?)/;

  function findAmount(text) {
    const m = text.match(AMOUNT_RE) || text.match(AMOUNT_LOOSE);
    return m ? parseSmsAmount(m[1]) : NaN;
  }

  function findDate(text) {
    let m = text.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/);
    let iso = null;
    if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; iso = y + '-' + U.pad(m[2]) + '-' + U.pad(m[1]); }
    else if ((m = text.match(/\b(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})\b/))) iso = m[1] + '-' + U.pad(m[2]) + '-' + U.pad(m[3]);
    if (!iso || !U.isValidDate(iso) || iso > U.today() || iso < U.addDays(U.today(), -400)) return null;
    return iso;
  }

  const STOP = '(?=\\s+(?:el|a las|con|desde|por|en tu|en su|a tu|a su|hora|fecha|ref|referencia|aprobad[oa]|exitos[oa]|t\\.?\\s?cred|t\\.?\\s?deb|tarjeta|cta|cuenta|\\d{1,2}:\\d{2}|\\d{1,2}[\\/\\-]\\d{1,2})\\b|[.,;:]\\s|[.;]$|\\s*$|\\s+\\*)';
  function cleanName(s) {
    s = String(s || '').replace(/\s+/g, ' ').replace(/[*#]+\d*$/, '').trim().replace(/[.,;:]+$/, '');
    if (!s || /^\d+$/.test(s)) return '';
    if (s === s.toUpperCase() && s.length > 3) s = s.toLowerCase().replace(/\b\p{L}/gu, c => c.toUpperCase());
    return s.slice(0, 60);
  }
  function after(text, words) {
    for (const w of words) {
      const m = text.match(new RegExp('\\b' + w + '\\s+(.+?)' + STOP, 'i'));
      if (m) { const n = cleanName(m[1]); if (n) return n; }
    }
    return '';
  }

  /**
   * Analiza un texto. Devuelve null si no encuentra un monto.
   * { amount, type: 'expense'|'income'|'transfer', description, date, kind: 'withdrawal'|'card'|null, last4, words }
   */
  function parse(raw) {
    const text = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    const amount = findAmount(text);
    if (!Number.isFinite(amount)) return null;
    const n = U.normalizeText(text);
    const has = list => list.some(w => new RegExp('\\b' + w + '\\b').test(n));
    let type = 'expense', kind = null;
    if (has(INCOME) && !/\b(compra|compraste|pagaste)\b/.test(n)) type = 'income';
    else if (has(WITHDRAW)) { type = 'transfer'; kind = 'withdrawal'; }
    else if (!has(EXPENSE) && /\babono\b/.test(n)) type = 'income';
    if (/t\.?\s?cred|tarjeta de credito|\btc\b|credit/.test(n)) kind = kind || 'card';
    let description = '';
    if (type === 'income') description = after(text, ['de', 'desde']);
    else if (kind === 'withdrawal') description = 'Retiro de efectivo';
    else {
      description = after(text, ['en', 'a', 'para']);
      const sent = /\b(enviaste|transferiste)\b/.test(n);
      if (sent && description) description = 'Envío a ' + description;
    }
    const l4 = text.match(/(?:\*|x{2,}|terminad[ao] en\s?|final\s?)(\d{4})\b/i);
    return { amount, type, kind, description, date: findDate(text), last4: l4 ? l4[1] : null, words: n, raw: text };
  }

  /** Cuenta que mejor coincide con el texto (nombre del banco, últimos 4 dígitos, tarjeta). */
  function matchAccount(accounts, p) {
    if (!p) return null;
    let best = null, bestScore = 0;
    for (const a of accounts) {
      if (a.archived) continue;
      const name = U.normalizeText(a.name + ' ' + (a.institution || '') + ' ' + (a.notes || ''));
      let s = 0;
      if (p.last4 && name.includes(p.last4)) s += 5;
      for (const w of name.split(/[^a-z0-9]+/)) if (w.length >= 4 && new RegExp('\\b' + w + '\\b').test(p.words)) s += 2;
      if (p.kind === 'card' && a.type === 'credit_card') s += 1;
      if (p.kind !== 'card' && a.type === 'credit_card' && p.type === 'expense') s -= 1;
      if (s > bestScore) { bestScore = s; best = a; }
    }
    return best;
  }

  /** Categoría usada antes con una descripción parecida (aprende de tu historial). */
  function guessCategory(transactions, p) {
    if (!p || !p.description || p.type === 'transfer') return '';
    const key = U.normalizeText(p.description).replace(/^envio a /, '').split(' ').filter(w => w.length > 2).slice(0, 2).join(' ');
    if (!key) return '';
    let found = null;
    for (const t of transactions) {
      if (t.type !== p.type || !t.categoryId || !t.description) continue;
      if (U.normalizeText(t.description).includes(key) && (!found || t.date > found.date)) found = t;
    }
    return found ? found.categoryId : '';
  }

  /** Preset para el formulario de movimiento. */
  function toPreset(St, raw) {
    const p = parse(raw);
    if (!p) return null;
    const accounts = St.all('accounts');
    const preset = { type: p.type, amount: p.amount, description: p.description, notes: p.raw.slice(0, 500) };
    if (p.date) preset.date = p.date;
    const acc = matchAccount(accounts, p);
    if (p.kind === 'withdrawal') {
      if (acc) preset.accountId = acc.id;
      const cash = accounts.find(a => !a.archived && a.type === 'cash');
      if (cash) preset.toAccountId = cash.id;
    } else if (acc) preset.accountId = acc.id;
    const cat = guessCategory(St.all('transactions'), p);
    if (cat) preset.categoryId = cat;
    return { preset, parsed: p };
  }

  F.bankText = { parse, parseSmsAmount, matchAccount, guessCategory, toPreset };
})(typeof window !== 'undefined' ? (window.FIN = window.FIN || {}) : (globalThis.FIN = globalThis.FIN || {}));
