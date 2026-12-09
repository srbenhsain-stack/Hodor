/* Hodor · حضور — application */
(function () {
  'use strict';

  var VERSION = '1.0.0';
  var CFG = self.HODOR_CONFIG || {};
  var API_URL = CFG.API_URL || '';
  var TZ = 'Africa/Casablanca';
  var Q = self.HodorQueue;

  var SEANCES = ['08:30-09:30', '09:30-10:30', '10:30-11:30', '11:30-12:30',
                 '14:30-15:30', '15:30-16:30', '16:30-17:30', '17:30-18:30'];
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
      name: res.prof.name, role: res.prof.role, classes: res.classes, updated: Date.now()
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
      startApp();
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
    state.marks = {};
    state.dirty = false;
    $('tabbar').classList.add('hidden');
    showScreen('Login');
  }

  /* ================================================================ */
  /* Navigation                                                       */
  /* ================================================================ */

  function showScreen(name) {
    ['Login', 'Appel', 'Suivi', 'Compte'].forEach(function (s) {
      $('screen' + s).classList.toggle('hidden', s !== name);
    });
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-tab') === name);
    });
    if (name !== 'Login') state.tab = name;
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
    $('fromDate').value = monthStart();
    $('toDate').value = today();
    renderCompte();
    showScreen('Appel');
    loadSession();
  }

  function hasClass(name) {
    return state.profile && state.profile.classes.some(function (c) { return c.name === name; });
  }

  function fillClassSelects() {
    var classes = (state.profile && state.profile.classes) || [];
    var sel = $('selClasse'), cur = sel.value;
    sel.innerHTML = classes.map(function (c) {
      return '<option value="' + esc(c.name) + '">' + esc(c.name) + ' (' + c.students.length + ')</option>';
    }).join('');
    if (cur && hasClass(cur)) sel.value = cur;

    var rep = $('repClasse'), rcur = rep.value;
    rep.innerHTML = (classes.length > 1 ? '<option value="">Toutes mes classes</option>' : '') +
      classes.map(function (c) { return '<option value="' + esc(c.name) + '">' + esc(c.name) + '</option>'; }).join('');
    if (rcur !== undefined && (rcur === '' || hasClass(rcur))) rep.value = rcur;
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
    return '✔ Appel déjà enregistré' + (info.prof ? ' par <b>' + esc(info.prof) + '</b>' : '') +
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
    rememberSelectors();
    loadSession();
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
    api('report', { from: from, to: to, classe: $('repClasse').value }).then(function (res) {
      state.report = { from: from, to: to, classe: $('repClasse').value, rows: res.rows };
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
      if (!sessions[sk]) sessions[sk] = { date: r.date, seance: r.seance, classe: r.classe, prof: r.prof, items: [] };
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
      return '<tr><td>' + esc(t.name) + '<span class="sub">N° ' + t.n + (t.massar ? ' · ' + esc(t.massar) : '') + '</span></td>' +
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
        esc(s.classe) + '</span></div><div class="sess-meta">' + esc(s.prof) + '</div><div class="chips">' + chips + '</div></div>';
    }).join('') : '<p class="muted center">Aucune séance enregistrée sur la période.</p>';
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
    return 'hodor_' + kind + '_' + (r.classe || 'toutes') + '_' + r.from + '_' + r.to + '.csv';
  }

  function onExport() {
    if (!state.report) return;
    var rows = [['Date', 'Séance', 'Classe', 'N°', 'Nom et prénom', 'Code Massar', 'Statut', 'Professeur']];
    state.report.rows.filter(function (r) { return r.statut === 'Absent' || r.statut === 'Retard'; })
      .sort(function (a, b) {
        return a.date.localeCompare(b.date) || a.seance.localeCompare(b.seance) ||
          a.classe.localeCompare(b.classe) || (a.n - b.n);
      })
      .forEach(function (r) {
        rows.push([fmtDate(r.date), r.seance, r.classe, r.n, r.name, r.massar, r.statut, r.prof]);
      });
    downloadCSV(exportName('absences'), rows);
  }

  function onExportTotals() {
    if (!state.report) return;
    var rows = [['Classe', 'N°', 'Nom et prénom', 'Code Massar', 'Absences', 'Retards']];
    state.report.computed.totals.forEach(function (t) {
      rows.push([t.classe, t.n, t.name, t.massar, t.abs, t.ret]);
    });
    downloadCSV(exportName('totaux'), rows);
  }

  /* ================================================================ */
  /* Compte                                                           */
  /* ================================================================ */

  function renderCompte() {
    if (!state.profile) return;
    $('profName').textContent = state.profile.name;
    $('profRole').textContent = state.profile.role === 'admin' ? 'Administration (toutes les classes)' : 'Professeur';
    $('profClasses').textContent = 'Classes : ' + state.profile.classes.map(function (c) { return c.name; }).join(', ');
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
    $('exportBtn').addEventListener('click', onExport);
    $('exportTotBtn').addEventListener('click', onExportTotals);
    $('refreshBtn').addEventListener('click', function () { refreshProfile(true); });
    $('logoutBtn').addEventListener('click', function () { logout(false); });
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
    if (state.code && state.profile) {
      startApp();
      updatePending().then(function () { return sync(false); });
      if (navigator.onLine) refreshProfile(false);
    } else {
      showScreen('Login');
      updatePending();
    }
  }

  // Exposé pour les tests
  self.Hodor = { autoSeance: autoSeance, computeReport: computeReport, version: VERSION };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
