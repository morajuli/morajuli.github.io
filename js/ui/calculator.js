/* =========================================================================
 * ui/calculator.js — Minicalculadora integrada.
 * Abre como hoja inferior en el celular y diálogo en escritorio.
 *   F.calculator.open()                     → con el resultado puedes registrar un gasto o ingreso
 *   F.calculator.open({ value, onUse(v) })  → devuelve el resultado a un campo (formulario de movimiento)
 * Usa U.evalExpression (sin eval) y acepta teclado: números, + - * / % ( ) Enter, Retroceso y Esc.
 * ========================================================================= */
(function (F) {
  'use strict';
  const U = F.utils, ui = F.ui;
  const esc = U.escapeHTML;
  const KEYS = [
    ['C', 'clear', 'fn'], ['(', '(', 'fn'], [')', ')', 'fn'], ['÷', '÷', 'op'],
    ['7', '7'], ['8', '8'], ['9', '9'], ['×', '×', 'op'],
    ['4', '4'], ['5', '5'], ['6', '6'], ['−', '−', 'op'],
    ['1', '1'], ['2', '2'], ['3', '3'], ['+', '+', 'op'],
    ['%', '%', 'fn'], ['0', '0'], ['000', '000'], [',', ','],
  ];
  const HISTORY_MAX = 4;
  let history = [];

  /** Agrupa miles en cada número de la expresión para leerla mejor (12500+3 → 12.500+3). */
  function pretty(expr) {
    return expr.replace(/\d+(,\d*)?/g, m => { const [i, d] = m.split(','); return i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (d !== undefined ? ',' + d : ''); });
  }

  function open(opts) {
    opts = opts || {};
    let expr = opts.value ? String(Math.round(U.num(opts.value) * 100) / 100).replace('.', ',') : '';
    const forField = typeof opts.onUse === 'function';
    const m = ui.modal({
      title: 'Calculadora', size: 'small calc-sheet',
      body: '<div class="calc">' +
        '<div class="calc-screen" aria-live="polite"><div class="calc-hist" data-hist></div><div class="calc-expr" data-expr></div><div class="calc-res" data-res></div></div>' +
        '<div class="calc-keys">' + KEYS.map(([l, v, k]) => '<button type="button" class="ck ' + (k || '') + '" data-k="' + esc(v) + '" aria-label="' + esc(l === 'C' ? 'Borrar todo' : l) + '">' + esc(l) + '</button>').join('') +
        '<button type="button" class="ck fn" data-k="back" aria-label="Borrar">' + ui.icon('left') + '</button>' +
        '<button type="button" class="ck eq" data-k="=" aria-label="Igual">=</button></div></div>',
      footer: forField
        ? '<button type="button" class="btn ghost" data-close>Cancelar</button><button type="button" class="btn primary" data-use>Usar este valor</button>'
        : '<button type="button" class="btn" data-as="income">' + ui.icon('income') + 'Ingreso</button><button type="button" class="btn primary" data-as="expense">' + ui.icon('expense') + 'Registrar gasto</button>',
      noAutofocus: true
    });
    const el = m.el;
    const $expr = el.querySelector('[data-expr]'), $res = el.querySelector('[data-res]'), $hist = el.querySelector('[data-hist]');

    function result() { return expr ? U.evalExpression(expr) : NaN; }
    function paint() {
      $expr.textContent = expr ? pretty(expr) : '0';
      const v = result();
      const simple = expr && !U.isExpression(expr);
      const exact = Number.isFinite(v) ? U.plainNumber(v, Math.abs(v - Math.round(v)) > 0.001 ? 2 : 0) : '';
      $res.textContent = !expr || simple ? '' : Number.isFinite(v) ? '= ' + exact + (U.roundToCurrency(v) !== v ? '  (se registra ' + U.money(v) + ')' : '') : '…';
      $hist.innerHTML = history.map(h => '<button type="button" data-h="' + esc(h.expr) + '">' + esc(pretty(h.expr)) + ' = <b>' + esc(U.money(h.v)) + '</b></button>').join('');
      const ok = Number.isFinite(v) && v > 0;
      el.querySelectorAll('[data-use],[data-as]').forEach(b => { b.disabled = !ok; });
    }
    let justEvaluated = false;
    function press(k) {
      // Tras "=", un número o paréntesis empieza una cuenta nueva; un operador continúa con el resultado
      if (justEvaluated && (/^[0-9(]/.test(k) || k === ',')) expr = '';
      justEvaluated = false;
      const last = expr.slice(-1);
      if (k === 'clear') expr = '';
      else if (k === 'back') expr = expr.slice(0, -1);
      else if (k === '=') {
        const v = result();
        if (Number.isFinite(v) && U.isExpression(expr)) {
          history = [{ expr, v }].concat(history.filter(h => h.expr !== expr)).slice(0, HISTORY_MAX);
          expr = String(v).replace('.', ',');
          justEvaluated = true;
        }
      } else if ('+−×÷'.includes(k)) {
        if (!expr && k !== '−') return;
        expr = '+−×÷'.includes(last) ? expr.slice(0, -1) + k : expr + k;
      } else if (k === ',') {
        const lastNum = expr.split(/[+−×÷()%]/).pop();
        if (lastNum.includes(',')) return;
        expr += lastNum === '' ? '0,' : ',';
      } else expr += k;
      if (expr.length > 60) expr = expr.slice(0, 60);
      paint();
    }
    el.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => press(b.dataset.k)));
    $hist.addEventListener('click', e => { const b = e.target.closest('[data-h]'); if (b) { expr = b.dataset.h; paint(); } });
    const onKey = e => {
      if (!el.isConnected) { document.removeEventListener('keydown', onKey); return; }
      if (e.target.closest && e.target.closest('input,textarea,select')) return;
      const map = { '*': '×', 'x': '×', '/': '÷', '-': '−', '.': '000', 'Enter': '=', '=': '=', 'Backspace': 'back', 'Delete': 'clear' };
      let k = map[e.key] || e.key;
      if (e.key === '.') return;                               // el punto no se usa: los miles se agrupan solos
      if (/^[0-9+%(),]$/.test(k) || ['×', '÷', '−', '=', 'back', 'clear'].includes(k)) { e.preventDefault(); press(k); }
    };
    document.addEventListener('keydown', onKey);

    function finalValue() { const v = result(); return Number.isFinite(v) && v > 0 ? v : null; }
    const use = el.querySelector('[data-use]');
    if (use) use.addEventListener('click', () => { const v = finalValue(); if (v === null) return; m.close(); opts.onUse(v); });
    el.querySelectorAll('[data-as]').forEach(b => b.addEventListener('click', () => {
      const v = finalValue(); if (v === null) return;
      m.close();
      setTimeout(() => F.txForm.open({ type: b.dataset.as, preset: { amount: U.roundToCurrency(v) } }), 200);
    }));
    paint();
    return m;
  }

  F.calculator = { open };
})(typeof window !== 'undefined' ? (window.FIN = window.FIN || {}) : (globalThis.FIN = globalThis.FIN || {}));
