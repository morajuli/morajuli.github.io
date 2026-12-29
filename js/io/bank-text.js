/* =========================================================================
 * io/bank-text.js — Convierte el texto de un SMS o notificación de banco o
 * billetera (Bancolombia, Nequi, Davivienda, Daviplata, Nu, tarjetas…) en un
 * movimiento sugerido y decide qué hacer con él (ignorar, guardar o revisar).
 * Este archivo no envía nada: el texto llega porque la persona lo comparte o lo
 * pega, o desde su bandeja en Firestore (storage/inbox.js).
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

  const MONEY_RE = /(?:\$|\bcop\b)\s*:?\s*(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/i;
  const AMOUNT_RE = /(?:\$|cop|col\$|valor(?:\s+de)?|por)\s*:?\s*(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/i;
  const AMOUNT_LOOSE = /(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?)/;

  function findAmount(text) {
    const m = text.match(MONEY_RE) || text.match(AMOUNT_RE) || text.match(AMOUNT_LOOSE);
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

  const STOP = '(?=\\s+(?:el|a las|con|desde|por|en tu|en su|a tu|a su|hora|fecha|ref|referencia|fue|ha sido|no fue|rechazad[oa]|declinad[oa]|aprobad[oa]|exitos[oa]|t\\.?\\s?cred|t\\.?\\s?deb|tarjeta|cta|cuenta|\\d{1,2}:\\d{2}|\\d{1,2}[\\/\\-]\\d{1,2})\\b|[.,;:]\\s|[.;]$|\\s*$|\\s+\\*)';
  function cleanName(s) {
    s = String(s || '').replace(/["“”]/g, '').replace(/\s+/g, ' ').replace(/[*#]+\d*$/, '').trim().replace(/[.,;:]+$/, '');
    if (!s || /^\d+$/.test(s) || /^(tu|su|tus|sus|la|el|un|una)$/i.test(s)) return '';
    if (s === s.toUpperCase() && s.length > 3) s = s.toLowerCase().replace(/\b\p{L}/gu, c => c.toUpperCase());
    return s.slice(0, 60);
  }
  function after(text, words) {
    for (const w of words) {
      const m = text.match(new RegExp('\\b' + w + '\\s+(?!(?:tu|su|tus|sus)\\b)(.+?)' + STOP, 'i'));
      if (m) { const n = cleanName(m[1]); if (n) return n; }
    }
    return '';
  }

  /** "Pagaste $X a tu tarjeta de crédito Nu": lo que se paga es la tarjeta, no un comercio. */
  const CARD_PAY = /\b(?:pag\w*|abon\w*)\b.*?\b(?:a|de)\s+(?:tu|su|la)\s+((?:tarjeta|cr[eé]dito|pr[eé]stamo)\b.*?)(?=\s+(?:por|el|con|desde|termina\w*|\$|\*)|[.,;:]\s|[.;]?\s*$|\s*\*)/i;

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
    else if (kind === 'card' && CARD_PAY.test(text)) description = 'Pago ' + cleanName(text.match(CARD_PAY)[1]).toLowerCase().replace(/ (\p{L}+)$/u, (_, w) => ' ' + U.cap(w));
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

  /** Categoría usada antes con una descripción parecida (aprende de tu historial, menos de "Otros"). Solo para extractos. */
  function guessCategory(transactions, p) {
    if (!p || !p.description || p.type === 'transfer') return '';
    const key = U.normalizeText(p.description).replace(/^envio a /, '').split(' ').filter(w => w.length > 2).slice(0, 2).join(' ');
    if (!key) return '';
    let found = null;
    for (const t of transactions) {
      if (t.type !== p.type || !t.categoryId || !t.description || F.categorize.isOther(t.categoryId)) continue;
      if (U.normalizeText(t.description).includes(key) && (!found || t.date > found.date)) found = t;
    }
    return found ? found.categoryId : '';
  }

  const BRANDS = /^(visa|mastercard|master|amex)$/;
  /**
   * ¿El dinero va a una persona? Todo envío o transferencia, y también "pagaste $X a FULANO":
   * no hay cómo distinguirlo de una persona, salvo que sea un comercio conocido (RULES).
   */
  function isPersonSend(p) {
    if (p.type !== 'expense') return false;
    if (/\b(envi(o|os|aste|ado|ada)|transf\w*|traslad\w*|consign\w*|giro|giraste)\b/.test(p.words)) return true;
    return !after(p.raw, ['en']) && !!after(p.raw, ['a']) && !F.statement.ruleCategory(U.normalizeText(p.description), 'expense');
  }

  /** Preset para el formulario de movimiento. `source` (quién envía) ayuda a sugerir la cuenta. */
  function toPreset(St, raw, source) {
    const p = parse(raw);
    if (!p) return null;
    const accounts = St.all('accounts');
    const preset = { type: p.type, amount: p.amount, description: maskNumbers(p.description), notes: maskNumbers(p.raw).slice(0, 500) };
    if (p.date) preset.date = p.date;
    const acc = matchAccount(accounts, source ? Object.assign({}, p, { words: U.normalizeText(source) + ' ' + p.words }) : p);
    if (p.kind === 'withdrawal') {
      if (acc) preset.accountId = acc.id;
      const cash = accounts.find(a => !a.archived && a.type === 'cash');
      if (cash) preset.toAccountId = cash.id;
    } else if (p.kind === 'card' && CARD_PAY.test(p.raw)) {
      // Pagar una tarjeta o un crédito no es un gasto: transferencia a la tarjeta o pago de la deuda.
      const mentions = x => wordsOf(x.name).some(w => w.length >= 2 && !/^\d+$/.test(w) && (!GENERIC.has(w) || BRANDS.test(w)) && wordsOf(p.raw).includes(w)) || (p.last4 && String(x.name + ' ' + (x.notes || '')).includes(p.last4));
      const cards = accounts.filter(a => !a.archived && a.type === 'credit_card' && mentions(a)), debts = St.all('debts').filter(d => !d.archived && d.direction === 'payable' && mentions(d));
      if (cards.length === 1 && !debts.length) { preset.type = 'transfer'; preset.toAccountId = cards[0].id; }
      else if (debts.length === 1 && !cards.length) { preset.type = 'debt_payment'; preset.debtId = debts[0].id; }
    } else if (acc) preset.accountId = acc.id;
    const category = F.categorize.resolve(St, { description: preset.description, type: preset.type, person: isPersonSend(p) });
    if (category.suggestion) preset.categoryId = category.suggestion;
    return { preset, parsed: p, category };
  }

  // ================= Privacidad =================
  /** Oculta cuentas, tarjetas y teléfonos: deja los últimos 4 dígitos. No toca valores ni fechas. */
  function maskNumbers(s) {
    return String(s || '').replace(/(?:\$|\bcop\b)\s*:?\s*\d[\d.,]*|\b(?:por|valor(?:\s+de)?)\s*:?\s*\d[\d.,]*|\d{4}-\d{2}-\d{2}|\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?(?!\d)|\d(?:[ -]?\d){4,}/gi,
      m => (/^\d(?:[ -]?\d){4,}$/.test(m) && !/^\d{4}-\d{2}-\d{2}$/.test(m) ? '*' + m.replace(/\D/g, '').slice(-4) : m));
  }

  // ================= Clasificación =================
  // Movimiento ya hecho. "compra por $X" sola no basta: también aparece en los mensajes con códigos.
  const DONE = /\b(compraste|pagaste|enviaste|transferiste|recibiste|retiraste|sacaste|abonaste|consignaste|realizaste|hiciste|te (enviaron|envio|consignaron|transfirieron|abonaron|llego)|(compra|pago|transferencia|transaccion|retiro|consignacion|abono|avance)( \w+)? (fue |ha sido )?(aprobad|exitos|realizad|efectuad|recibid)\w*|le informa (una? )?(compra|pago|retiro|transferencia|abono|consignacion|recepcion|avance)|se realizo)\b/;
  const REJECTED = /\b(rechaz(ad[oa]s?|o|amos)|declin(ad[oa]s?|o)|deneg(ad[oa]s?|o)|negad[oa]|fallid[oa]|no (fue |ha sido |pudo ser )?(aprobad|autorizad|exitos|procesad|realizad)\w*|no se pudo)\b/;
  const CODE = /\botp\b|\b(codigo|clave|token|pin)\b[^.$]{0,40}?\b\d{4,8}\b|\b\d{4,8}\b[^.$]{0,30}\b(codigo|clave|token)\b/;
  const PREAPPROVED = /\bpre-? ?aprobad\w*/;
  const PROMO = /\b(aprovecha|promocion\w*|oferta\w*|descuento\w*|sorteo|participa|solicita(lo|la)?|gana(te)?|beneficio exclusivo|te prestamos|aumenta tu cupo)\b/;
  const BILL = /\b(vence|vencimiento|fecha limite|pago minimo|recuerda|recordatorio|tu factura|su factura|factura (lista|disponible|generada)|paga antes|pague antes|proximo pago|extracto)\b/;
  const FOREIGN = /\b(usd|eur|dolar(es)?|euros?)\b|us\$|u\$s|€/;
  const DEBT_WORDS = /\b(tarjeta de credito|t\.? ?cred\w*|\btc\b|credito|prestamo|cuotas?|deuda|obligacion|cartera|avance)\b/;
  const REVERSAL = /\b(reversad\w*|reverso|anulad\w*|devolucion|reembolso|reintegro)\b/;
  const UNCERTAIN = /\?|\b(pendiente|en proceso|programad\w*|intento|intentaron|autoriza|confirma)\b/;
  const OWN_TRANSFER = /\b(entre tus cuentas|a tu (cuenta|bolsillo)|bolsillo|tu ahorro)\b/;
  const GENERIC = new Set(('cuenta cuentas ahorro ahorros corriente banco bancos tarjeta debito credito visa mastercard master amex efectivo nomina personal principal digital billetera ' +
    'de del la el los las mi mis en y a para con cop usd eur bolsillo reserva gastos casa familia pareja viaje viajes').split(' '));

  /** Fecha (AAAA-MM-DD) en hora de Colombia, que no tiene horario de verano (UTC−5). */
  function colombiaDate(ms) { return new Date(ms - 5 * 3600000).toISOString().slice(0, 10); }

  const wordsOf = s => U.normalizeText(s).split(/[^a-z0-9ñ]+/).filter(Boolean);
  const accountDigits = a => String(a.name + ' ' + (a.institution || '') + ' ' + (a.notes || '')).match(/(?<!\d)\d{4}(?!\d)/g) || [];
  const accountWords = a => wordsOf(a.name + ' ' + (a.institution || '')).filter(w => w.length >= 2 && !/^\d+$/.test(w) && !GENERIC.has(w));

  /**
   * Cuenta única y segura para registrar sola. Más estricta que matchAccount, que solo sugiere.
   * Devuelve { account } o { reason }.
   */
  function identifyAccount(accounts, text, source) {
    const active = accounts.filter(a => !a.archived);
    const said = new Set(wordsOf(source + ' ' + text));
    const named = active.filter(a => accountWords(a).some(w => said.has(w)));
    const digits = [...new Set([...text.matchAll(/(?:\*+\s?|x{2,}|terminad[ao] en\s+|final\s+)(\d{4})(?!\d)/gi)].map(m => m[1]))];
    if (digits.length > 1) return { reason: 'Menciona varias cuentas.' };
    let account = null;
    if (digits.length) {
      const hits = active.filter(a => accountDigits(a).includes(digits[0]));
      if (!hits.length) return { reason: 'No conozco la cuenta *' + digits[0] + '. Agrega esos 4 dígitos al nombre o las notas de tu cuenta.' };
      if (hits.length > 1) return { reason: 'Hay más de una cuenta con *' + digits[0] + '.' };
      account = hits[0];
      const own = new Set(accountWords(account));
      if (named.some(a => a !== account && accountWords(a).some(w => said.has(w) && !own.has(w)))) return { reason: 'Menciona otra de tus cuentas.' };
    } else {
      if (!named.length) return { reason: 'No sé de qué cuenta es.' };
      if (named.length > 1) return { reason: 'Puede ser de varias cuentas.' };
      account = named[0];
    }
    return { account };
  }

  /** Fecha del movimiento: la del texto o, si no trae, la de recepción. `doubt` si no son cercanas. */
  function resolveDate(text, received) {
    const full = /\b\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b|\b\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}\b/.test(text);
    let date = full ? findDate(text) : null;
    if (full && !date) return { date: received, doubt: true };
    if (!full) {
      const m = text.replace(/\b24\/7\b/g, '').match(/(?<![\d\/])(\d{1,2})\/(\d{1,2})(?![\d\/])/);
      if (!m) return { date: received, doubt: false };
      date = received.slice(0, 5) + U.pad(m[2]) + '-' + U.pad(m[1]);
      if (U.isValidDate(date) && date > received) date = (Number(received.slice(0, 4)) - 1) + date.slice(4);
      if (!U.isValidDate(date)) return { date: received, doubt: true };
    }
    return { date, doubt: Math.abs(U.daysBetween(date, received)) > 7 };
  }

  /**
   * Decide qué hacer con un mensaje. msg: { text, source, receivedAt (ms) }
   * → { action: 'ignore' | 'save' | 'review', reason, preset, tx (listo para guardar, o null),
   *     merchant, person, unclear (falta elegir la categoría), txWith(categoryId) }
   * Ante cualquier duda, 'review': es mejor preguntar que registrar mal.
   */
  function classify(St, msg) {
    const text = String((msg && msg.text) || '').replace(/\s+/g, ' ').trim(), source = String((msg && msg.source) || '');
    const n = U.normalizeText(text), done = DONE.test(n);
    const received = colombiaDate(msg && msg.receivedAt ? msg.receivedAt : Date.now());
    const ignore = reason => ({ action: 'ignore', reason, preset: null });
    // "Si no fue autorizada por ti, llama" acompaña compras reales: eso se revisa, no se ignora.
    const mixed = done && REJECTED.test(n) && /\bsi (no|la|el|esta|este|tu|usted)\b/.test(n);
    if (REJECTED.test(n) && !mixed) return ignore('Operación rechazada.');
    if (!done) {
      if (PREAPPROVED.test(n)) return ignore('Oferta preaprobada.');
      if (CODE.test(n)) return ignore('Código o clave.');
      if (PROMO.test(n)) return ignore('Publicidad.');
      if (BILL.test(n)) return ignore('Factura o recordatorio de pago.');
    }
    const r = toPreset(St, text, source);
    const when = resolveDate(text, received);
    const preset = r ? r.preset : { type: 'expense' };
    delete preset.notes;                 // el texto completo no se guarda con el movimiento
    preset.date = when.date;
    const id = identifyAccount(St.all('accounts'), text, source);
    /** Movimiento listo, o null si a la sugerencia le falta algo o la cuenta no es segura. */
    const ready = categoryId => {
      if (!id.account || preset.accountId !== id.account.id || id.account.currency !== U.getBaseCurrency()) return null;
      const cat = St.get('categories', categoryId), plain = preset.type === 'income' || preset.type === 'expense';
      const t = { type: preset.type, amount: preset.amount, date: preset.date, accountId: preset.accountId, toAccountId: preset.toAccountId || null, categoryId: plain ? categoryId || null : null,
        subcategory: '', description: preset.description || '', paymentMethod: '', tags: [], notes: '', person: 'personal', nature: preset.type === 'expense' ? (cat && cat.nature) || 'variable' : undefined, recurring: false, recurringId: null };
      return St.validate('transactions', t).ok ? t : null;
    };
    // sure = el valor y el tipo son claros: se puede ofrecer "Guardar" sin abrir el formulario.
    const choice = r ? r.category : { categoryId: '', suggestion: '' };
    const plain = preset.type === 'income' || preset.type === 'expense';
    const info = { merchant: (plain && preset.description) || '', person: !!r && isPersonSend(r.parsed), unclear: plain && !choice.categoryId };
    // Una sugerencia no basta para guardar: la categoría la confirma la persona.
    const review = (reason, sure) => Object.assign({ action: 'review', reason, preset, tx: sure ? ready(choice.categoryId) : null, txWith: c => (sure ? ready(c) : null) }, info);
    if (!r) return review('No encontré un valor.');
    const p = r.parsed;
    if (mixed || CODE.test(n) || PREAPPROVED.test(n) || PROMO.test(n) || BILL.test(n)) return review('Mezcla un movimiento con otra información.');
    if (FOREIGN.test(n)) return review('Está en otra moneda.');
    const values = text.match(/(?:\$|\bcop\b)\s*:?\s*\d[\d.,]*|(?<![\d.,])\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?(?!\d)/gi) || [];
    if (values.length > 1) return review('Menciona varios valores.');
    if (!MONEY_RE.test(text)) return review('El valor no es claro.');
    if (!done || UNCERTAIN.test(n)) return review('No confirma que el movimiento se hizo.');
    if (REVERSAL.test(n)) return review('Parece una devolución.');
    if (p.kind === 'withdrawal') return review('Es un retiro.', !when.doubt);
    if (p.kind === 'card' || DEBT_WORDS.test(n)) return review('Es de una tarjeta de crédito o una deuda.', !when.doubt && !!id.account && id.account.type === 'credit_card' && p.type === 'expense' && !/\b(pag\w*|abon\w*|avance)\b/.test(n));
    if (OWN_TRANSFER.test(n) && p.type !== 'income') return review('Parece una transferencia entre tus cuentas.');
    if (p.type !== 'income' && p.type !== 'expense') return review('No es un ingreso ni un gasto.');
    if (!id.account) return review(id.reason);
    preset.accountId = id.account.id;
    if (id.account.type === 'credit_card') return review('Es una compra a crédito.', !when.doubt && p.type === 'expense');
    if (id.account.currency !== U.getBaseCurrency()) return review('La cuenta está en otra moneda.');
    if (when.doubt) return review('La fecha del mensaje no es clara.');
    if (St.all('transactions').some(t => t.date === preset.date && t.amount === preset.amount && (t.accountId === id.account.id || t.toAccountId === id.account.id))) return review('Ya hay un movimiento igual ese día. Puede ser repetido.', true);
    if (!choice.categoryId) return review(choice.reason, true);
    const tx = ready(choice.categoryId);
    if (!tx) return review('Falta algún dato.');
    return Object.assign({ action: 'save', reason: '', preset, tx, txWith: ready }, info);
  }

  F.bankText = { parse, parseSmsAmount, matchAccount, guessCategory, toPreset, classify, maskNumbers, colombiaDate, identifyAccount, isPersonSend };
})(typeof window !== 'undefined' ? (window.FIN = window.FIN || {}) : (globalThis.FIN = globalThis.FIN || {}));
