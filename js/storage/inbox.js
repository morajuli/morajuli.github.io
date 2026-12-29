/* =========================================================================
 * storage/inbox.js — Bandeja de mensajes del banco (solo con cuenta en la nube).
 *
 * MacroDroid deja cada mensaje en Firestore sin abrir la app. Aquí se escuchan,
 * se clasifican (io/bank-text.js) y se registran o quedan "Por revisar".
 *
 *   inboxKeys/{clave}             { uid, active }                quien tenga la clave solo puede AGREGAR
 *   inboxKeys/{clave}/items/{id}  { text, source, receivedAt }   solo el dueño lee y borra
 *   users/{uid}/private/inbox     { keys: { clave: { active, createdAt } }, auto, ignored }
 *
 * El último documento le dice a la app cuáles son sus claves. No es una colección
 * de datos, así que no entra en los respaldos ni en Google Drive.
 *
 * El movimiento y el borrado del mensaje van SIEMPRE en el mismo lote, y las reglas
 * rechazan borrar un mensaje que ya no existe: si dos dispositivos procesan el
 * mismo mensaje, el lote del segundo falla completo. Sin DOM: se prueba en Node.
 * ========================================================================= */
(function (F) {
  'use strict';
  const MAX_TEXT = 600;                       // igual que en firestore.rules
  const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const TEST_TEXT = 'Prueba: compraste $1.234 en TIENDA FICTICIA con tu cuenta *0000. "Comillas", barra \\ y\nsalto de línea.';

  function randomId(n) {
    const a = new Uint8Array(n);
    crypto.getRandomValues(a);
    return Array.from(a, b => ID_CHARS[b & 63]).join('');   // 64 símbolos: sin sesgo
  }
  /** Id del movimiento a partir del mensaje: el mismo en todos los dispositivos. */
  const txIdFor = itemId => 'msg_' + itemId;
  const millis = v => (v && typeof v.toMillis === 'function' ? v.toMillis() : Number(v) || Date.now());

  /** Datos de la petición POST para MacroDroid. textJson: valor JSON para "text" (ya escapado). */
  function request(config, key, id, textJson, source) {
    const db = 'projects/' + config.projectId + '/databases/(default)/documents';
    const host = config.emulatorHost ? 'http://' + config.emulatorHost + ':8080' : 'https://firestore.googleapis.com';
    return {
      url: host + '/v1/' + db + ':commit',
      header: 'Content-Type: application/json',
      body: '{"writes":[{"update":{"name":"' + db + '/inboxKeys/' + key + '/items/' + id + '","fields":{"text":' + textJson + ',"source":{"stringValue":' + JSON.stringify(source) + '}}},' +
        '"updateTransforms":[{"fieldPath":"receivedAt","setToServerValue":"REQUEST_TIME"}],"currentDocument":{"exists":false}}]}'
    };
  }

  /** opts: { fs, db, uid, store, adapter, onChange(), onSaved(tx), onError(err), isOnline() } */
  function Inbox(opts) {
    this.fs = opts.fs; this.db = opts.db; this.uid = opts.uid; this.store = opts.store; this.adapter = opts.adapter;
    this.onChange = opts.onChange || function () {};
    this.onSaved = opts.onSaved || function () {};
    this.onError = opts.onError || function (e) { console.error(e); };
    this.isOnline = opts.isOnline || (() => typeof navigator === 'undefined' || navigator.onLine !== false);
    this.conf = { keys: {}, auto: false, ignored: 0 };
    this.loaded = false;            // ya se conoce la configuración
    this.error = null;              // las reglas rechazaron la lectura (¿falta publicarlas?)
    this.boxes = new Map();         // clave → { off, live, items: Map }
    this.busy = new Set();          // mensajes con un lote en camino
    this.hold = new Set();          // mensajes abiertos en el formulario: no registrarlos solos
    this.offConf = null; this.timer = null; this.stopped = false;
  }
  const P = Inbox.prototype;

  P._confRef = function () { return this.fs.doc(this.db, 'users', this.uid, 'private', 'inbox'); };
  P._keyRef = function (key) { return this.fs.doc(this.db, 'inboxKeys', key); };
  P._itemRef = function (it) { return this.fs.doc(this.db, 'inboxKeys', it.key, 'items', it.id); };
  P._setConf = function (batch, patch) { batch.set(this._confRef(), patch, { mergeFields: Object.keys(patch).map(k => new this.fs.FieldPath(k)) }); };

  P.start = function () {
    const denied = e => { this.error = e; this.loaded = true; this.onChange(); };
    this.offConf = this.fs.onSnapshot(this._confRef(), { includeMetadataChanges: true }, snap => {
      if (this.stopped) return;
      const d = snap.data() || {};
      this.conf = { keys: d.keys || {}, auto: d.auto === true, ignored: Number(d.ignored) || 0 };
      this.loaded = true;
      // Con cambios sin confirmar, la clave quizá no existe aún en el servidor: esperar.
      if (!snap.metadata.hasPendingWrites) this._syncBoxes();
      this.onChange(); this.pump();
    }, denied);
    return this;
  };
  P.stop = function () {
    this.stopped = true; clearTimeout(this.timer);
    if (this.offConf) this.offConf();
    for (const b of this.boxes.values()) b.off();
    this.boxes.clear();
  };

  P._syncBoxes = function () {
    for (const [key, box] of this.boxes) if (!this.conf.keys[key]) { box.off(); this.boxes.delete(key); }
    for (const key of Object.keys(this.conf.keys)) if (!this.boxes.has(key)) this._listen(key);
  };
  P._listen = function (key) {
    const box = { live: false, items: new Map(), off: function () {} };
    this.boxes.set(key, box);
    box.off = this.fs.onSnapshot(this.fs.collection(this.db, 'inboxKeys', key, 'items'), { includeMetadataChanges: true }, snap => {
      if (this.stopped || this.boxes.get(key) !== box) return;
      box.live = !snap.metadata.fromCache;
      box.pending = !!snap.metadata.hasPendingWrites;
      box.items = new Map();
      snap.forEach(d => { const v = d.data() || {}; box.items.set(d.id, { id: d.id, key, text: String(v.text || ''), source: String(v.source || ''), receivedAt: millis(v.receivedAt) }); });
      this.error = null;
      this.onChange(); this.pump();
    }, e => {
      if (this.boxes.get(key) !== box) return;
      this.boxes.delete(key);
      // Una clave vieja la pudo limpiar otro dispositivo: no es un error.
      if (this.conf.keys[key] && this.conf.keys[key].active) { this.error = e; this.onChange(); }
    });
  };

  P.activeKey = function () {
    const on = Object.entries(this.conf.keys).filter(([, v]) => v.active).sort((a, b) => (a[1].createdAt < b[1].createdAt ? 1 : -1));
    return on.length ? on[0][0] : '';
  };
  /** Mensajes en espera, del más antiguo al más reciente. */
  P.items = function () {
    const out = [];
    for (const b of this.boxes.values()) for (const it of b.items.values()) if (!this.busy.has(it.id)) out.push(it);
    return out.sort((a, b) => a.receivedAt - b.receivedAt || (a.id < b.id ? -1 : 1));
  };
  P.find = function (id) { return this.items().find(i => i.id === id) || null; };
  /** Lo que la persona debe revisar, con el motivo. Lo que se va a ignorar no se muestra. */
  P.reviews = function () {
    return this.items().map(it => Object.assign({ item: it }, F.bankText.classify(this.store, it))).filter(r => r.action !== 'ignore')
      .map(r => (r.action === 'save' ? Object.assign(r, { reason: this.conf.auto ? 'Se registrará en un momento.' : 'Listo para guardar.' }) : r));
  };

  /** Solo se registra sola con todo confirmado por el servidor: así se ven los repetidos de otros dispositivos. */
  P._ready = function () {
    return !this.stopped && this.loaded && !this.adapter.meta.data.fromCache && !this.adapter.meta.tx.fromCache;
  };
  P.pump = function () {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this._process(), 60);
  };
  P._process = function () {
    if (!this._ready()) return;
    if (this.adapter.remotePending) return this.pump();       // la app aún no recarga lo que llegó de otro dispositivo
    let changed = false;
    for (const it of this.items()) {
      if (!this.boxes.get(it.key).live || this.hold.has(it.id)) continue;
      let r;
      try { r = F.bankText.classify(this.store, it); } catch (e) { console.warn(e); continue; }
      if (r.action === 'ignore') { this._drop(it, true); changed = true; }
      else if (r.action === 'save' && this.conf.auto) {
        changed = true;
        this.save(it, r.tx).then(tx => this.onSaved(tx), e => this.onError(e));
        return this.pump();                                  // uno a uno: el siguiente ya ve este movimiento
      }
    }
    this._clean();
    if (changed) this.onChange();
  };
  /** Las claves desactivadas se borran cuando ya no les quedan mensajes. */
  P._clean = function () {
    for (const [key, box] of this.boxes) {
      const k = this.conf.keys[key];
      if (!k || k.active || !box.live || box.pending || box.items.size) continue;
      box.off(); this.boxes.delete(key);
      const b = this.fs.writeBatch(this.db);
      b.delete(this._keyRef(key));
      b.set(this._confRef(), { keys: { [key]: this.fs.deleteField() } }, { mergeFields: [new this.fs.FieldPath('keys', key)] });
      b.commit().catch(e => console.warn(e));
    }
  };

  /** Sigue un lote enviado. Si falla porque otro dispositivo ya lo procesó, no es un error. */
  P._track = function (it, done) {
    this.busy.add(it.id);
    done.then(() => { this.busy.delete(it.id); }, e => {
      this.busy.delete(it.id);
      this.adapter.refresh();
      setTimeout(() => {
        const box = this.boxes.get(it.key);
        if (box && box.items.has(it.id)) this.onError(e);
        this.onChange();
      }, 1500);
    });
  };
  /** Guarda el movimiento y borra su mensaje en un solo lote. */
  P.save = function (it, tx) {
    const rec = Object.assign({}, tx, { id: txIdFor(it.id), origin: 'message' });
    return this.store.save('transactions', rec, r => { this._track(it, this.adapter.putWith('transactions', r, b => b.delete(this._itemRef(it)))); });
  };
  P._drop = function (it, ignored) {
    const b = this.fs.writeBatch(this.db);
    b.delete(this._itemRef(it));
    if (ignored) { this.conf.ignored++; this._setConf(b, { ignored: this.conf.ignored }); }
    this._track(it, b.commit());
  };
  P.discard = function (it) { this._drop(it, false); this.onChange(); };

  // ---------------- Ajustes ----------------
  P._online = function () { if (!this.isOnline()) throw new Error('Necesitas internet para cambiar la clave.'); };
  P._offAll = function (b, keys) {
    for (const k of Object.keys(this.conf.keys)) if (this.conf.keys[k].active) {
      b.set(this._keyRef(k), { active: false }, { mergeFields: [new this.fs.FieldPath('active')] });
      keys[k] = Object.assign({}, this.conf.keys[k], { active: false });
    }
  };
  P._setKeys = function (b, keys) { b.set(this._confRef(), { keys }, { mergeFields: Object.keys(keys).map(k => new this.fs.FieldPath('keys', k)) }); };
  /** Crea una clave nueva. Las anteriores dejan de recibir, pero sus mensajes pendientes se conservan. */
  P.generate = async function () {
    this._online();
    const key = randomId(43), keys = {}, b = this.fs.writeBatch(this.db);     // 43 × 6 bits = 258 bits
    this._offAll(b, keys);
    b.set(this._keyRef(key), { uid: this.uid, active: true });
    keys[key] = { active: true, createdAt: new Date().toISOString() };
    this._setKeys(b, keys);
    await b.commit();
    return key;
  };
  P.deactivate = async function () {
    this._online();
    const keys = {}, b = this.fs.writeBatch(this.db);
    this._offAll(b, keys);
    if (!Object.keys(keys).length) return;
    this._setKeys(b, keys);
    await b.commit();
  };
  P.setAuto = function (on) {
    this.conf.auto = !!on;
    const b = this.fs.writeBatch(this.db);
    this._setConf(b, { auto: !!on });
    b.commit().catch(e => this.onError(e));
    this.onChange(); this.pump();
  };
  /** Envía un mensaje ficticio por la misma vía que MacroDroid: sin sesión. */
  P.sendTest = async function (config, fetcher) {
    const key = this.activeKey();
    if (!key) throw new Error('Primero genera la clave.');
    const r = request(config, key, 'prueba_' + randomId(12), JSON.stringify({ stringValue: TEST_TEXT }), 'Prueba');
    let res;
    try { res = await (fetcher || fetch)(r.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: r.body, credentials: 'omit' }); }
    catch (_) { throw new Error('No hubo conexión con Firebase.'); }
    if (res.ok) return;
    if (res.status === 403) throw new Error('Firebase rechazó el mensaje: revisa que publicaste las reglas nuevas.');
    throw new Error('Firebase respondió con el error ' + res.status + '.');
  };

  F.inboxTools = { randomId, txIdFor, request, MAX_TEXT, TEST_TEXT };
  F.storage = F.storage || {};
  F.storage.Inbox = Inbox;
  F.inbox = null;      // la crea app.js al entrar con cuenta
})(typeof window !== 'undefined' ? (window.FIN = window.FIN || {}) : (globalThis.FIN = globalThis.FIN || {}));
