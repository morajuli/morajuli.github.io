/* =========================================================================
 * io/statement.js — Lee extractos bancarios (texto extraído de un PDF) y los
 * convierte en movimientos sugeridos, con categoría, tipo y detección de
 * duplicados, más un informe del período.
 *
 * Funciona para formatos de tabla comunes en Colombia (Bancolombia, Nequi,
 * Daviplata, Nu, Davivienda…): cada fila empieza con una fecha y termina con el
 * valor y, a veces, el saldo. Si hay columna de saldo, el signo de cada
 * movimiento se deduce del cambio de saldo (lo más confiable).
 *
 * Sin DOM ni red: se prueba en Node. La lectura del PDF (pdf.js) vive en la UI.
 * ========================================================================= */
(function (F) {
  'use strict';
  const U = F.utils;
  const MONTHS = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };

  const DATE_DMY = /^\s*(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?(?=\s|$)/;
  const DATE_YMD = /^\s*(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})(?=\s|$)/;
  const DATE_TXT = /^\s*(\d{1,2})\s*(?:de\s+)?(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*\.?(?:\s+(?:de\s+)?(\d{4}))?(?=\s|$)/i;
  // Valor monetario: 1.234.567,89 · 1,234,567.89 · 45.900 · 120,50 · con $ y signo opcionales (antes o después del $)
  const AMOUNT_G = /(-\s?)?\$?\s?(-\s?)?(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+[.,]\d{2})(?!\d)(\s?-)?/g;
  const SKIP = /\b(saldo anterior|saldo inicial|saldo final|saldo actual|saldo a la fecha|nuevo saldo|cupo (?:total|disponible)|fecha de corte|fecha l[ií]mite)\b|^\s*(total|subtotal|totales)\b/i;
  const OPENING = /\b(saldo anterior|saldo inicial)\b/i;

  const INFLOW = /\b(abono|consignaci[oó]n|dep[oó]sito|recibiste|recibido|recibida|te envi[oó]|transferencia de|transf\.? de|traslado de|pago de n[oó]mina|n[oó]mina|salario|reembolso|devoluci[oó]n|reintegro|rendimientos?|intereses (?:ganados|ahorro|abonados)|pago recibido|reverso|recarga (?:desde|de)|recargaste|(?:transferencia|traslado|env[ií]o) (?:desde|recibid[oa]))\b/i;
  const CARD_PAYMENT = /\b(pago (?:tarjeta|tc|recibido|pse|gracias)|abono a (?:tarjeta|capital)|su pago|pago total|pago m[ií]nimo realizado)\b/i;
  const WITHDRAW = /\b(retiro|retiraste|avance en efectivo)\b/i;

  // Reglas de categoría por palabras clave (comercios y conceptos comunes en Colombia)
  const RULES = [
    [/\b(gmf|4\s?x\s?1000|4x1\.?000|gravamen|cuota (?:de )?manejo|comisi[oó]n|iva comisi|costo transacc|cobro por)\b/i, 'cat_comisiones'],
    [/\b(intereses? (?:corrientes?|de mora|mora|tarjeta|financ\w*)|inter[eé]s corriente)\b/i, 'cat_deudas'],
    [/\b(n[oó]mina|salario|sueldo)\b/i, 'cat_salario', 'income'],
    [/\b(rendimientos?|intereses (?:ganados|ahorro|abonados))\b/i, 'cat_rendimientos', 'income'],
    [/\b(netflix|spotify|disney|hbo|max\.com|prime video|amazon prime|youtube|apple\.com|icloud|google (?:one|storage|play)|chatgpt|openai|deezer|crunchyroll|paramount|smart ?fit|bodytech)\b/i, 'cat_suscripciones'],
    [/\b(rappi|ifood|didi food|domicilios|mcdonald|burger|kfc|frisby|crepes|el corral|juan valdez|starbucks|tostao|oma|uber ?eats|restaurante|pizza|sushi)\b/i, 'cat_restaurantes'],
    [/\b(exito|[eé]xito|carulla|jumbo|olimpica|ol[ií]mpica|d1|ara|isimo|makro|surtimax|mercado(?! ?(?:libre|pago))|supermercado|fruver|panader[ií]a|metro(?! de )|euro supermercados|colsubsidio merc)\b/i, 'cat_alimentacion'],
    [/\b(uber|didi|cabify|indriver|beat|transmilenio|tullave|tu llave|sitp|metro de medell[ií]n|civica|peaje|terpel|primax|biomax|esso|texaco|mobil|gasolina|parqueadero|parking)\b/i, 'cat_transporte'],
    [/\b(epm|enel|codensa|vanti|gas natural|acueducto|eaab|emcali|air-?e|afinia|celsia|essa|aseo)\b/i, 'cat_servicios'],
    [/\b(claro|movistar|tigo|wom|etb|une|virgin mobile)\b/i, 'cat_comunicaciones'],
    [/\b(droguer[ií]a|farmacia|cruz verde|farmatodo|locatel|pasteur|colsanitas|sura|compensar|eps|cl[ií]nica|laboratorio|odontolog)\b/i, 'cat_salud'],
    [/\b(cine colombia|cinemark|procinal|cinepolis|tuboleta|eticket|teatro|concierto)\b/i, 'cat_entretenimiento'],
    [/\b(falabella|zara|h&m|arturo calle|koaj|studio f|tennis|adidas|nike|bershka|pull ?& ?bear|totto)\b/i, 'cat_ropa'],
    [/\b(amazon|mercado ?libre|mercadolibre|temu|shein|aliexpress|alkosto|ktronix|homecenter|panamericana|tugo|ikea)\b/i, 'cat_compras'],
    [/\b(arriendo|arrendamiento|administraci[oó]n|inmobiliaria)\b/i, 'cat_vivienda'],
    [/\b(universidad|colegio|matr[ií]cula|icetex|platzi|coursera|udemy)\b/i, 'cat_educacion'],
    [/\b(avianca|latam|wingo|jetsmart|booking|airbnb|despegar|hotel)\b/i, 'cat_viajes'],
    [/\b(dian|impuesto|predial|veh[ií]cular|simit)\b/i, 'cat_impuestos']
  ];

  function parseDate(line, ctx) {
    let m, d, mo, y;
    if ((m = line.match(DATE_YMD))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = line.match(DATE_DMY))) { d = +m[1]; mo = +m[2]; y = m[3] ? +(m[3].length === 2 ? '20' + m[3] : m[3]) : null; }
    else if ((m = line.match(DATE_TXT))) { d = +m[1]; mo = MONTHS[m[2].toLowerCase().slice(0, 3)]; y = m[3] ? +m[3] : null; }
    else return null;
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
    if (!y) { y = ctx.endYear; if (mo > ctx.endMonth) y -= 1; }
    const iso = y + '-' + U.pad(mo) + '-' + U.pad(d);
    return U.isValidDate(iso) ? { iso, len: m[0].length } : null;
  }

  function amounts(text) {
    const out = [];
    AMOUNT_G.lastIndex = 0;
    let m;
    while ((m = AMOUNT_G.exec(text))) {
      const v = F.bankText.parseSmsAmount(m[3]);
      if (!Number.isFinite(v)) continue;
      out.push({ value: v, negative: !!(m[1] || m[2] || m[4]), index: m.index, raw: m[0] });
    }
    return out;
  }

  /** Fecha final del extracto: la fecha completa más reciente del texto que no sea futura. */
  function periodEnd(lines) {
    let best = null;
    const re = /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})\b|\b(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})\b|\b(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s+(?:de\s+)?(\d{4})\b/gi;
    for (const l of lines) {
      let m; re.lastIndex = 0;
      while ((m = re.exec(l))) {
        let iso;
        if (m[3]) iso = m[3] + '-' + U.pad(m[2]) + '-' + U.pad(m[1]);
        else if (m[4]) iso = m[4] + '-' + U.pad(m[5]) + '-' + U.pad(m[6]);
        else iso = m[9] + '-' + U.pad(MONTHS[m[8].toLowerCase().slice(0, 3)]) + '-' + U.pad(m[7]);
        if (U.isValidDate(iso) && iso <= U.today() && (!best || iso > best)) best = iso;
      }
    }
    return best || U.today();
  }

  function cleanDesc(s) {
    s = String(s || '').replace(/\$/g, ' ').replace(/\b\d{6,}\b/g, ' ').replace(/\s{2,}/g, ' ').replace(/^[\s\-–|:]+|[\s\-–|:]+$/g, '').trim();
    if (s && s === s.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{3}/.test(s)) s = s.toLowerCase().replace(/(^|[\s(\/.-])(\p{L})/gu, (a, b, c) => b + c.toUpperCase());
    // Prefijos del banco que no aportan ("Compra en", "Pago PSE"…) y preposiciones en minúscula
    s = s.replace(/^(compra(?:s)?(?: con tarjeta)?(?: en)?|pago (?:en|pse|por pse)|cargo en|transacci[oó]n en|cobro en)\s+/i, '');
    s = s.replace(/(\s)(De|Del|La|Las|Los|El|En|Por|Y|A|Al|Con|Para)(?=\s)/g, (m, sp, w) => sp + w.toLowerCase());
    if (s) s = s.charAt(0).toUpperCase() + s.slice(1);
    return s.slice(0, 120);
  }

  /**
   * Convierte las líneas de texto del extracto en filas.
   * opts: { creditCard: boolean }  (en tarjetas, los cargos positivos son compras)
   * Devuelve { rows, period: {from, to}, opening, signMethod }
   */
  function parseLines(lines, opts) {
    opts = opts || {};
    lines = (lines || []).map(l => String(l).replace(/\s+/g, ' ').trim()).filter(Boolean);
    const end = periodEnd(lines);
    const ctx = { endYear: +end.slice(0, 4), endMonth: +end.slice(5, 7) };
    const rows = [];
    let opening = null;
    for (const line of lines) {
      if (OPENING.test(line)) { const a = amounts(line); if (a.length) opening = a[a.length - 1].negative ? -a[a.length - 1].value : a[a.length - 1].value; continue; }
      const d = parseDate(line, ctx);
      if (!d) {
        // Continuación de la descripción de la fila anterior (línea sin fecha ni valores)
        const last = rows[rows.length - 1];
        if (last && !amounts(line).length && line.length < 60 && !SKIP.test(line) && last.description.length < 80) last.description = cleanDesc(last.description + ' ' + line);
        continue;
      }
      let rest = line.slice(d.len);
      // Algunos extractos traen una segunda fecha (de transacción / de aplicación): se omite
      const d2 = parseDate(rest, ctx);
      if (d2) rest = rest.slice(d2.len);
      if (SKIP.test(rest)) continue;
      const am = amounts(rest);
      if (!am.length) continue;
      const amount = am.length >= 2 ? am[am.length - 2] : am[0];
      const balance = am.length >= 2 ? am[am.length - 1] : null;
      const desc = cleanDesc(rest.slice(0, am[0].index));
      if (!desc && !amount.value) continue;
      rows.push({ date: d.iso, description: desc || 'Movimiento', amount: amount.value, explicitNegative: amount.negative,
        balance: balance ? (balance.negative ? -balance.value : balance.value) : null, raw: line });
    }

    // ---- Dirección (entra / sale) ----
    const close = (a, b) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.001);
    const consistency = list => {
      let ok = 0, prev = opening;
      for (const r of list) { if (r.balance !== null && prev !== null && (close(r.balance - prev, r.amount) || close(prev - r.balance, r.amount))) ok++; if (r.balance !== null) prev = r.balance; }
      return ok;
    };
    const withBal = rows.filter(r => r.balance !== null).length;
    let signMethod = 'keywords';
    if (withBal >= Math.max(2, rows.length * 0.6)) {
      const asc = consistency(rows), desc = consistency(rows.slice().reverse());
      const order = desc > asc ? rows.slice().reverse() : rows;
      let prev = opening;
      for (const r of order) {
        if (r.balance !== null && prev !== null) {
          if (close(r.balance - prev, r.amount)) r.direction = 'in';
          else if (close(prev - r.balance, r.amount)) r.direction = 'out';
        }
        if (r.balance !== null) prev = r.balance;
      }
      if (Math.max(asc, desc) >= Math.max(1, withBal * 0.5)) signMethod = 'balance';
    }
    for (const r of rows) {
      if (r.direction) continue;
      if (r.explicitNegative) r.direction = opts.creditCard ? 'in' : 'out';
      else if (opts.creditCard) r.direction = CARD_PAYMENT.test(r.description) || INFLOW.test(r.description) ? 'in' : 'out';
      else r.direction = INFLOW.test(r.description) ? 'in' : 'out';
    }
    const dates = rows.map(r => r.date).sort();
    return { rows, period: { from: dates[0] || null, to: dates[dates.length - 1] || null }, opening, signMethod };
  }

  function ruleCategory(desc, type) {
    for (const [re, cat, kind] of RULES) if (re.test(desc) && (!kind || kind === type)) return cat;
    return '';
  }

  /**
   * Sugiere tipo, categoría, transferencias y duplicados para cada fila.
   * account: cuenta destino del extracto. Devuelve filas listas para revisar.
   */
  function classify(St, parsed, account) {
    const accounts = St.all('accounts').filter(a => !a.archived);
    const txs = St.all('transactions');
    const existing = new Set(txs.filter(t => t.accountId === account.id || t.toAccountId === account.id).map(t => t.date + '|' + U.round2(t.amount)));
    const cash = accounts.find(a => a.type === 'cash');
    const isCard = account.type === 'credit_card';
    return parsed.rows.map((r, i) => {
      const n = U.normalizeText(r.description);
      let type = r.direction === 'in' ? 'income' : 'expense', toAccountId = '', fromAccountId = '', note = '';
      // Retiro en cajero → transferencia a Efectivo
      if (!isCard && r.direction === 'out' && WITHDRAW.test(n) && cash && cash.id !== account.id) { type = 'transfer'; toAccountId = cash.id; note = 'Retiro a efectivo'; }
      // Pago de la tarjeta (en extracto de tarjeta): viene de otra cuenta tuya
      if (isCard && r.direction === 'in' && CARD_PAYMENT.test(r.description)) { type = 'transfer'; note = 'Pago de la tarjeta'; }
      // Transferencia entre tus propias cuentas (menciona otra cuenta por nombre)
      if (type !== 'transfer' && /\b(transf|transferencia|traslado|env[ií]o|enviaste|recibiste|recarga|recargaste|pse)\b/.test(n)) {
        const other = accounts.find(a => a.id !== account.id && U.normalizeText(a.name).split(/\s+/).some(w => w.length >= 3 && new RegExp('\\b' + w + '\\b').test(n)));
        if (other) { type = 'transfer'; if (r.direction === 'out') toAccountId = other.id; else fromAccountId = other.id; note = 'Entre tus cuentas'; }
      }
      let categoryId = '';
      if (type === 'income' || type === 'expense') {
        const rule = F.categorize.findRule(St, type, r.description, false);
        categoryId = (rule && rule.categoryId) || F.bankText.guessCategory(txs, { description: r.description, type }) || ruleCategory(n, type) || (type === 'income' ? 'cat_otros_ing' : 'cat_otros');
        if (!St.get('categories', categoryId)) categoryId = type === 'income' ? 'cat_otros_ing' : 'cat_otros';
      }
      const duplicate = existing.has(r.date + '|' + U.round2(r.amount));
      const needsSource = type === 'transfer' && r.direction === 'in' && !fromAccountId;
      return { i, date: r.date, description: r.description, amount: r.amount, direction: r.direction, type, categoryId, toAccountId, fromAccountId, note, duplicate,
        include: !duplicate && !needsSource && r.amount > 0 && r.date <= U.today(), needsSource, balance: r.balance };
    });
  }

  /** Movimiento a guardar a partir de una fila revisada. */
  function toTransaction(row, account) {
    const base = { date: row.date, amount: U.roundToCurrency(row.amount, account.currency), description: row.description, notes: 'Importado de extracto', tags: ['extracto'] };
    if (row.type === 'transfer') {
      if (row.direction === 'out') return Object.assign(base, { type: 'transfer', accountId: account.id, toAccountId: row.toAccountId });
      return Object.assign(base, { type: 'transfer', accountId: row.fromAccountId, toAccountId: account.id });
    }
    return Object.assign(base, { type: row.type, accountId: account.id, categoryId: row.categoryId });
  }

  /** Informe del extracto: totales, categorías, comercios, comisiones, suscripciones y hallazgos. */
  function report(St, rows) {
    const inc = rows.filter(r => r.type === 'income'), exp = rows.filter(r => r.type === 'expense');
    const sum = l => U.round2(U.sum(l, r => r.amount));
    const byCat = new Map(), byMerchant = new Map();
    for (const r of exp) {
      byCat.set(r.categoryId, (byCat.get(r.categoryId) || 0) + r.amount);
      const key = U.normalizeText(r.description).replace(/[^a-z0-9ñ ]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !/^(compra|pago|pse|en|de|por|transaccion|debito|tarjeta|cr|db)$/.test(w)).slice(0, 2).join(' ') || r.description;
      const m = byMerchant.get(key) || { name: r.description, count: 0, total: 0 };
      m.count++; m.total += r.amount; byMerchant.set(key, m);
    }
    const totalExp = sum(exp);
    const categories = [...byCat.entries()].map(([id, amt]) => { const c = St.get('categories', id); return { id, name: c ? c.name : 'Otros', color: c ? c.color : '#8b93a0', amount: U.round2(amt), share: totalExp ? amt / totalExp * 100 : 0 }; }).sort((a, b) => b.amount - a.amount);
    const merchants = [...byMerchant.values()].map(m => Object.assign(m, { total: U.round2(m.total) })).sort((a, b) => b.total - a.total).slice(0, 8);
    const fees = sum(exp.filter(r => r.categoryId === 'cat_comisiones' || r.categoryId === 'cat_deudas'));
    const subs = exp.filter(r => r.categoryId === 'cat_suscripciones');
    const dates = rows.map(r => r.date).sort();
    const days = dates.length ? Math.max(1, U.daysBetween(dates[0], dates[dates.length - 1]) + 1) : 0;
    const biggest = exp.slice().sort((a, b) => b.amount - a.amount)[0] || null;
    const small = exp.filter(r => r.amount <= (U.getBaseCurrency() === 'COP' ? 25000 : 10));
    const findings = [];
    if (fees > 0) findings.push({ level: 'warn', icon: 'receipt', title: 'Pagaste ' + U.money(fees) + ' en comisiones, 4x1000 e intereses', text: 'Es dinero que no compra nada. Revisa si tu cuenta tiene exención del 4x1000 (una cuenta marcada ante el banco) y si puedes cambiar a una cuenta o tarjeta sin cuota de manejo.' });
    if (subs.length) findings.push({ level: 'tip', icon: 'repeat', title: subs.length + ' cobro(s) de suscripciones: ' + U.money(sum(subs)), text: 'Confirma que usas cada una. Regístralas como recurrentes para verlas en el calendario y en el margen del mes.' });
    if (merchants[0] && totalExp && merchants[0].total / totalExp > 0.2) findings.push({ level: 'tip', icon: 'pie', title: U.cap(merchants[0].name) + ' concentra el ' + U.pct(merchants[0].total / totalExp * 100, 0) + ' del gasto', text: merchants[0].count + ' compra(s) por ' + U.money(merchants[0].total) + ' en el período.' });
    if (small.length >= 8) findings.push({ level: 'tip', icon: 'coins', title: small.length + ' gastos pequeños suman ' + U.money(sum(small)), text: 'Los gastos hormiga pasan desapercibidos. Recortar la mitad equivale a ' + U.money(sum(small) / 2 * (30 / Math.max(days, 1)) * 12) + ' al año.' });
    if (sum(inc) && totalExp > sum(inc)) findings.push({ level: 'alert', icon: 'alert', title: 'Salió más dinero del que entró', text: 'En este extracto los gastos superan los ingresos por ' + U.money(totalExp - sum(inc)) + '.' });
    return {
      count: rows.length, from: dates[0] || null, to: dates[dates.length - 1] || null, days,
      income: sum(inc), expense: totalExp, transfers: sum(rows.filter(r => r.type === 'transfer')), net: U.round2(sum(inc) - totalExp),
      dailyExpense: days ? U.round2(totalExp / days) : 0, categories, merchants, fees, subscriptions: subs.length, biggest, findings
    };
  }

  /** Agrupa los fragmentos de texto de una página de pdf.js en líneas (por coordenada vertical). */
  function itemsToLines(items) {
    const rows = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5];
      let row = rows.find(r => Math.abs(r.y - y) <= 2.5);
      if (!row) { row = { y, parts: [] }; rows.push(row); }
      row.parts.push({ x, s: it.str, w: it.width || 0 });
    }
    rows.sort((a, b) => b.y - a.y);
    return rows.map(r => { r.parts.sort((a, b) => a.x - b.x); let out = '', lastEnd = null; for (const p of r.parts) { if (lastEnd !== null) out += p.x - lastEnd > 6 ? '  ' : ' '; out += p.s; lastEnd = p.x + p.w; } return out; });
  }

  F.statement = { parseLines, classify, toTransaction, report, itemsToLines, ruleCategory };
})(typeof window !== 'undefined' ? (window.FIN = window.FIN || {}) : (globalThis.FIN = globalThis.FIN || {}));
