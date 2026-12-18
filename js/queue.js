/*
 * Hodor · حضور — file d'attente des envois (IndexedDB)
 * Partagé entre la page et le service worker (importScripts).
 *
 * Chaque élément : {id, createdAt, code, date, seance, classe, records:[{n, statut}], error?}
 * Un seul élément par séance (date|séance|classe) : le plus récent remplace les autres.
 */
(function (root) {
  'use strict';
  var DB_NAME = 'hodor';
  var STORE = 'outbox';
  var dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req = root.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { dbPromise = null; reject(req.error); };
    });
    return dbPromise;
  }

  function tx(mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, mode);
        var store = t.objectStore(STORE);
        var result;
        Promise.resolve(fn(store, function (r) { result = r; })).catch(reject);
        t.oncomplete = function () { resolve(result); };
        t.onerror = function () { reject(t.error); };
        t.onabort = function () { reject(t.error); };
      });
    });
  }

  function keyOf(item) { return item.date + '|' + item.seance + '|' + item.classe; }

  function all() {
    return tx('readonly', function (store, done) {
      var req = store.getAll();
      req.onsuccess = function () {
        done(req.result.sort(function (a, b) { return a.createdAt - b.createdAt; }));
      };
    });
  }

  /** Ajoute un envoi et supprime les envois plus anciens de la même séance. */
  function put(item) {
    return all().then(function (items) {
      return tx('readwrite', function (store) {
        items.forEach(function (it) {
          if (keyOf(it) === keyOf(item) && it.id !== item.id) store.delete(it.id);
        });
        store.put(item);
      });
    });
  }

  function remove(id) {
    return tx('readwrite', function (store) { store.delete(id); });
  }

  function update(item) {
    return tx('readwrite', function (store) { store.put(item); });
  }

  function count() {
    return all().then(function (items) { return items.length; });
  }

  function findByKey(date, seance, classe) {
    var k = date + '|' + seance + '|' + classe;
    return all().then(function (items) {
      var found = null;
      items.forEach(function (it) { if (keyOf(it) === k) found = it; });
      return found;
    });
  }

  function post(apiUrl, body, timeoutMs) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 25000) : null;
    // Pas d'en-tête Content-Type => text/plain => pas de pré-requête CORS.
    return fetch(apiUrl, {
      method: 'POST',
      body: JSON.stringify(body),
      redirect: 'follow',
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      if (!res.ok) throw networkError('HTTP ' + res.status);
      return res.text();
    }).then(function (txt) {
      try { return JSON.parse(txt); } catch (e) { throw networkError('Réponse illisible du serveur'); }
    }, function (err) {
      throw err && err.network ? err : networkError(err && err.message);
    }).finally(function () { if (timer) clearTimeout(timer); });
  }

  function networkError(msg) {
    var e = new Error(msg || 'Réseau indisponible');
    e.network = true;
    return e;
  }

  var flushing = null;
  /**
   * Envoie les éléments en attente, du plus ancien au plus récent.
   * S'arrête à la première erreur réseau (on réessaiera plus tard).
   * Une erreur du serveur (code incorrect, classe…) est mémorisée dans l'élément.
   */
  function flush(apiUrl) {
    if (flushing) return flushing;
    flushing = all().then(function (items) {
      var sent = 0, failed = 0;
      var chain = Promise.resolve(false);
      items.forEach(function (item) {
        chain = chain.then(function (stop) {
          if (stop) return true;
          var body = {
            action: 'submit', code: item.code, id: item.id, createdAt: item.createdAt,
            date: item.date, seance: item.seance, classe: item.classe, records: item.records
          };
          if (item.cahier != null) body.cahier = item.cahier;
          return post(apiUrl, body).then(function (res) {
            if (res && res.ok) { sent++; return remove(item.id).then(function () { return false; }); }
            failed++;
            item.error = (res && res.error) || 'Erreur du serveur';
            return update(item).then(function () { return false; });
          }, function () { return true; });
        });
      });
      return chain.then(function () { return { sent: sent, failed: failed }; });
    }).finally(function () { flushing = null; });
    return flushing;
  }

  root.HodorQueue = {
    open: open, all: all, put: put, remove: remove, update: update, count: count,
    findByKey: findByKey, flush: flush, post: post
  };
})(self);
