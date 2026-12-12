/* =========================================================================
 * ui/statement-import.js — Importar extractos bancarios en PDF.
 * 1) Elegir cuenta y PDF (pide la contraseña si el PDF la tiene; no se guarda).
 * 2) Informe del extracto + revisión de cada fila (tipo, categoría, incluir).
 * 3) Importar en bloque.
 * El PDF se procesa en este dispositivo con pdf.js (se carga solo al usarlo).
 * ========================================================================= */
(function (F) {
  'use strict';
  const U = F.utils, S = F.schema, St = F.Store, ui = F.ui, X = F.statement;
  const esc = U.escapeHTML;
  const PDFJS = 'js/vendor/pdfjs/pdf.min.js', PDFJS_WORKER = 'js/vendor/pdfjs/pdf.worker.min.js';

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector('script[data-src="' + src + '"]')) return resolve();
      const s = document.createElement('script');
      s.src = src; s.dataset.src = src;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('No se pudo cargar el lector de PDF. Abre la app desde index.html o la app instalada (la versión de un solo archivo no lo incluye).'));
      document.head.appendChild(s);
    });
  }
  async function loadPdfLib() {
    if (!window.pdfjsLib) await loadScript(PDFJS);
    // Cargar el "worker" como script hace que pdf.js lo use en el hilo principal: funciona también desde file://
    if (!window.pdfjsWorker) await loadScript(PDFJS_WORKER);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    return window.pdfjsLib;
  }

  /** Extrae las líneas de texto de todas las páginas. Lanza {code:'password'} si hace falta contraseña. */
  async function pdfLines(data, password) {
    const lib = await loadPdfLib();
    let doc;
    try {
      doc = await lib.getDocument({ data: data.slice(0), password: password || undefined, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, stopAtErrors: false }).promise;
    } catch (e) {
      if (e && e.name === 'PasswordException') { const err = new Error(e.code === 2 ? 'Contraseña incorrecta.' : 'Este PDF tiene contraseña.'); err.code = 'password'; throw err; }
      throw new Error('No se pudo leer el PDF (' + ((e && e.message) || 'formato no válido') + ').');
    }
    const lines = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      lines.push(...X.itemsToLines(tc.items));
    }
    try { doc.destroy(); } catch (_) {}
    return lines;
  }

  function accountOptions(selected, filter) {
    return ui.options(St.all('accounts').filter(a => !a.archived && (!filter || filter(a))).map(a => ({ value: a.id, label: a.name + ' · ' + S.ACCOUNT_TYPES[a.type].label })), selected);
  }
  function categoryOptions(kind, selected) {
    return ui.options(St.all('categories').filter(c => c.kind === kind && !c.archived).sort((a, b) => a.name.localeCompare(b.name)).map(c => ({ value: c.id, label: c.name })), selected);
  }

  /** opts: { data: Uint8Array, fileName } para empezar con un PDF ya cargado (p. ej. compartido a la app). */
  function open(opts) {
    opts = opts || {};
    const accs = St.all('accounts').filter(a => !a.archived);
    if (!accs.length) { ui.toast('Primero crea la cuenta a la que pertenece el extracto.', { type: 'error' }); F.forms.account(null, () => open()); return; }
    let data = opts.data || null, fileName = opts.fileName || '', rows = [], account = null, lines = [];
    const m = ui.modal({
      title: 'Importar extracto (PDF)', size: 'wide stmt-sheet',
      body: '<div data-step></div>',
      footer: '<button type="button" class="btn ghost" data-close>Cancelar</button><button type="button" class="btn primary" data-go disabled>Importar</button>',
      persistent: true
    });
    const host = m.el.querySelector('[data-step]'), go = m.el.querySelector('[data-go]');

    function step1(msg, needPassword) {
      const def = (account && account.id) || (accs.find(a => a.type === 'bank') || accs[0]).id;
      host.innerHTML = '<div class="stmt-start">' +
        '<p class="form-intro">Descarga el extracto en PDF desde la banca en línea de tu banco o billetera (Bancolombia, Nequi, Daviplata, Nu…) y súbelo aquí. Se lee <b>en este dispositivo</b>: el archivo no se envía a ningún servidor.</p>' +
        '<label class="field"><span class="lbl">¿De qué cuenta es el extracto?</span><select data-acc>' + accountOptions(def) + '</select><span class="hint">Si es de una tarjeta de crédito, elige la tarjeta: las compras se toman como gastos y los pagos como abonos.</span></label>' +
        (needPassword ? '<label class="field"><span class="lbl">Contraseña del PDF</span><input type="password" data-pw autocomplete="off" placeholder="Normalmente tu número de cédula"><span class="hint">Solo se usa para abrir el archivo; no se guarda.</span></label>' : '') +
        (msg ? '<div class="alert ' + (needPassword ? 'warn' : 'error') + '">' + ui.icon('alert') + '<div>' + msg + '</div></div>' : '') +
        '<div class="btn-row">' + (data ? '<button type="button" class="btn primary" data-read>' + ui.icon('file') + 'Leer ' + esc(fileName) + '</button>' : '') +
        '<button type="button" class="btn' + (data ? '' : ' primary') + '" data-pick>' + ui.icon('upload') + (data ? 'Elegir otro PDF' : 'Elegir PDF') + '</button></div>' +
        '<p class="muted small">Funciona con PDF de texto (los que descargas del banco). Un extracto escaneado o una foto no tiene texto que leer.</p></div>';
      go.disabled = true; go.textContent = 'Importar';
      host.querySelector('[data-pick]').addEventListener('click', async () => {
        const f = await ui.pickFile('.pdf,application/pdf');
        if (!f) return;
        if (f.size > 25 * 1024 * 1024) { step1('El archivo supera 25 MB.'); return; }
        data = new Uint8Array(await f.arrayBuffer()); fileName = f.name;
        read();
      });
      const rb = host.querySelector('[data-read]');
      if (rb) rb.addEventListener('click', read);
      const pw = host.querySelector('[data-pw]');
      if (pw) { setTimeout(() => pw.focus(), 50); pw.addEventListener('keydown', e => { if (e.key === 'Enter') read(); }); }
    }

    async function read() {
      account = St.get('accounts', host.querySelector('[data-acc]').value);
      const pwEl = host.querySelector('[data-pw]');
      const password = pwEl ? pwEl.value : '';
      host.innerHTML = '<div class="stmt-loading">' + ui.icon('file') + '<p>Leyendo ' + esc(fileName) + '…</p></div>';
      try { lines = await pdfLines(data, password); }
      catch (e) { step1(esc(e.message), e.code === 'password'); return; }
      const parsed = X.parseLines(lines, { creditCard: account.type === 'credit_card' });
      if (!parsed.rows.length) {
        host.innerHTML = '<div class="alert error">' + ui.icon('alert') + '<div><strong>No encontré movimientos en este PDF.</strong><p>Puede ser un PDF escaneado (sin texto) o un formato que la app aún no reconoce.</p></div></div>' +
          (lines.length ? '<details class="more"><summary>Ver el texto que se pudo leer (' + lines.length + ' líneas)</summary><pre class="stmt-raw">' + esc(lines.slice(0, 80).join('\n')) + '</pre></details>' : '') +
          '<div class="btn-row"><button type="button" class="btn" data-back>' + ui.icon('left') + 'Probar otro archivo</button></div>';
        host.querySelector('[data-back]').addEventListener('click', () => { data = null; step1(); });
        return;
      }
      rows = X.classify(St, parsed, account);
      review(parsed);
    }

    function review(parsed) {
      const rowHTML = r => {
        const sign = r.type === 'income' || (r.type === 'transfer' && r.direction === 'in') ? 1 : r.type === 'expense' || r.direction === 'out' ? -1 : 0;
        let detail;
        if (r.type === 'transfer') {
          const others = a => a.id !== account.id;
          detail = r.direction === 'out'
            ? '<select data-r="toAccountId" aria-label="Hacia">' + ui.options([{ value: '', label: 'Hacia…' }].concat(St.all('accounts').filter(a => !a.archived && others(a)).map(a => ({ value: a.id, label: 'Hacia ' + a.name }))), r.toAccountId) + '</select>'
            : '<select data-r="fromAccountId" aria-label="Desde">' + ui.options([{ value: '', label: 'Desde…' }].concat(St.all('accounts').filter(a => !a.archived && others(a)).map(a => ({ value: a.id, label: 'Desde ' + a.name }))), r.fromAccountId) + '</select>';
        } else detail = '<select data-r="categoryId" aria-label="Categoría">' + categoryOptions(r.type, r.categoryId) + '</select>';
        return '<li class="stmt-row' + (r.include ? '' : ' off') + '" data-i="' + r.i + '">' +
          '<label class="stmt-check"><input type="checkbox" data-r="include"' + (r.include ? ' checked' : '') + ' aria-label="Incluir"></label>' +
          '<div class="stmt-main"><div class="stmt-top"><span class="stmt-desc">' + esc(r.description) + '</span>' + ui.amt(sign * r.amount, { sign: !!sign, colored: true, currency: account.currency }) + '</div>' +
          '<div class="stmt-meta"><span>' + esc(U.dateLabel(r.date)) + '</span>' + (r.duplicate ? '<span class="badge warn">ya registrado</span>' : '') + (r.note ? '<span class="badge">' + esc(r.note) + '</span>' : '') + (r.needsSource ? '<span class="badge over">elige la cuenta de origen</span>' : '') + '</div>' +
          '<div class="stmt-edit"><select data-r="type" aria-label="Tipo">' + ui.options({ expense: 'Gasto', income: 'Ingreso', transfer: 'Transferencia' }, r.type) + '</select>' + detail + '</div></div></li>';
      };
      const draw = () => {
        const included = rows.filter(r => r.include);
        const rep = X.report(St, included);
        const catBars = rep.categories.slice(0, 6).map(c => F.vh.barRow(c.name, c.amount, c.share, c.color, ' <small class="muted">' + U.pct(c.share, 0) + '</small>')).join('');
        const merch = rep.merchants.slice(0, 5).map(x => '<li><span>' + esc(U.cap(x.name)) + '<small class="muted"> · ' + x.count + ' vez' + (x.count === 1 ? '' : 'es') + '</small></span>' + ui.amt(x.total) + '</li>').join('');
        const dupN = rows.filter(r => r.duplicate).length;
        host.innerHTML = '<div class="stmt-review">' +
          '<p class="muted small">' + esc(fileName) + ' · ' + esc(account.name) + ' · ' + (parsed.period.from ? esc(U.dateLabel(parsed.period.from)) + ' – ' + esc(U.dateLabel(parsed.period.to)) : '') + ' · ' +
          (parsed.signMethod === 'balance' ? 'entradas y salidas deducidas del saldo' : 'entradas y salidas deducidas de la descripción: revísalas') + '</p>' +
          F.vh.statPanel([
            ['Movimientos', String(included.length) + ' <small class="muted">de ' + rows.length + '</small>', dupN ? dupN + (dupN === 1 ? ' ya registrado' : ' ya registrados') : 'ninguno repetido'],
            ['Entradas', ui.amt(rep.income), 'ingresos'],
            ['Salidas', ui.amt(rep.expense), U.money(rep.dailyExpense) + ' por día'],
            ['Comisiones', ui.amt(rep.fees), '4x1000, manejo, intereses']
          ]) +
          (rep.findings.length ? F.vh.section('Lo que encontré', F.vh.tipList(rep.findings)) : '') +
          '<div class="grid-2">' + (catBars ? F.vh.section('Gasto por categoría', '<div class="bars stmt-surface">' + catBars + '</div>') : '') +
          (merch ? F.vh.section('Donde más gastas', '<ul class="rank stmt-surface">' + merch + '</ul>') : '') + '</div>' +
          F.vh.section('Revisa los movimientos', '<ul class="stmt-list">' + rows.map(rowHTML).join('') + '</ul>', { sub: 'Desmarca lo que no quieras importar y corrige el tipo o la categoría. La app recuerda tus correcciones para la próxima vez (aprende de tu historial).' }) +
          '</div>';
        const ready = included.filter(r => !(r.type === 'transfer' && (r.direction === 'out' ? !r.toAccountId : !r.fromAccountId)));
        go.disabled = ready.length === 0;
        go.textContent = 'Importar ' + ready.length + ' movimiento' + (ready.length === 1 ? '' : 's');
        host.querySelectorAll('.stmt-row').forEach(li => {
          const r = rows[Number(li.dataset.i)];
          li.querySelectorAll('[data-r]').forEach(inp => inp.addEventListener('change', () => {
            const k = inp.dataset.r;
            if (k === 'include') r.include = inp.checked;
            else r[k] = inp.value;
            if (k === 'type') {
              if (r.type === 'income' || r.type === 'expense') { r.categoryId = X.ruleCategory(U.normalizeText(r.description), r.type) || (r.type === 'income' ? 'cat_otros_ing' : 'cat_otros'); r.direction = r.type === 'income' ? 'in' : 'out'; }
              r.needsSource = r.type === 'transfer' && r.direction === 'in' && !r.fromAccountId;
            }
            if (k === 'fromAccountId' || k === 'toAccountId') { r.needsSource = false; if (inp.value) r.include = true; }
            const y = host.closest('.modal-body').scrollTop;
            draw();
            host.closest('.modal-body').scrollTop = y;
          }));
        });
      };
      draw();
    }

    go.addEventListener('click', async () => {
      const ready = rows.filter(r => r.include && !(r.type === 'transfer' && (r.direction === 'out' ? !r.toAccountId : !r.fromAccountId)));
      if (!ready.length) return;
      go.disabled = true; go.textContent = 'Importando…';
      let ok = 0, failed = 0;
      for (const r of ready) {
        try { await St.save('transactions', X.toTransaction(r, account)); ok++; }
        catch (e) { failed++; console.warn('Fila no importada', r, e); }
      }
      m.close();
      ui.toast(ok + ' movimiento(s) importado(s)' + (failed ? ' · ' + failed + ' con error' : '') + '.', { type: failed ? 'error' : undefined, timeout: 5000 });
      location.hash = '#/movimientos?tag=extracto';
    });

    step1();
    if (data) read();
  }

  F.statementImport = { open, pdfLines };
})(window.FIN);
