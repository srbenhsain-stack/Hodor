/* Hodor · حضور — application */
(function () {
  'use strict';

  var VERSION = '1.5.0';
  var CFG = self.HODOR_CONFIG || {};
  var API_URL = CFG.API_URL || '';
  var TZ = 'Africa/Casablanca';
  var Q = self.HodorQueue;

  var SEANCES = ['08:00-09:00', '09:00-10:00', '10:00-11:00', '11:00-12:00',
                 '14:00-15:00', '15:00-16:00', '16:00-17:00', '17:00-18:00'];
  var JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  var NEXT = { '': 'Absent', Absent: 'Retard', Retard: '' };

  var LS = {
    code: 'hodor.code', profile: 'hodor.profile', last: 'hodor.last',
    sent: 'hodor.sent', iosHint: 'hodor.iosHintClosed'
  };

  var state = {
    code: null,
    profile: null,    // {name, role, classes:[{name, students:[]}], updated}
    marks: {},        // n -> 'Absent' | 'Retard'
    dirty: false,
    loadToken: 0,
    report: null,
    tab: 'Appel'
  };

  var $ = function (id) { return document.getElementById(id); };

  /* ================================================================ */
  /* Utilitaires                                                      */
  /* ================================================================ */

  function casaParts() {
    var parts = {};
    new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(new Date()).forEach(function (p) { parts[p.type] = p.value; });
    return parts;
  }
  function today() { var p = casaParts(); return p.year + '-' + p.month + '-' + p.day; }
  function monthStart() { var p = casaParts(); return p.year + '-' + p.month + '-01'; }
  function nowMinutes() { var p = casaParts(); return (Number(p.hour) % 24) * 60 + Number(p.minute); }
  function toMin(hhmm) { var a = hhmm.split(':'); return Number(a[0]) * 60 + Number(a[1]); }

  /** Séance proposée selon l'heure (heure du Maroc). */
  function autoSeance(m) {
    if (m == null) m = nowMinutes();
    var list = SEANCES.map(function (s) {
      var p = s.split('-');
      return { s: s, start: toMin(p[0]), end: toMin(p[1]) };
    });
    if (m < list[0].start) return list[0].s;
    for (var i = 0; i < list.length; i++) {
      if (m >= list[i].start && m < list[i].end) return list[i].s;
      var next = list[i + 1];
      if (next && m >= list[i].end && m < next.start) {
        // Pause (ex. 12:30-14:30) : séance précédente pendant 20 min, puis la suivante.
        return m - list[i].end <= 20 ? list[i].s : next.s;
      }
    }
    return list[list.length - 1].s;
  }

  function uuid() {
    if (self.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16);
    crypto.getRandomValues(b);
    return Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtDate(d) {
    if (!d) return '';
    var p = d.split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
  }

  function readJSON(key, def) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function writeJSON(key, v) {
    try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* stockage plein */ }
  }

  var toastTimer;
  function toast(msg, kind, ms) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'toast show ' + (kind || '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, ms || 2800);
  }

  function apiConfigured() {
    return API_URL && API_URL.indexOf('VOTRE_ID') < 0;
  }

  function api(action, payload) {
    if (!apiConfigured()) {
      var e = new Error('Serveur non configuré (config.js).');
      e.network = true;
      return Promise.reject(e);
    }
    var body = Object.assign({ action: action, code: state.code }, payload || {});
    return Q.post(API_URL, body).then(function (res) {
      if (!res || !res.ok) {
        var err = new Error((res && res.error) || 'Erreur du serveur');
        if (res && res.auth === false) err.auth = true;
        throw err;
      }
      return res;
    });
  }

  /* ================================================================ */
  /* Connexion                                                        */
  /* ================================================================ */

  function saveProfile(res) {
    state.profile = {
      name: res.prof.name, matiere: res.prof.matiere || '', role: res.prof.role,
      mustChange: !!res.prof.mustChange, classes: res.classes, edt: res.edt || [], updated: Date.now()
    };
    writeJSON(LS.profile, state.profile);
  }

  function onLogin(ev) {
    ev.preventDefault();
    var code = $('codeInput').value.trim();
    if (!code) return;
    $('loginError').textContent = '';
    $('loginBtn').disabled = true;
    $('loginBtn').textContent = 'Connexion…';
    state.code = code;
    api('login').then(function (res) {
      localStorage.setItem(LS.code, code);
      saveProfile(res);
      $('codeInput').value = '';
      if (state.profile.mustChange) showCodeScreen(true); else startApp();
    }).catch(function (err) {
      state.code = null;
      $('loginError').textContent = err.auth ? 'Code incorrect.' :
        (err.network ? 'Pas de connexion. La première connexion nécessite Internet.' : err.message);
    }).finally(function () {
      $('loginBtn').disabled = false;
      $('loginBtn').textContent = 'Entrer';
    });
  }

  /** Met à jour les listes en arrière-plan (au démarrage ou sur demande). */
  function refreshProfile(manual) {
    return api('login').then(function (res) {
      saveProfile(res);
      if (state.profile.mustChange) { showCodeScreen(true); return; }
      fillClassSelects();
      if (!state.dirty) loadSession();
      renderCompte();
      if (manual) toast('Listes mises à jour ✓', 'ok');
    }).catch(function (err) {
      if (err.auth) {
        toast('Votre code n\'est plus valide.', 'err', 4000);
        logout(true);
      } else if (manual) {
        toast(err.network ? 'Hors ligne : listes non mises à jour.' : err.message, 'warn');
      }
    });
  }

  function logout(force) {
    if (!force && !confirm('Se déconnecter de Hodor sur ce téléphone ?')) return;
    localStorage.removeItem(LS.code);
    localStorage.removeItem(LS.profile);
    localStorage.removeItem(LS.last);
    localStorage.removeItem(LS.sent);
    state.code = null;
    state.profile = null;
    state.profsData = null;
    state.edtData = null;
    state.marks = {};
    state.dirty = false;
    $('tabbar').classList.add('hidden');
    showScreen('Login');
  }

  /* ================================================================ */
  /* Navigation                                                       */
  /* ================================================================ */

  function showScreen(name) {
    ['Login', 'Code', 'Appel', 'Suivi', 'Direction', 'Compte'].forEach(function (s) {
      $('screen' + s).classList.toggle('hidden', s !== name);
    });
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-tab') === name);
    });
    if (name !== 'Login' && name !== 'Code') state.tab = name;
    if (name === 'Direction' && state.profile && state.profile.role === 'admin') setDirPane(state.dirPane || 'Jour');
    window.scrollTo(0, 0);
  }

  function startApp() {
    $('tabbar').classList.remove('hidden');
    fillClassSelects();
    $('selDate').value = today();
    $('selDate').max = today();
    $('selSeance').value = autoSeance();
    var last = readJSON(LS.last, null);
    if (last && hasClass(last.classe)) $('selClasse').value = last.classe;
    applyEdt();
    $('dashDate').value = today();
    $('fromDate').value = monthStart();
    $('toDate').value = today();
    renderCompte();
    showScreen('Appel');
    loadSession();
  }

  function hasClass(name) {
    return state.profile && state.profile.classes.some(function (c) { return c.name === name; });
  }

  /* ---------- Niveaux (déduits du nom de la classe) ---------- */
  var NIVEAUX = ['Tronc Commun', '1ère Année Bac', '2ème Année Bac', 'Autre'];

  /** TC… => Tronc Commun ; 1BAC… / 1B… => 1ère Année Bac ; 2BAC… / 2B… => 2ème Année Bac. */
  function niveauOf(classe) {
    var c = String(classe || '').trim().toUpperCase().replace(/\s+/g, '');
    if (/^TC/.test(c)) return NIVEAUX[0];
    if (/^1(ERE|ÈRE)?B/.test(c)) return NIVEAUX[1];
    if (/^2(EME|ÈME)?B/.test(c)) return NIVEAUX[2];
    return NIVEAUX[3];
  }

  /** Regroupe des noms de classes par niveau, dans l'ordre des niveaux. */
  function byNiveau(names) {
    return NIVEAUX.map(function (n) {
      return { niveau: n, classes: names.filter(function (c) { return niveauOf(c) === n; }) };
    }).filter(function (g) { return g.classes.length; });
  }

  function fillClassSelects() {
    var classes = (state.profile && state.profile.classes) || [];
    var count = {};
    classes.forEach(function (c) { count[c.name] = c.students.length; });
    var groups = byNiveau(classes.map(function (c) { return c.name; }));
    var sel = $('selClasse'), cur = sel.value;
    sel.innerHTML = groups.map(function (g) {
      return '<optgroup label="' + esc(g.niveau) + '">' + g.classes.map(function (c) {
        return '<option value="' + esc(c) + '">' + esc(c) + ' (' + count[c] + ')</option>';
      }).join('') + '</optgroup>';
    }).join('');
    if (cur && hasClass(cur)) sel.value = cur;

    var niv = $('repNiveau'), ncur = niv.value;
    niv.innerHTML = '<option value="">Tous</option>' +
      groups.map(function (g) { return '<option value="' + esc(g.niveau) + '">' + esc(g.niveau) + '</option>'; }).join('');
    if (ncur && groups.some(function (g) { return g.niveau === ncur; })) niv.value = ncur;
    fillRepClasses();
  }

  function fillRepClasses() {
    var names = ((state.profile && state.profile.classes) || []).map(function (c) { return c.name; });
    var niv = $('repNiveau').value;
    if (niv) names = names.filter(function (c) { return niveauOf(c) === niv; });
    var rep = $('repClasse'), rcur = rep.value;
    rep.innerHTML = (names.length > 1 ? '<option value="">' + 'Toutes' + '</option>' : '') +
      names.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
    if (rcur && names.indexOf(rcur) >= 0) rep.value = rcur;
  }

  function currentStudents() {
    var name = $('selClasse').value;
    var c = (state.profile.classes || []).filter(function (x) { return x.name === name; })[0];
    return c ? c.students : [];
  }

  function currentKey() {
    return { date: $('selDate').value, seance: $('selSeance').value, classe: $('selClasse').value };
  }

  /* ================================================================ */
  /* Appel                                                            */
  /* ================================================================ */

  function sentCache() { return readJSON(LS.sent, {}); }
  function rememberSent(k, records, info) {
    var all = sentCache();
    all[k.date + '|' + k.seance + '|' + k.classe] = { records: records, info: info, t: Date.now() };
    var keys = Object.keys(all).sort(function (a, b) { return all[b].t - all[a].t; });
    keys.slice(150).forEach(function (x) { delete all[x]; });
    writeJSON(LS.sent, all);
  }

  function setMarks(records) {
    state.marks = {};
    (records || []).forEach(function (r) {
      if (r.statut === 'Absent' || r.statut === 'Retard') state.marks[String(r.n)] = r.statut;
    });
  }

  function setInfo(html, pending) {
    var el = $('sessionInfo');
    if (!html) { el.classList.add('hidden'); return; }
    el.innerHTML = html;
    el.classList.remove('hidden');
    el.classList.toggle('pending', !!pending);
  }

  function loadSession() {
    if (!state.profile) return;
    var k = currentKey();
    if (!k.classe) { renderStudents(); return; }
    writeJSON(LS.last, { classe: k.classe });
    rememberSelectors();
    var token = ++state.loadToken;
    state.dirty = false;
    setMarks([]);
    setInfo('');
    renderStudents();

    var local = sentCache()[k.date + '|' + k.seance + '|' + k.classe];

    Q.findByKey(k.date, k.seance, k.classe).then(function (pending) {
      if (token !== state.loadToken) return;
      if (pending) {
        setMarks(pending.records);
        renderStudents();
        setInfo('⏳ Appel enregistré sur ce téléphone, <b>en attente d\'envoi</b>.' +
          (pending.error ? '<br><span class="q-err">Erreur : ' + esc(pending.error) + '</span>' : ''), true);
        return;
      }
      if (local) {
        setMarks(local.records);
        renderStudents();
        setInfo(infoText(local.info));
      }
      if (!navigator.onLine) return;
      setInfo((local ? infoText(local.info) + '<br>' : '') + '<span class="muted">Vérification…</span>');
      api('session', k).then(function (res) {
        if (token !== state.loadToken || state.dirty) return;
        setMarks(res.records);
        renderStudents();
        if (res.exists) {
          rememberSent(k, res.records, res.info);
          setInfo(infoText(res.info));
        } else {
          setInfo('');
        }
      }).catch(function (err) {
        if (token !== state.loadToken) return;
        if (err.auth) { logout(true); return; }
        setInfo(local ? infoText(local.info) : '');
      });
    });
  }

  function infoText(info) {
    if (!info) return '✔ Appel déjà enregistré. Un nouvel envoi <b>remplacera</b> le précédent.';
    var when = info.savedAt ? String(info.savedAt).replace(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2}).*$/, '$3/$2 à $4') : '';
    return '✔ Appel déjà enregistré' + (info.prof ? ' par <b>' + esc(info.prof) + '</b>' +
      (info.matiere ? ' (' + esc(info.matiere) + ')' : '') : '') +
      (when ? ' (' + esc(when) + ')' : '') + '. Un nouvel envoi <b>remplacera</b> le précédent.';
  }

  function renderStudents() {
    var list = state.profile ? currentStudents() : [];
    var ul = $('studentList');
    ul.innerHTML = list.map(function (s) {
      var st = state.marks[String(s.n)] || '';
      var cls = st === 'Absent' ? ' absent' : st === 'Retard' ? ' retard' : '';
      return '<li><button type="button" class="student' + cls + '" data-n="' + s.n + '">' +
        '<span class="num">' + s.n + '</span>' +
        '<span class="name">' + esc(s.name) + '</span>' +
        '<span class="badge">' + (st || 'Présent') + '</span></button></li>';
    }).join('');
    $('emptyList').classList.toggle('hidden', list.length > 0);
    updateCounters();
  }

  function updateCounters() {
    var list = state.profile ? currentStudents() : [];
    var a = 0, r = 0;
    list.forEach(function (s) {
      var st = state.marks[String(s.n)];
      if (st === 'Absent') a++; else if (st === 'Retard') r++;
    });
    $('cntAbsent').textContent = a;
    $('cntRetard').textContent = r;
    $('cntPresent').textContent = list.length - a - r;
    $('sendBtn').textContent = (a + r === 0) ? 'Envoyer · Tous présents' : 'Envoyer';
  }

  function onStudentTap(ev) {
    var btn = ev.target.closest('.student');
    if (!btn) return;
    var n = btn.getAttribute('data-n');
    var next = NEXT[state.marks[n] || ''];
    if (next) state.marks[n] = next; else delete state.marks[n];
    state.dirty = true;
    btn.classList.toggle('absent', next === 'Absent');
    btn.classList.toggle('retard', next === 'Retard');
    btn.querySelector('.badge').textContent = next || 'Présent';
    if (navigator.vibrate) navigator.vibrate(12);
    updateCounters();
  }

  function onSelectorChange(ev) {
    if (state.dirty && !confirm('L\'appel en cours n\'a pas été envoyé. Changer quand même ?')) {
      // revenir à la valeur précédente
      var prev = ev.target.getAttribute('data-prev');
      if (prev != null) ev.target.value = prev;
      return;
    }
    if (ev.target.id !== 'selClasse') applyEdt(); else $('edtHint').classList.add('hidden');
    rememberSelectors();
    loadSession();
  }

  /** Jour (Lundi…Samedi, '' le dimanche) d'une date yyyy-mm-dd. */
  function jourOf(date) {
    var p = String(date).split('-');
    var i = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]))).getUTCDay();
    return i === 0 ? '' : JOURS[i - 1];
  }

  /** Propose la classe prévue par l'emploi du temps pour la date et l'heure choisies. */
  function applyEdt() {
    var hint = $('edtHint');
    var edt = (state.profile && state.profile.edt) || [];
    var jour = jourOf($('selDate').value), seance = $('selSeance').value;
    var slot = edt.filter(function (e) { return e.jour === jour && e.seance === seance && hasClass(e.classe); })[0];
    if (slot) {
      $('selClasse').value = slot.classe;
      hint.innerHTML = '🗓 Emploi du temps : <b>' + esc(slot.classe) + '</b> — ' + esc(jour) + ' ' + esc(seance);
      hint.classList.remove('hidden');
    } else {
      hint.classList.add('hidden');
    }
  }
  function rememberSelectors() {
    ['selClasse', 'selDate', 'selSeance'].forEach(function (id) {
      $(id).setAttribute('data-prev', $(id).value);
    });
  }

  function onSend() {
    var k = currentKey();
    if (!k.classe || !k.date || !k.seance) { toast('Choisissez la classe, la date et la séance.', 'warn'); return; }
    var students = currentStudents();
    var records = students.filter(function (s) { return state.marks[String(s.n)]; })
      .map(function (s) { return { n: s.n, statut: state.marks[String(s.n)] }; });
    var a = records.filter(function (r) { return r.statut === 'Absent'; }).length;
    var item = {
      id: uuid(), createdAt: Date.now(), code: state.code,
      date: k.date, seance: k.seance, classe: k.classe, records: records
    };
    var btn = $('sendBtn');
    btn.disabled = true;
    btn.textContent = 'Envoi…';

    Q.put(item).then(function () {
      state.dirty = false;
      rememberSent(k, records, { prof: state.profile.name, savedAt: '' });
      requestBackgroundSync();
      return navigator.onLine && apiConfigured() ? Q.flush(API_URL) : null;
    }).then(function () {
      return Q.findByKey(k.date, k.seance, k.classe);
    }).then(function (still) {
      // Une synchronisation était peut-être déjà en cours : un second essai.
      if (still && !still.error && navigator.onLine && apiConfigured()) {
        return Q.flush(API_URL).then(function () { return Q.findByKey(k.date, k.seance, k.classe); });
      }
      return still;
    }).then(function (still) {
      if (!still) {
        var msg = records.length === 0 ? 'Envoyé ✓ Tous présents' :
          'Envoyé ✓ ' + a + ' absent(s), ' + (records.length - a) + ' retard(s)';
        toast(msg, 'ok');
        setInfo(infoText({ prof: state.profile.name, savedAt: nowStamp() }));
        rememberSent(k, records, { prof: state.profile.name, savedAt: nowStamp() });
      } else if (still.error) {
        toast('Refusé par le serveur : ' + still.error, 'err', 5000);
        setInfo('⚠️ ' + esc(still.error), true);
      } else {
        toast('Hors ligne : appel enregistré, envoi automatique au retour du réseau.', 'warn', 4000);
        setInfo('⏳ Appel enregistré sur ce téléphone, <b>en attente d\'envoi</b>.', true);
      }
    }).catch(function (err) {
      toast('Erreur : ' + err.message, 'err', 5000);
    }).finally(function () {
      btn.disabled = false;
      updateCounters();
      updatePending();
    });
  }

  function nowStamp() {
    var p = casaParts();
    return p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute;
  }

  /* ================================================================ */
  /* File d'attente / synchronisation                                 */
  /* ================================================================ */

  function updatePending() {
    return Q.all().then(function (items) {
      var n = items.length;
      $('pendingCount').textContent = n;
      $('pendingWord').textContent = n > 1 ? 'envois' : 'envoi';
      $('pendingBar').classList.toggle('hidden', n === 0);
      renderQueue(items);
      return n;
    }).catch(function () { return 0; });
  }

  function renderQueue(items) {
    var box = $('queueList');
    if (!items.length) { box.innerHTML = '<p class="muted">Aucun envoi en attente.</p>'; return; }
    box.innerHTML = items.map(function (it) {
      var a = it.records.filter(function (r) { return r.statut === 'Absent'; }).length;
      return '<div class="q-item"><div><b>' + esc(it.classe) + '</b> · ' + fmtDate(it.date) + ' · ' + esc(it.seance) +
        '<br><span class="muted small">' + (it.records.length ? a + ' abs., ' + (it.records.length - a) + ' ret.' : 'Tous présents') +
        '</span>' + (it.error ? '<br><span class="q-err">' + esc(it.error) + '</span>' : '') + '</div>' +
        '<button type="button" class="btn-danger btn-small-x" data-del="' + esc(it.id) + '">Supprimer</button></div>';
    }).join('');
  }

  var syncing = false;
  function sync(manual) {
    if (syncing || !apiConfigured()) return Promise.resolve();
    if (!navigator.onLine) {
      if (manual) toast('Pas de connexion pour le moment.', 'warn');
      return Promise.resolve();
    }
    syncing = true;
    return Q.count().then(function (n) {
      if (!n) return null;
      return Q.flush(API_URL);
    }).then(function (r) {
      if (r && r.sent) toast(r.sent + (r.sent > 1 ? ' envois synchronisés ✓' : ' envoi synchronisé ✓'), 'ok');
      if (r && r.failed && manual) toast('Certains envois ont été refusés (voir Compte).', 'err', 4000);
      return updatePending().then(function (left) {
        if (manual && left && r && !r.sent && !r.failed) toast('Serveur injoignable, nouvel essai plus tard.', 'warn');
        if (r && r.sent && !state.dirty) loadSession();
      });
    }).finally(function () { syncing = false; });
  }

  function requestBackgroundSync() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.ready.then(function (reg) {
      if (reg.sync) return reg.sync.register('hodor-sync');
    }).catch(function () { /* non supporté (iPhone) : la page synchronise elle-même */ });
  }

  function updateNet() {
    var on = navigator.onLine;
    var el = $('netStatus');
    el.textContent = on ? 'En ligne' : 'Hors ligne';
    el.classList.toggle('off', !on);
  }

  /* ================================================================ */
  /* Suivi                                                            */
  /* ================================================================ */

  function onReport() {
    var from = $('fromDate').value, to = $('toDate').value;
    $('reportError').textContent = '';
    if (!from || !to || from > to) { $('reportError').textContent = 'Période invalide.'; return; }
    var btn = $('reportBtn');
    btn.disabled = true;
    btn.textContent = 'Chargement…';
    var classe = $('repClasse').value, niv = $('repNiveau').value;
    api('report', { from: from, to: to, classe: classe }).then(function (res) {
      var rows = niv && !classe ? res.rows.filter(function (r) { return niveauOf(r.classe) === niv; }) : res.rows;
      state.report = { from: from, to: to, classe: classe, niveau: niv, rows: rows };
      renderReport();
    }).catch(function (err) {
      if (err.auth) { logout(true); return; }
      $('reportError').textContent = err.network ? 'Le suivi nécessite une connexion Internet.' : err.message;
    }).finally(function () {
      btn.disabled = false;
      btn.textContent = 'Afficher';
    });
  }

  function computeReport(rows) {
    var totals = {}, sessions = {}, abs = 0, ret = 0;
    rows.forEach(function (r) {
      var sk = r.date + '|' + r.seance + '|' + r.classe;
      if (!sessions[sk]) sessions[sk] = { date: r.date, seance: r.seance, classe: r.classe, prof: r.prof, matiere: r.matiere || '', items: [] };
      if (r.statut !== 'Absent' && r.statut !== 'Retard') return;
      sessions[sk].items.push(r);
      if (r.statut === 'Absent') abs++; else ret++;
      var tk = r.classe + '|' + r.n;
      if (!totals[tk]) totals[tk] = { classe: r.classe, n: r.n, name: r.name, massar: r.massar, abs: 0, ret: 0 };
      if (r.statut === 'Absent') totals[tk].abs++; else totals[tk].ret++;
    });
    var tot = Object.keys(totals).map(function (k) { return totals[k]; }).sort(function (a, b) {
      return (b.abs - a.abs) || (b.ret - a.ret) || a.classe.localeCompare(b.classe) || (a.n - b.n);
    });
    var sess = Object.keys(sessions).map(function (k) { return sessions[k]; }).sort(function (a, b) {
      return b.date.localeCompare(a.date) || b.seance.localeCompare(a.seance) || a.classe.localeCompare(b.classe);
    });
    sess.forEach(function (s) { s.items.sort(function (a, b) { return a.n - b.n; }); });
    return { totals: tot, sessions: sess, abs: abs, ret: ret };
  }

  function renderReport() {
    var R = computeReport(state.report.rows);
    state.report.computed = R;
    $('reportOut').classList.remove('hidden');
    $('sumAbs').textContent = R.abs;
    $('sumRet').textContent = R.ret;
    $('sumSess').textContent = R.sessions.length;
    $('totTable').querySelector('tbody').innerHTML = R.totals.map(function (t) {
      return '<tr class="tap" data-classe="' + esc(t.classe) + '" data-n="' + t.n + '"><td>' + esc(t.name) + '<span class="sub">N° ' + t.n + (t.massar ? ' · ' + esc(t.massar) : '') + '</span></td>' +
        '<td>' + esc(t.classe) + '</td><td class="num abs">' + t.abs + '</td><td class="num ret">' + t.ret + '</td></tr>';
    }).join('');
    $('totTable').parentNode.classList.toggle('hidden', R.totals.length === 0);
    $('totEmpty').classList.toggle('hidden', R.totals.length > 0);
    $('sessList').innerHTML = R.sessions.length ? R.sessions.map(function (s) {
      var chips = s.items.length ? s.items.map(function (r) {
        return '<span class="chip ' + (r.statut === 'Absent' ? 'absent' : 'retard') + '">' +
          r.n + '. ' + esc(r.name) + (r.statut === 'Retard' ? ' (R)' : '') + '</span>';
      }).join('') : '<span class="chip ok">Tous présents</span>';
      return '<div class="sess"><div class="sess-head"><span>' + fmtDate(s.date) + ' · ' + esc(s.seance) + '</span><span>' +
        esc(s.classe) + '</span></div><div class="sess-meta">' + esc(s.prof) + (s.matiere ? ' · ' + esc(s.matiere) : '') + '</div><div class="chips">' + chips + '</div></div>';
    }).join('') : '<p class="muted center">Aucune séance enregistrée sur la période.</p>';
  }

  /* ---------- Historique des absences d'un élève ---------- */

  function schoolYearStart() {
    var p = today().split('-');
    var y = Number(p[0]) - (Number(p[1]) >= 9 ? 0 : 1);
    return y + '-09-01';
  }

  function fillHistEleves(selN) {
    var c = ((state.profile && state.profile.classes) || []).filter(function (x) { return x.name === $('hClasse').value; })[0];
    $('hEleve').innerHTML = (c ? c.students : []).map(function (st) {
      return '<option value="' + st.n + '">' + st.n + '. ' + esc(st.name) + '</option>';
    }).join('');
    if (selN != null) $('hEleve').value = String(selN);
  }

  /** Ouvre la fiche. opts : { classe, n, from, to, rows } — rows déjà chargées (depuis le Suivi). */
  function openHist(opts) {
    opts = opts || {};
    var names = ((state.profile && state.profile.classes) || []).map(function (c) { return c.name; });
    $('hClasse').innerHTML = byNiveau(names).map(function (g) {
      return '<optgroup label="' + esc(g.niveau) + '">' + g.classes.map(function (c) {
        return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
    $('hClasse').value = opts.classe || $('repClasse').value || $('selClasse').value || names[0] || '';
    fillHistEleves(opts.n);
    $('hFrom').value = opts.from || schoolYearStart();
    $('hTo').value = opts.to || today();
    $('hError').textContent = '';
    $('hOut').innerHTML = '';
    $('hXlsxBtn').disabled = true;
    state.hist = null;
    $('histModal').classList.remove('hidden');
    if (opts.rows) renderHist(opts.rows); else if (opts.n != null) onHistShow();
  }

  function closeHist() { $('histModal').classList.add('hidden'); }

  function onHistShow() {
    var from = $('hFrom').value, to = $('hTo').value, classe = $('hClasse').value;
    $('hError').textContent = '';
    if (!from || !to || from > to) { $('hError').textContent = 'Période invalide.'; return; }
    if (!$('hEleve').value) { $('hError').textContent = 'Choisissez un élève.'; return; }
    var btn = $('hShowBtn');
    btn.disabled = true;
    btn.textContent = 'Chargement…';
    api('report', { from: from, to: to, classe: classe }).then(function (res) {
      renderHist(res.rows);
    }).catch(function (err) {
      if (err.auth) { closeHist(); logout(true); return; }
      $('hError').textContent = err.network ? 'L\'historique nécessite une connexion Internet.' : err.message;
    }).finally(function () {
      btn.disabled = false;
      btn.textContent = 'Afficher l\'historique';
    });
  }

  /** Calcule l'historique d'un élève à partir des lignes du Suivi (toutes séances de sa classe). */
  function computeHist(rows, classe, n) {
    var seances = {}, items = [], parMat = {};
    rows.forEach(function (r) {
      if (r.classe !== classe) return;
      var k = r.date + '|' + r.seance;
      if (!seances[k]) seances[k] = { matiere: r.matiere || '' };
      if (String(r.n) !== String(n) || (r.statut !== 'Absent' && r.statut !== 'Retard')) return;
      items.push(r);
    });
    // séances suivies par la classe, par matière (pour le taux d'absence)
    Object.keys(seances).forEach(function (k) {
      var m = seances[k].matiere || '—';
      if (!parMat[m]) parMat[m] = { matiere: m, seances: 0, abs: 0, ret: 0 };
      parMat[m].seances++;
    });
    items.forEach(function (r) {
      var m = r.matiere || '—';
      if (!parMat[m]) parMat[m] = { matiere: m, seances: 0, abs: 0, ret: 0 };
      if (r.statut === 'Absent') parMat[m].abs++; else parMat[m].ret++;
    });
    items.sort(function (a, b) { return b.date.localeCompare(a.date) || a.seance.localeCompare(b.seance); });
    var mats = Object.keys(parMat).map(function (k) { return parMat[k]; })
      .sort(function (a, b) { return (b.abs - a.abs) || (b.ret - a.ret) || a.matiere.localeCompare(b.matiere); });
    var abs = items.filter(function (r) { return r.statut === 'Absent'; }).length;
    var jours = {};
    items.forEach(function (r) { if (r.statut === 'Absent') jours[r.date] = true; });
    return { items: items, matieres: mats, abs: abs, ret: items.length - abs,
             jours: Object.keys(jours).length, seances: Object.keys(seances).length };
  }

  function renderHist(rows) {
    var classe = $('hClasse').value, n = $('hEleve').value;
    var c = ((state.profile && state.profile.classes) || []).filter(function (x) { return x.name === classe; })[0];
    var st = c && c.students.filter(function (x) { return String(x.n) === String(n); })[0];
    var H = computeHist(rows, classe, n);
    state.hist = { classe: classe, n: n, student: st || { n: n, name: '', massar: '' }, from: $('hFrom').value, to: $('hTo').value, H: H };
    $('hXlsxBtn').disabled = false;
    var byDay = {};
    H.items.forEach(function (r) { (byDay[r.date] = byDay[r.date] || []).push(r); });
    var days = Object.keys(byDay).sort().reverse();
    $('hOut').innerHTML =
      '<div class="hist-head"><b>' + esc(st ? st.name : 'N° ' + n) + '</b><span class="muted small">' + esc(classe) + ' · N° ' + esc(n) +
        (st && st.massar ? ' · Massar ' + esc(st.massar) : '') + ' · du ' + fmtDate(state.hist.from) + ' au ' + fmtDate(state.hist.to) + '</span></div>' +
      '<div class="summary">' +
        '<div class="counter c-absent"><b>' + H.abs + '</b><span>Absences</span></div>' +
        '<div class="counter c-retard"><b>' + H.ret + '</b><span>Retards</span></div>' +
        '<div class="counter c-info"><b>' + H.jours + '</b><span>Jours</span></div></div>' +
      (H.seances ? '<h4 class="hist-t">Par matière</h4><div class="table-wrap"><table class="table"><thead><tr><th>Matière</th>' +
        '<th class="num">Abs.</th><th class="num">Ret.</th><th class="num">Séances</th></tr></thead><tbody>' +
        H.matieres.map(function (m) {
          return '<tr><td>' + esc(m.matiere) + '</td><td class="num abs">' + (m.abs || '') + '</td><td class="num ret">' + (m.ret || '') +
            '</td><td class="num">' + m.seances + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '') +
      '<h4 class="hist-t">Détail</h4>' +
      (days.length ? days.map(function (d) {
        return '<div class="hist-day"><div class="hist-date">' + esc(jourOf(d) || 'Dimanche') + ' ' + fmtDate(d) + '</div>' +
          byDay[d].map(function (r) {
            return '<div class="hist-item"><span class="h">' + esc(r.seance) + '</span><span class="m">' + esc(r.matiere || '—') +
              '<small>' + esc(r.prof || '') + '</small></span><span class="chip ' + (r.statut === 'Absent' ? 'absent' : 'retard') + '">' +
              esc(r.statut) + '</span></div>';
          }).join('') + '</div>';
      }).join('') : '<p class="muted center">Aucune absence ni retard sur cette période. 👍</p>');
  }

  function onHistExcel() {
    var h = state.hist;
    if (!h) return;
    var school = CFG.SCHOOL_FR || 'Lycée Al Baroudi';
    var Hd = function (v) { return { v: v, s: 2 }; };
    var rows = [
      [{ v: school + ' — Historique des absences', s: 1 }],
      [{ v: h.student.name + ' · ' + h.classe + ' · N° ' + h.n + (h.student.massar ? ' · Massar ' + h.student.massar : ''), s: 8 }],
      [{ v: 'Du ' + fmtDate(h.from) + ' au ' + fmtDate(h.to) + ' — ' + h.H.abs + ' absence(s), ' + h.H.ret + ' retard(s), ' + h.H.jours + ' jour(s)', s: 8 }],
      [],
      [Hd('Date'), Hd('Jour'), Hd('Séance'), Hd('Matière'), Hd('Professeur'), Hd('Statut')]
    ];
    h.H.items.slice().reverse().forEach(function (r) {
      rows.push([{ v: fmtDate(r.date), s: 6 }, { v: jourOf(r.date), s: 3 }, { v: r.seance, s: 6 }, { v: r.matiere || '', s: 3 },
        { v: r.prof || '', s: 3 }, { v: r.statut, s: r.statut === 'Absent' ? 4 : 5 }]);
    });
    if (!h.H.items.length) rows.push([{ v: 'Aucune absence ni retard sur cette période.', s: 8 }]);
    rows.push([]);
    rows.push([Hd('Matière'), Hd('Absences'), Hd('Retards'), Hd('Séances')]);
    h.H.matieres.forEach(function (m) {
      rows.push([{ v: m.matiere, s: 3 }, { v: m.abs || '', s: m.abs ? 4 : 6 }, { v: m.ret || '', s: m.ret ? 5 : 6 }, { v: m.seances, s: 6 }]);
    });
    var bytes = HodorXLSX.build([{ name: 'Historique', rows: rows, widths: [12, 11, 14, 24, 22, 10], merges: ['A1:F1', 'A2:F2', 'A3:F3'], freeze: { row: 5, col: 0 } }]);
    var safe = String(h.student.name || ('N' + h.n)).replace(/[\\\/:*?"<>|]+/g, '').replace(/\s+/g, '_');
    downloadBlob('Historique_' + h.classe + '_' + h.n + '_' + safe + '.xlsx', bytes,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  function downloadBlob(name, data, type) {
    var url = URL.createObjectURL(new Blob([data], { type: type }));
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function downloadCSV(name, rows) {
    var text = '﻿' + rows.map(function (r) { return r.map(csvCell).join(';'); }).join('\r\n') + '\r\n';
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }

  function exportName(kind) {
    var r = state.report;
    var scope = r.classe || (r.niveau ? r.niveau.replace(/\s+/g, '-') : 'toutes');
    return 'hodor_' + kind + '_' + scope + '_' + r.from + '_' + r.to + '.csv';
  }

  function onExport() {
    if (!state.report) return;
    var rows = [['Date', 'Séance', 'Niveau', 'Classe', 'N°', 'Nom et prénom', 'Code Massar', 'Statut', 'Professeur', 'Matière']];
    state.report.rows.filter(function (r) { return r.statut === 'Absent' || r.statut === 'Retard'; })
      .sort(function (a, b) {
        return a.date.localeCompare(b.date) || a.seance.localeCompare(b.seance) ||
          a.classe.localeCompare(b.classe) || (a.n - b.n);
      })
      .forEach(function (r) {
        rows.push([fmtDate(r.date), r.seance, niveauOf(r.classe), r.classe, r.n, r.name, r.massar, r.statut, r.prof, r.matiere || '']);
      });
    downloadCSV(exportName('absences'), rows);
  }

  function onExportTotals() {
    if (!state.report) return;
    var rows = [['Niveau', 'Classe', 'N°', 'Nom et prénom', 'Code Massar', 'Absences', 'Retards']];
    state.report.computed.totals.forEach(function (t) {
      rows.push([niveauOf(t.classe), t.classe, t.n, t.name, t.massar, t.abs, t.ret]);
    });
    downloadCSV(exportName('totaux'), rows);
  }

  /* ================================================================ */
  /* Compte                                                           */
  /* ================================================================ */

  function renderCompte() {
    if (!state.profile) return;
    $('profName').textContent = state.profile.name;
    $('profMatiere').textContent = state.profile.matiere ? 'Matière : ' + state.profile.matiere : '';
    $('profRole').textContent = state.profile.role === 'admin' ? 'Direction (toutes les classes)' : 'Professeur';
    $('tabDirection').classList.toggle('hidden', state.profile.role !== 'admin');
    renderMyEdt();
    $('profClasses').textContent = 'Classes : ' + state.profile.classes.map(function (c) { return c.name; }).join(', ');
  }

  /* ================================================================ */
  /* Code personnel                                                   */
  /* ================================================================ */

  function showCodeScreen(forced) {
    state.forcedCode = !!forced;
    $('codeTitle').textContent = forced ? 'Bienvenue' + (state.profile ? ', ' + state.profile.name : '') : 'Changer mon code';
    $('codeIntro').textContent = forced ?
      'Première connexion : choisissez un code personnel que vous seul connaissez. Il remplacera le code provisoire donné par la direction.' :
      'Choisissez un nouveau code personnel (6 caractères minimum, sans espace).';
    $('codeCancel').classList.toggle('hidden', forced);
    $('tabbar').classList.toggle('hidden', forced);
    $('newCode1').value = '';
    $('newCode2').value = '';
    $('codeError').textContent = '';
    showScreen('Code');
    setTimeout(function () { $('newCode1').focus(); }, 50);
  }

  function onCodeSubmit(ev) {
    ev.preventDefault();
    var a = $('newCode1').value.trim(), b = $('newCode2').value.trim();
    $('codeError').textContent = '';
    if (a.length < 6 || /\s/.test(a)) { $('codeError').textContent = 'Au moins 6 caractères, sans espace.'; return; }
    if (a !== b) { $('codeError').textContent = 'Les deux codes ne sont pas identiques.'; return; }
    var btn = $('codeBtn');
    btn.disabled = true;
    btn.textContent = 'Enregistrement…';
    var old = state.code;
    api('changeCode', { newCode: a }).then(function () {
      state.code = a;
      localStorage.setItem(LS.code, a);
      state.profile.mustChange = false;
      writeJSON(LS.profile, state.profile);
      // les envois en attente partent désormais avec le nouveau code
      return Q.all().then(function (items) {
        return Promise.all(items.filter(function (it) { return it.code === old; }).map(function (it) {
          it.code = a;
          delete it.error;
          return Q.update(it);
        }));
      });
    }).then(function () {
      toast('Code personnel enregistré ✓', 'ok', 3500);
      if (state.forcedCode) startApp();
      else { $('tabbar').classList.remove('hidden'); showScreen('Compte'); }
    }).catch(function (err) {
      if (err.auth) { logout(true); return; }
      $('codeError').textContent = err.network ? 'Pas de connexion : réessayez avec Internet.' : err.message;
    }).finally(function () {
      btn.disabled = false;
      btn.textContent = 'Enregistrer mon code';
    });
  }

  /* ================================================================ */
  /* Direction : gestion des professeurs                              */
  /* ================================================================ */

  /** Code provisoire proposé : 1re lettre du prénom + nom, en minuscules, + @2027. */
  function suggestCode(name) {
    var words = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z\s-]/g, '').split(/[\s-]+/).filter(function (w) { return w; });
    var base = words.length >= 2 ? words[0].charAt(0) + words.slice(1).join('') : (words[0] || '');
    if (base.length < 3) base = 'prof' + Math.floor(10 + Math.random() * 89);
    return base + '@' + (Number(today().slice(0, 4)) + 1);
  }

  function loadProfs() {
    var box = $('profList');
    if (!state.profsData) box.innerHTML = '<p class="muted">Chargement…</p>';
    return api('profs').then(function (res) {
      state.profsData = res;
      renderProfs();
    }).catch(function (err) {
      if (err.auth) { logout(true); return; }
      box.innerHTML = '<p class="muted">' + (err.network ? 'Connexion nécessaire pour gérer les professeurs.' : esc(err.message)) + '</p>';
    });
  }

  function renderProfs() {
    var list = state.profsData.profs.slice().sort(function (a, b) {
      return (a.role === b.role ? 0 : a.role === 'admin' ? -1 : 1) || a.name.localeCompare(b.name);
    });
    $('profList').innerHTML = list.map(function (p) {
      var classes = p.role === 'admin' || p.classes.indexOf('*') >= 0 ? 'Toutes les classes' : p.classes.join(', ');
      return '<div class="prof-item"><div><b>' + esc(p.name) + (p.self ? ' <span class="muted small" style="display:inline">(vous)</span>' : '') + '</b>' +
        '<span class="muted small">' + (p.matiere ? esc(p.matiere) + ' · ' : '') + esc(classes) + '</span>' +
        (p.role === 'admin' ? '<span class="tag admin">Direction</span> ' : '') +
        (p.personal ? '<span class="tag ok">Code personnel</span>' : '<span class="tag temp">Code provisoire</span>') +
        '</div><button type="button" class="btn-outline btn-small-x" data-prof="' + p.row + '">Modifier</button></div>';
    }).join('') || '<p class="muted">Aucun professeur.</p>';
  }

  function openProfModal(p) {
    state.editProf = p;
    var all = (state.profsData && state.profsData.classes) || [];
    $('pmTitle').textContent = p ? 'Modifier : ' + p.name : 'Nouveau professeur';
    $('pmName').value = p ? p.name : '';
    var mat = p ? (p.matiere || '') : '';
    var msel = $('pmMatiere');
    // matière ancienne / hors liste : on la garde comme option
    Array.prototype.forEach.call(msel.querySelectorAll('option[data-extra]'), function (o) { o.remove(); });
    if (mat && !Array.prototype.some.call(msel.options, function (o) { return o.value === mat; })) {
      var o = document.createElement('option');
      o.value = mat; o.textContent = mat; o.setAttribute('data-extra', '1');
      msel.appendChild(o);
    }
    msel.value = mat;
    $('pmRole').value = p ? p.role : 'prof';
    $('pmClassesWrap').classList.toggle('hidden', $('pmRole').value === 'admin');
    $('pmClasses').innerHTML = byNiveau(all).map(function (g) {
      return '<p class="niv-title">' + esc(g.niveau) + '</p>' + g.classes.map(function (c) {
        var on = p && (p.classes.indexOf(c) >= 0 || p.classes.indexOf('*') >= 0);
        return '<label><input type="checkbox" value="' + esc(c) + '"' + (on ? ' checked' : '') + '> ' + esc(c) + '</label>';
      }).join('');
    }).join('');
    $('pmCode').value = '';
    $('pmCodeLabel').textContent = p ? 'Nouveau code provisoire (si oubli)' : 'Code provisoire';
    $('pmCodeHelp').textContent = p ? 'Laissez vide pour ne pas changer son code.' :
      'À communiquer au professeur. Il devra le changer à sa première connexion.';
    $('pmDelete').classList.toggle('hidden', !p || p.self);
    $('pmError').textContent = '';
    $('profModal').classList.remove('hidden');
  }

  function closeProfModal() {
    $('profModal').classList.add('hidden');
    state.editProf = null;
  }

  function onProfSave(ev) {
    ev.preventDefault();
    var p = state.editProf;
    var role = $('pmRole').value;
    var classes = role === 'admin' ? ['*'] :
      Array.prototype.map.call($('pmClasses').querySelectorAll('input:checked'), function (i) { return i.value; });
    var code = $('pmCode').value.trim();
    $('pmError').textContent = '';
    if (!$('pmName').value.trim()) { $('pmError').textContent = 'Le nom est obligatoire.'; return; }
    if (!classes.length) { $('pmError').textContent = 'Cochez au moins une classe.'; return; }
    if (!p && !code) { $('pmError').textContent = 'Indiquez un code provisoire (bouton « Proposer »).'; return; }
    var body = {
      name: $('pmName').value.trim(), matiere: $('pmMatiere').value.trim(), role: role, classes: classes
    };
    if (code) body.profCode = code;
    if (p) { body.row = p.row; body.origName = p.name; }
    $('pmSave').disabled = true;
    api('saveProf', body).then(function () {
      closeProfModal();
      toast(code ? 'Enregistré ✓ Code provisoire : ' + code : 'Enregistré ✓', 'ok', code ? 6000 : 2500);
      loadProfs();
      if (p && p.self) refreshProfile(false);
    }).catch(function (err) {
      $('pmError').textContent = err.network ? 'Pas de connexion.' : err.message;
    }).finally(function () { $('pmSave').disabled = false; });
  }

  function onProfDelete() {
    var p = state.editProf;
    if (!p || !confirm('Supprimer ' + p.name + ' ? Son code ne fonctionnera plus. Les absences déjà enregistrées sont conservées.')) return;
    api('deleteProf', { row: p.row, origName: p.name }).then(function () {
      closeProfModal();
      toast('Professeur supprimé', 'ok');
      loadProfs();
    }).catch(function (err) {
      $('pmError').textContent = err.network ? 'Pas de connexion.' : err.message;
    });
  }


  /* ================================================================ */
  /* Emploi du temps du professeur (Compte)                           */
  /* ================================================================ */

  function renderMyEdt() {
    var edt = (state.profile && state.profile.edt) || [];
    $('myEdtCard').classList.toggle('hidden', !edt.length);
    $('myEdt').innerHTML = JOURS.map(function (j) {
      var day = edt.filter(function (e) { return e.jour === j; })
        .sort(function (a, b) { return SEANCES.indexOf(a.seance) - SEANCES.indexOf(b.seance); });
      if (!day.length) return '';
      return '<p class="edt-day">' + j + '</p>' + day.map(function (e) {
        return '<div class="edt-item"><span class="h">' + esc(e.seance.slice(0, 5)) + '</span><span class="m"><b>' +
          esc(e.classe) + '</b><small>' + esc(e.seance) + '</small></span></div>';
      }).join('');
    }).join('');
  }

  /* ================================================================ */
  /* Direction : tableau de bord, emploi du temps, feuille du jour    */
  /* ================================================================ */

  function setDirPane(name) {
    state.dirPane = name;
    ['Jour', 'Edt', 'Profs'].forEach(function (p) {
      $('dir' + p).classList.toggle('hidden', p !== name);
    });
    document.querySelectorAll('.seg-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-dir') === name);
    });
    if (name === 'Jour') { loadDashboard(); fillFeuilleClasses(); }
    if (name === 'Edt') loadEdtAdmin();
    if (name === 'Profs') loadProfs();
  }

  function dirError(box, err) {
    if (err.auth) { logout(true); return; }
    box.innerHTML = '<p class="muted">' + (err.network ? 'Connexion nécessaire.' : esc(err.message)) + '</p>';
  }

  function loadDashboard() {
    var date = $('dashDate').value || today();
    var box = $('dashList');
    box.innerHTML = '<p class="muted">Chargement…</p>';
    api('dashboard', { date: date }).then(function (res) {
      if ($('dashDate').value !== date && $('dashDate').value) return;
      renderDashboard(res);
    }).catch(function (err) { dirError(box, err); });
  }

  function renderDashboard(res) {
    var isToday = res.date === today();
    var now = nowMinutes();
    var done = 0, todo = 0, abs = 0;
    $('dashList').innerHTML = res.slots.map(function (s) {
      var end = toMin(s.seance.split('-')[1]);
      var cls, st;
      if (s.appel) {
        done++;
        abs += s.appel.absents;
        cls = 'done';
        st = s.appel.absents || s.appel.retards ?
          '✔ ' + s.appel.absents + ' abs.' + (s.appel.retards ? '<br>' + s.appel.retards + ' ret.' : '') : '✔ Tous présents';
      } else {
        todo++;
        var past = res.date < today() || (isToday && now >= end);
        cls = past ? 'late' : 'todo';
        st = past ? '✖ Appel non fait' : 'À venir';
      }
      return '<div class="slot ' + cls + '"><span class="h">' + esc(s.seance.slice(0, 5)) + '</span><span class="m"><b>' +
        esc(s.classe) + (s.planned ? '' : ' <span class="muted small" style="display:inline">(hors EDT)</span>') + '</b>' +
        '<span class="muted small">' + esc(s.prof || '—') + (s.matiere ? ' · ' + esc(s.matiere) : '') + '</span></span>' +
        '<span class="st">' + st + '</span></div>';
    }).join('') || '<p class="muted center">Aucun cours prévu ni appel enregistré ce jour.</p>';
    $('dashDone').textContent = done;
    $('dashTodo').textContent = todo;
    $('dashAbs').textContent = abs;
    $('dashInfo').textContent = (res.jour || 'Dimanche') + ' ' + fmtDate(res.date);
  }

  /* ---------- Feuille d'absences du jour ---------- */

  function fillFeuilleClasses() {
    var names = ((state.profile && state.profile.classes) || []).map(function (c) { return c.name; });
    var sel = $('fClasse'), cur = sel.value;
    sel.innerHTML = '<option value="">Toutes</option>' + byNiveau(names).map(function (g) {
      return '<optgroup label="' + esc(g.niveau) + '">' + g.classes.map(function (c) {
        return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
    if (cur && names.indexOf(cur) >= 0) sel.value = cur;
  }

  function feuilleParams() {
    return { date: $('dashDate').value || today(), periode: $('fPeriode').value, classe: $('fClasse').value };
  }

  function onFeuilleShow() {
    var box = $('feuilleOut');
    box.innerHTML = '<p class="muted">Chargement…</p>';
    api('feuille', feuilleParams()).then(function (res) {
      box.innerHTML = res.blocks.map(renderFeuilleBlock).join('') ||
        '<p class="muted center">Aucune classe.</p>';
    }).catch(function (err) { dirError(box, err); });
  }

  function renderFeuilleBlock(b) {
    if (!b.cols.length) {
      return '<h3>' + esc(b.classe) + '</h3><p class="muted">Aucun cours ni appel sur cette période.</p>';
    }
    var head = '<tr><th rowspan="3">N°</th><th rowspan="3">Élève</th>' + b.cols.map(function (c) {
      return '<th class="fc">' + esc(c.seance) + '</th>';
    }).join('') + '<th rowspan="3" class="fc">Total<br>abs.</th></tr>' +
      '<tr>' + b.cols.map(function (c) { return '<th class="fc mat">' + esc(c.matiere || '—') + '</th>'; }).join('') + '</tr>' +
      '<tr>' + b.cols.map(function (c) {
        return '<th class="fc prof">' + esc(c.prof || '—') + (c.done ? '' : '<br><span class="q-err">non fait</span>') + '</th>';
      }).join('') + '</tr>';
    var body = b.students.map(function (s) {
      return '<tr><td>' + s.n + '</td><td>' + esc(s.name) + '</td>' + s.cells.map(function (v) {
        return '<td class="fc ' + (v === 'A' ? 'abs' : v === 'R' ? 'ret' : '') + '">' + esc(v) + '</td>';
      }).join('') + '<td class="fc abs"><b>' + (s.abs || '') + '</b></td></tr>';
    }).join('');
    return '<h3>' + esc(b.classe) + ' <span class="muted small" style="display:inline">· ' + esc(b.niveau) + '</span></h3>' +
      '<div class="table-wrap feuille"><table class="table"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
  }

  function onFeuilleSheet() {
    var btn = $('fSheetBtn');
    btn.disabled = true;
    btn.textContent = 'Création…';
    // fenêtre ouverte tout de suite (sinon bloquée par le navigateur après l'attente)
    var win = window.open('', '_blank');
    api('feuilleSheet', feuilleParams()).then(function (res) {
      toast('Feuille « ' + res.sheet + ' » créée ✓', 'ok', 4000);
      if (win) win.location.href = res.url; else window.location.href = res.url;
    }).catch(function (err) {
      if (win) win.close();
      if (err.auth) { logout(true); return; }
      toast(err.network ? 'Connexion nécessaire.' : err.message, 'err', 5000);
    }).finally(function () {
      btn.disabled = false;
      btn.textContent = 'Créer dans Google Sheets';
    });
  }

  /* ---------- Feuille d'absences : fichier Excel (.xlsx) ---------- */

  var PERIODE_LABEL = { matin: 'Matin (8h-12h)', apres: 'Après-midi (14h-18h)', jour: 'Journée' };
  var PERIODE_FILE = { matin: 'matin', apres: 'apres-midi', jour: 'journee' };

  function feuilleWorkbook(res) {
    var school = (CFG.SCHOOL_FR || 'Lycée Al Baroudi');
    var sub = (res.jour || '') + ' ' + fmtDate(res.date) + ' · ' + PERIODE_LABEL[res.periode];
    var H = function (v) { return { v: v, s: 2 }; };
    var sheets = [];

    // 1) Résumé : tous les élèves absents ou en retard, toutes classes
    var sum = [[{ v: school + ' — Absences du ' + fmtDate(res.date), s: 1 }], [{ v: sub, s: 8 }], [],
      [H('Classe'), H('N°'), H('Code Massar'), H('Nom et prénom'), H('Heures d\'absence (matière)'), H('Heures de retard (matière)'), H('Total A'), H('Total R')]];
    var nonFaits = [];
    res.blocks.forEach(function (b) {
      b.cols.forEach(function (c) { if (!c.done) nonFaits.push(b.classe + ' ' + c.seance + (c.matiere ? ' (' + c.matiere + ')' : '')); });
      b.students.forEach(function (st) {
        if (!st.abs && !st.ret) return;
        var hrs = function (code) {
          return b.cols.filter(function (c, i) { return st.cells[i] === code; })
            .map(function (c) { return c.seance.replace(':00-', 'h-').replace(':00', 'h') + (c.matiere ? ' ' + c.matiere : ''); }).join(' ; ');
        };
        sum.push([{ v: b.classe, s: 3 }, { v: st.n, s: 6 }, { v: st.massar || '', s: 3 }, { v: st.name, s: 3 },
          { v: hrs('A'), s: 3 }, { v: hrs('R'), s: 3 }, { v: st.abs || '', s: st.abs ? 4 : 6 }, { v: st.ret || '', s: st.ret ? 5 : 6 }]);
      });
    });
    if (sum.length === 4) sum.push([{ v: 'Aucune absence ni retard sur cette période.', s: 8 }]);
    if (nonFaits.length) { sum.push([]); sum.push([{ v: 'Appels non faits : ' + nonFaits.join(' · '), s: 8 }]); }
    sheets.push({ name: 'Résumé', rows: sum, widths: [11, 6, 14, 30, 40, 30, 8, 8], merges: ['A1:H1', 'A2:H2'], freeze: { row: 4, col: 0 } });

    // 2) Une feuille par classe : élèves × heures, matière et professeur au-dessus de chaque heure
    res.blocks.forEach(function (b) {
      var n = b.cols.length, last = HodorXLSX.colName(3 + n + 1);
      var rows = [
        [{ v: school + ' — ' + b.classe + ' (' + b.niveau + ')', s: 1 }],
        [{ v: sub, s: 8 }],
        [],
        [H('N°'), H('Code Massar'), H('Nom et prénom')].concat(b.cols.map(function (c) { return H(c.seance); }), [H('Total A'), H('Total R')]),
        [{ v: '', s: 2 }, { v: '', s: 2 }, { v: 'Matière', s: 7 }].concat(b.cols.map(function (c) { return { v: c.matiere || '—', s: 7 }; }), [{ v: '', s: 2 }, { v: '', s: 2 }]),
        [{ v: '', s: 2 }, { v: '', s: 2 }, { v: 'Professeur', s: 9 }].concat(b.cols.map(function (c) {
          return { v: (c.prof || '—') + (c.done ? '' : ' (appel non fait)'), s: 9 };
        }), [{ v: '', s: 2 }, { v: '', s: 2 }])
      ];
      b.students.forEach(function (st) {
        rows.push([{ v: st.n, s: 6 }, { v: st.massar || '', s: 3 }, { v: st.name, s: 3 }].concat(st.cells.map(function (v) {
          return { v: v, s: v === 'A' ? 4 : v === 'R' ? 5 : v === '?' ? 9 : 6 };
        }), [{ v: st.abs || '', s: st.abs ? 4 : 6 }, { v: st.ret || '', s: st.ret ? 5 : 6 }]));
      });
      if (!n) rows.push([{ v: 'Aucun cours ni appel sur cette période.', s: 8 }]);
      rows.push([]);
      rows.push([{ v: 'A = absent · R = retard · ? = appel non fait', s: 8 }]);
      sheets.push({
        name: b.classe, rows: rows,
        widths: [6, 14, 30].concat(b.cols.map(function () { return 16; }), [8, 8]),
        merges: ['A1:' + last + '1', 'A2:' + last + '2', 'A4:A6', 'B4:B6'].concat(n ? [
          HodorXLSX.colName(3 + n) + '4:' + HodorXLSX.colName(3 + n) + '6', last + '4:' + last + '6'] : []),
        freeze: { row: 6, col: 3 }
      });
    });
    return HodorXLSX.build(sheets);
  }

  function onFeuilleExcel() {
    var btn = $('fXlsxBtn');
    var params = feuilleParams();
    btn.disabled = true;
    btn.textContent = 'Préparation…';
    api('feuille', params).then(function (res) {
      var bytes = feuilleWorkbook(res);
      var name = 'Absences_' + res.date + '_' + PERIODE_FILE[res.periode] + (params.classe ? '_' + params.classe : '') + '.xlsx';
      var blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
      toast('Fichier Excel téléchargé ✓', 'ok');
    }).catch(function (err) {
      if (err.auth) { logout(true); return; }
      toast(err.network ? 'Connexion nécessaire.' : err.message, 'err', 5000);
    }).finally(function () {
      btn.disabled = false;
      btn.textContent = 'Télécharger Excel';
    });
  }

  /* ---------- Emploi du temps (gestion) ---------- */

  function loadEdtAdmin() {
    var box = $('edtList');
    if (!state.edtData) box.innerHTML = '<p class="muted">Chargement…</p>';
    return api('edt').then(function (res) {
      state.edtData = res;
      var fc = $('edtFilterClasse'), fp = $('edtFilterProf');
      var cc = fc.value, cp = fp.value;
      fc.innerHTML = '<option value="">Toutes</option>' + byNiveau(res.classes).map(function (g) {
        return '<optgroup label="' + esc(g.niveau) + '">' + g.classes.map(function (c) {
          return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
        }).join('') + '</optgroup>';
      }).join('');
      fp.innerHTML = '<option value="">Tous</option>' + res.profs.filter(function (p) { return p.role !== 'admin'; })
        .map(function (p) { return '<option value="' + esc(p.name) + '">' + esc(p.name) + '</option>'; }).join('');
      if (cc) fc.value = cc;
      if (cp) fp.value = cp;
      renderEdtAdmin();
    }).catch(function (err) { dirError(box, err); });
  }

  function edtKey(e) { return [e.jour, e.seance, e.classe, e.prof].join('|'); }

  function renderEdtAdmin() {
    var d = state.edtData;
    if (!d) return;
    var fc = $('edtFilterClasse').value, fp = $('edtFilterProf').value;
    var list = d.edt.filter(function (e) {
      return (!fc || e.classe === fc) && (!fp || e.prof.toLowerCase() === fp.toLowerCase());
    });
    $('edtList').innerHTML = JOURS.map(function (j) {
      var day = list.filter(function (e) { return e.jour === j; }).sort(function (a, b) {
        return SEANCES.indexOf(a.seance) - SEANCES.indexOf(b.seance) || a.classe.localeCompare(b.classe);
      });
      if (!day.length) return '';
      return '<p class="edt-day">' + j + '</p>' + day.map(function (e) {
        return '<button type="button" class="edt-item" data-edt="' + e.row + '"><span class="h">' + esc(e.seance.slice(0, 5)) +
          '</span><span class="m"><b>' + esc(e.classe) + ' · ' + esc(e.prof) + '</b><small>' +
          esc(e.seance) + (e.matiere ? ' · ' + esc(e.matiere) : '') + '</small></span><span class="muted">✎</span></button>';
      }).join('');
    }).join('') || '<p class="muted center">Aucun cours. Ajoutez le premier avec « + Ajouter un cours ».</p>';
  }

  function openEdtModal(e) {
    var d = state.edtData;
    if (!d) return;
    state.editEdt = e;
    var opt = function (v, label) { return '<option value="' + esc(v) + '">' + esc(label || v) + '</option>'; };
    $('emJour').innerHTML = JOURS.map(function (j) { return opt(j); }).join('');
    $('emSeance').innerHTML = SEANCES.map(function (s) { return opt(s); }).join('');
    $('emClasse').innerHTML = byNiveau(d.classes).map(function (g) {
      return '<optgroup label="' + esc(g.niveau) + '">' + g.classes.map(function (c) { return opt(c); }).join('') + '</optgroup>';
    }).join('');
    $('emProf').innerHTML = d.profs.filter(function (p) { return p.role !== 'admin'; }).map(function (p) {
      return opt(p.name, p.name + (p.matiere ? ' — ' + p.matiere : ''));
    }).join('');
    var fc = $('edtFilterClasse').value, fp = $('edtFilterProf').value;
    $('emJour').value = e ? e.jour : (jourOf(today()) || 'Lundi');
    $('emSeance').value = e ? e.seance : SEANCES[0];
    $('emClasse').value = e ? e.classe : (fc || d.classes[0] || '');
    if (e || fp) $('emProf').value = e ? e.prof : fp;
    $('emTitle').textContent = e ? 'Modifier le cours' : 'Nouveau cours';
    $('emDelete').classList.toggle('hidden', !e);
    $('emError').textContent = '';
    $('edtModal').classList.remove('hidden');
  }

  function onEdtSave(ev) {
    ev.preventDefault();
    var e = state.editEdt;
    if (!$('emProf').value) { $('emError').textContent = 'Ajoutez d\'abord des professeurs (onglet Professeurs).'; return; }
    var body = { jour: $('emJour').value, seance: $('emSeance').value, classe: $('emClasse').value, prof: $('emProf').value };
    if (e) { body.row = e.row; body.origKey = edtKey(e); }
    $('emSave').disabled = true;
    api('saveEdt', body).then(function () {
      $('edtModal').classList.add('hidden');
      toast('Cours enregistré ✓', 'ok');
      loadEdtAdmin();
    }).catch(function (err) {
      $('emError').textContent = err.network ? 'Pas de connexion.' : err.message;
    }).finally(function () { $('emSave').disabled = false; });
  }

  function onEdtDelete() {
    var e = state.editEdt;
    if (!e || !confirm('Supprimer ce cours de l\'emploi du temps ?')) return;
    api('deleteEdt', { row: e.row, origKey: edtKey(e) }).then(function () {
      $('edtModal').classList.add('hidden');
      toast('Cours supprimé', 'ok');
      loadEdtAdmin();
    }).catch(function (err) {
      $('emError').textContent = err.network ? 'Pas de connexion.' : err.message;
    });
  }


  /* ================================================================ */
  /* Installation                                                     */
  /* ================================================================ */

  var deferredPrompt = null;
  function isStandalone() {
    return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  }
  function setupInstall() {
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredPrompt = e;
      $('installBar').classList.remove('hidden');
      $('installBtn2').classList.remove('hidden');
    });
    window.addEventListener('appinstalled', function () {
      deferredPrompt = null;
      $('installBar').classList.add('hidden');
      $('installBtn2').classList.add('hidden');
      toast('Application installée ✓', 'ok');
    });
    var install = function () {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      deferredPrompt.userChoice.finally(function () {
        deferredPrompt = null;
        $('installBar').classList.add('hidden');
        $('installBtn2').classList.add('hidden');
      });
    };
    $('installBtn').addEventListener('click', install);
    $('installBtn2').addEventListener('click', install);

    var ua = navigator.userAgent || '';
    var isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (isIOS && !isStandalone() && !localStorage.getItem(LS.iosHint)) $('iosHint').classList.remove('hidden');
    $('iosClose').addEventListener('click', function () {
      localStorage.setItem(LS.iosHint, '1');
      $('iosHint').classList.add('hidden');
    });
  }

  /* ================================================================ */
  /* Démarrage                                                        */
  /* ================================================================ */

  function init() {
    $('appVersion').textContent = VERSION;
    $('yearLabel').textContent = CFG.YEAR || '2026-2027';
    $('selSeance').innerHTML = SEANCES.map(function (s) {
      return '<option value="' + s + '">' + s + '</option>';
    }).join('');
    $('configWarning').classList.toggle('hidden', apiConfigured());

    $('loginForm').addEventListener('submit', onLogin);
    $('studentList').addEventListener('click', onStudentTap);
    ['selClasse', 'selDate', 'selSeance'].forEach(function (id) {
      $(id).addEventListener('focus', rememberSelectors);
      $(id).addEventListener('change', onSelectorChange);
    });
    $('sendBtn').addEventListener('click', onSend);
    $('syncBtn').addEventListener('click', function () { sync(true); });
    $('reportBtn').addEventListener('click', onReport);
    $('repNiveau').addEventListener('change', fillRepClasses);
    $('exportBtn').addEventListener('click', onExport);
    $('exportTotBtn').addEventListener('click', onExportTotals);
    $('histBtn').addEventListener('click', function () { openHist({ from: schoolYearStart(), to: today() }); });
    $('totTable').addEventListener('click', function (ev) {
      var tr = ev.target.closest('tr[data-n]');
      if (!tr || !state.report) return;
      openHist({ classe: tr.getAttribute('data-classe'), n: tr.getAttribute('data-n'),
                 from: state.report.from, to: state.report.to, rows: state.report.rows });
    });
    $('hClasse').addEventListener('change', function () { fillHistEleves(); $('hOut').innerHTML = ''; $('hXlsxBtn').disabled = true; });
    $('hEleve').addEventListener('change', function () { $('hOut').innerHTML = ''; $('hXlsxBtn').disabled = true; });
    $('hShowBtn').addEventListener('click', onHistShow);
    $('hXlsxBtn').addEventListener('click', onHistExcel);
    $('hClose').addEventListener('click', closeHist);
    $('histModal').addEventListener('click', function (ev) { if (ev.target.id === 'histModal') closeHist(); });
    $('refreshBtn').addEventListener('click', function () { refreshProfile(true); });
    $('logoutBtn').addEventListener('click', function () { logout(false); });
    $('changeCodeBtn').addEventListener('click', function () { showCodeScreen(false); });
    $('codeForm').addEventListener('submit', onCodeSubmit);
    $('codeCancel').addEventListener('click', function () { showScreen('Compte'); });
    $('showCode').addEventListener('change', function () {
      var t = $('showCode').checked ? 'text' : 'password';
      $('newCode1').type = t; $('newCode2').type = t;
    });
    $('addProfBtn').addEventListener('click', function () { openProfModal(null); });
    $('profList').addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-prof]');
      if (!b || !state.profsData) return;
      var row = Number(b.getAttribute('data-prof'));
      openProfModal(state.profsData.profs.filter(function (p) { return p.row === row; })[0] || null);
    });
    $('profForm').addEventListener('submit', onProfSave);
    document.querySelectorAll('.seg-btn').forEach(function (b) {
      b.addEventListener('click', function () { setDirPane(b.getAttribute('data-dir')); });
    });
    $('dashBtn').addEventListener('click', loadDashboard);
    $('fShowBtn').addEventListener('click', onFeuilleShow);
    $('fSheetBtn').addEventListener('click', onFeuilleSheet);
    $('fXlsxBtn').addEventListener('click', onFeuilleExcel);
    $('dashDate').addEventListener('change', loadDashboard);
    $('edtFilterClasse').addEventListener('change', function () { $('edtFilterProf').value = ''; renderEdtAdmin(); });
    $('edtFilterProf').addEventListener('change', function () { $('edtFilterClasse').value = ''; renderEdtAdmin(); });
    $('addEdtBtn').addEventListener('click', function () { openEdtModal(null); });
    $('edtList').addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-edt]');
      if (!b || !state.edtData) return;
      var row = Number(b.getAttribute('data-edt'));
      openEdtModal(state.edtData.edt.filter(function (e) { return e.row === row; })[0] || null);
    });
    $('edtForm').addEventListener('submit', onEdtSave);
    $('emCancel').addEventListener('click', function () { $('edtModal').classList.add('hidden'); });
    $('emDelete').addEventListener('click', onEdtDelete);
    $('pmCancel').addEventListener('click', closeProfModal);
    $('pmDelete').addEventListener('click', onProfDelete);
    $('pmSuggest').addEventListener('click', function () { $('pmCode').value = suggestCode($('pmName').value); });
    $('pmRole').addEventListener('change', function () {
      $('pmClassesWrap').classList.toggle('hidden', $('pmRole').value === 'admin');
    });
    $('queueList').addEventListener('click', function (ev) {
      var id = ev.target.getAttribute && ev.target.getAttribute('data-del');
      if (!id || !confirm('Supprimer cet envoi en attente ? Il ne sera jamais envoyé.')) return;
      Q.remove(id).then(updatePending).then(function () { if (!state.dirty) loadSession(); });
    });
    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () { showScreen(t.getAttribute('data-tab')); });
    });

    window.addEventListener('online', function () { updateNet(); sync(false); });
    window.addEventListener('offline', updateNet);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') sync(false);
    });
    window.addEventListener('beforeunload', function (e) {
      if (state.dirty) { e.preventDefault(); e.returnValue = ''; }
    });
    setInterval(function () { sync(false); }, 60000);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
      navigator.serviceWorker.addEventListener('message', function (ev) {
        if (ev.data && ev.data.type === 'queue-changed') updatePending();
      });
    }

    setupInstall();
    updateNet();
    // hauteur réelle de l'en-tête (pour les compteurs collants)
    var header = document.querySelector('.topbar');
    var setH = function () { document.documentElement.style.setProperty('--header-h', header.offsetHeight + 'px'); };
    setH();
    if (window.ResizeObserver) new ResizeObserver(setH).observe(header);

    state.code = localStorage.getItem(LS.code);
    state.profile = readJSON(LS.profile, null);
    if (state.code && state.profile && state.profile.mustChange) {
      showCodeScreen(true);
      if (navigator.onLine) refreshProfile(false);
    } else if (state.code && state.profile) {
      startApp();
      updatePending().then(function () { return sync(false); });
      if (navigator.onLine) refreshProfile(false);
    } else {
      showScreen('Login');
      updatePending();
    }
  }

  // Exposé pour les tests
  self.Hodor = { autoSeance: autoSeance, computeReport: computeReport, suggestCode: suggestCode, niveauOf: niveauOf, jourOf: jourOf, computeHist: computeHist, version: VERSION };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
