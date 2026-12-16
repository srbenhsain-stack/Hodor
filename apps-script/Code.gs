/**
 * Hodor · حضور — Backend Google Apps Script
 * Lycée Al Baroudi (ثانوية البارودي) — 2026-2027
 *
 * API : doPost reçoit un JSON {action, code, ...} envoyé en text/plain.
 * Actions : login, session, submit, report.
 * Le code du professeur est vérifié sur le serveur à CHAQUE requête.
 */

var TZ = 'Africa/Casablanca';
var VERSION = '1.2.0';

var SHEET_ELEVES = 'Élèves';
var SHEET_PROFS = 'Professeurs';
var SHEET_ABS = 'Absences';
var SHEET_JOURNAL = 'Journal';
var SHEET_EDT = 'Emploi du temps';

var HEAD_ELEVES = ['Classe', 'N°', 'Nom et prénom', 'Code Massar'];
var HEAD_EDT = ['Jour', 'Séance', 'Classe', 'Professeur'];
var HEAD_PROFS = ['Code (secret)', 'Nom', 'Matière', 'Classes', 'Rôle', 'Code personnel'];
var HEAD_ABS = ['Date', 'Séance', 'Classe', 'N°', 'Nom et prénom', 'Code Massar',
                'Statut', 'Professeur', 'Enregistré le', 'ID envoi', 'Matière'];
var HEAD_JOURNAL = ['ID envoi', 'Reçu le', 'Date', 'Séance', 'Classe', 'Professeur',
                    'Lignes', 'Créé (client, ms)'];

var SEANCES = ['08:00-09:00', '09:00-10:00', '10:00-11:00', '11:00-12:00',
               '14:00-15:00', '15:00-16:00', '16:00-17:00', '17:00-18:00'];

var STATUTS = ['Absent', 'Retard'];
var TOUS_PRESENTS = 'Tous présents';

/* ------------------------------------------------------------------ */
/* Points d'entrée                                                     */
/* ------------------------------------------------------------------ */

function doGet() {
  return json_({ ok: true, app: 'Hodor', version: VERSION });
}

function doPost(e) {
  var req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'Requête invalide.' });
  }
  try {
    var prof = auth_(req.code);
    if (!prof) {
      Utilities.sleep(800); // ralentit les essais de codes au hasard
      return json_({ ok: false, auth: false, error: 'Code incorrect.' });
    }
    switch (req.action) {
      case 'login':   return json_(login_(prof));
      case 'session': return json_(getSession_(prof, req));
      case 'submit':  return json_(submit_(prof, req));
      case 'report':  return json_(report_(prof, req));
      case 'changeCode': return json_(changeCode_(prof, req));
      case 'profs':      return json_(listProfs_(prof));
      case 'saveProf':   return json_(saveProf_(prof, req));
      case 'deleteProf': return json_(deleteProf_(prof, req));
      case 'edt':        return json_(listEdt_(prof));
      case 'saveEdt':    return json_(saveEdt_(prof, req));
      case 'deleteEdt':  return json_(deleteEdt_(prof, req));
      case 'dashboard':  return json_(dashboard_(prof, req));
      case 'feuille':    return json_(feuille_(prof, req));
      case 'feuilleSheet': return json_(feuilleSheet_(prof, req));
      default:        return json_({ ok: false, error: 'Action inconnue.' });
    }
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

function login_(prof) {
  var all = readStudents_();
  var allowed = allowedClasses_(prof, all);
  var classes = allowed.map(function (c) {
    return { name: c, students: all.byClass[c] || [] };
  });
  return {
    ok: true,
    prof: { name: prof.name, matiere: prof.matiere, role: prof.role, mustChange: !prof.personal },
    classes: classes,
    seances: SEANCES,
    edt: edtOf_(prof),
    today: today_()
  };
}

function getSession_(prof, req) {
  var date = checkDate_(req.date);
  var seance = checkSeance_(req.seance);
  var classe = checkClasse_(prof, req.classe);

  var rows = readAbsences_();
  var records = [], info = null;
  rows.forEach(function (r) {
    if (r.date === date && r.seance === seance && r.classe === classe) {
      info = { prof: r.prof, matiere: r.matiere, savedAt: r.savedAt };
      if (r.statut !== TOUS_PRESENTS && r.n !== '') {
        records.push({ n: r.n, statut: r.statut });
      }
    }
  });
  return { ok: true, exists: !!info, info: info, records: records };
}

function submit_(prof, req) {
  var date = checkDate_(req.date);
  var seance = checkSeance_(req.seance);
  var classe = checkClasse_(prof, req.classe);
  var id = String(req.id || '').trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) throw new Error('ID d\'envoi invalide.');
  var createdAt = Number(req.createdAt) || Date.now();
  var records = Array.isArray(req.records) ? req.records : [];

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = ss_();
    var journal = sheet_(ss, SHEET_JOURNAL, HEAD_JOURNAL);
    var jRows = dataRows_(journal, HEAD_JOURNAL.length);
    var key = date + '|' + seance + '|' + classe;

    // 1. Envoi déjà reçu ? (réseau coupé après l'écriture, nouvel essai…)
    for (var i = 0; i < jRows.length; i++) {
      if (String(jRows[i][0]) === id) return { ok: true, duplicate: true };
    }
    // 2. Un envoi plus récent existe déjà pour cette séance ? (file hors ligne ancienne)
    for (var j = 0; j < jRows.length; j++) {
      var jk = cellDate_(jRows[j][2]) + '|' + String(jRows[j][3]) + '|' + String(jRows[j][4]);
      if (jk === key && Number(jRows[j][7]) > createdAt) {
        return { ok: true, stale: true };
      }
    }

    // 3. Construire les lignes à partir de la liste officielle (serveur)
    var students = readStudents_().byClass[classe] || [];
    var byN = {};
    students.forEach(function (s) { byN[String(s.n)] = s; });
    var now = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
    var seen = {};
    var newRows = [];
    records.forEach(function (rec) {
      var n = String(rec && rec.n);
      var st = String(rec && rec.statut);
      if (STATUTS.indexOf(st) < 0) throw new Error('Statut invalide : ' + st);
      var s = byN[n];
      if (!s) throw new Error('Élève N° ' + n + ' introuvable en ' + classe + '.');
      if (seen[n]) return;
      seen[n] = true;
      newRows.push([date, seance, classe, s.n, s.name, s.massar, st, prof.name, now, id, prof.matiere]);
    });
    newRows.sort(function (a, b) { return a[3] - b[3]; });
    if (newRows.length === 0) {
      newRows.push([date, seance, classe, '', '', '', TOUS_PRESENTS, prof.name, now, id, prof.matiere]);
    }

    // 4. Remplacer (pas dupliquer) les lignes existantes de cette séance
    var abs = sheet_(ss, SHEET_ABS, HEAD_ABS);
    var replaced = deleteSessionRows_(abs, date, seance, classe);

    var start = abs.getLastRow() + 1;
    var range = abs.getRange(start, 1, newRows.length, HEAD_ABS.length);
    range.setNumberFormat('@'); // garder la date en texte yyyy-mm-dd
    range.setValues(newRows);

    journal.appendRow([id, now, date, seance, classe, prof.name, newRows.length, createdAt]);
    journal.getRange(journal.getLastRow(), 3, 1, 3).setNumberFormat('@');

    var nAbs = newRows.filter(function (r) { return r[6] === 'Absent'; }).length;
    var nRet = newRows.filter(function (r) { return r[6] === 'Retard'; }).length;
    return { ok: true, saved: true, replaced: replaced, absents: nAbs, retards: nRet, savedAt: now };
  } finally {
    lock.releaseLock();
  }
}

function report_(prof, req) {
  var from = checkDate_(req.from);
  var to = checkDate_(req.to);
  var allowed = allowedClasses_(prof, readStudents_());
  var wanted = req.classe ? [checkClasse_(prof, req.classe)] : allowed;
  var set = {};
  wanted.forEach(function (c) { set[c] = true; });

  var rows = readAbsences_().filter(function (r) {
    return set[r.classe] && r.date >= from && r.date <= to;
  });
  return {
    ok: true,
    from: from, to: to,
    rows: rows.map(function (r) {
      return { date: r.date, seance: r.seance, classe: r.classe, n: r.n, name: r.name,
               massar: r.massar, statut: r.statut, prof: r.prof, matiere: r.matiere, savedAt: r.savedAt };
    })
  };
}

/* ------------------------------------------------------------------ */
/* Lecture des feuilles                                                */
/* ------------------------------------------------------------------ */

function auth_(code) {
  code = String(code == null ? '' : code).trim();
  if (code.length < 4) return null;
  var ss = ss_();
  var sh = ss && ss.getSheetByName(SHEET_PROFS);
  if (!sh) throw new Error('Feuille « ' + SHEET_PROFS + ' » absente : exécutez setup().');
  var key = normCode_(code);
  var t = profTable_(sh, false);
  for (var i = 0; i < t.profs.length; i++) {
    if (t.profs[i].codeKey === key) return t.profs[i];
  }
  return null;
}

/** Les codes ne tiennent compte ni des majuscules ni des espaces autour. */
function normCode_(c) {
  return String(c == null ? '' : c).trim().toLowerCase();
}

/* ------------------------------------------------------------------ */
/* Feuille Professeurs : colonnes repérées par leur titre              */
/* ------------------------------------------------------------------ */

function headerKey_(h) {
  h = String(h == null ? '' : h).trim().toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (/^code\s*perso/.test(h)) return 'personal';
  if (/^code/.test(h)) return 'code';
  if (/^nom/.test(h)) return 'name';
  if (/^mati/.test(h)) return 'matiere';
  if (/^classe/.test(h)) return 'classes';
  if (/^role/.test(h)) return 'role';
  return null;
}

/**
 * Lit la feuille Professeurs (colonnes repérées par leur titre, dans n'importe quel ordre).
 * Avec ensure=true, ajoute à la fin les colonnes facultatives manquantes (Matière, Code personnel).
 */
function profTable_(sh, ensure) {
  var width = Math.max(sh.getLastColumn(), 1);
  var header = sh.getRange(1, 1, 1, width).getValues()[0];
  var cols = {};
  header.forEach(function (h, i) {
    var k = headerKey_(h);
    if (k && !cols[k]) cols[k] = i + 1;
  });
  ['code', 'name', 'classes', 'role'].forEach(function (k) {
    if (!cols[k]) throw new Error('Feuille Professeurs : colonne « ' + k + ' » introuvable (ligne 1).');
  });
  if (ensure) {
    [['matiere', 'Matière'], ['personal', 'Code personnel']].forEach(function (x) {
      if (!cols[x[0]]) {
        width++;
        sh.getRange(1, width).setValues([[x[1]]]);
        cols[x[0]] = width;
      }
    });
  }
  var last = sh.getLastRow();
  var data = last >= 2 ? sh.getRange(2, 1, last - 1, width).getValues() : [];
  var get = function (r, k) { return cols[k] ? r[cols[k] - 1] : ''; };
  var profs = data.map(function (r, i) {
    var classes = String(get(r, 'classes') || '').split(',')
      .map(function (c) { return c.trim(); })
      .filter(function (c) { return c; });
    var rawName = String(get(r, 'name') || '').trim();
    return {
      row: i + 2,
      codeKey: normCode_(get(r, 'code')),
      name: rawName || 'Professeur',
      rawName: rawName,
      matiere: String(get(r, 'matiere') || '').trim(),
      classes: classes,
      role: String(get(r, 'role') || 'prof').trim().toLowerCase() === 'admin' ? 'admin' : 'prof',
      personal: String(get(r, 'personal') == null ? '' : get(r, 'personal')).trim() !== ''
    };
  });
  return { sh: sh, cols: cols, profs: profs };
}

function setProfCell_(t, row, key, value) {
  var cell = t.sh.getRange(row, t.cols[key]);
  if (key === 'code') cell.setNumberFormat('@');
  cell.setValues([[value]]);
}

function checkNewCode_(code) {
  code = String(code == null ? '' : code).trim();
  if (!/^\S{6,40}$/.test(code)) throw new Error('Le code doit contenir au moins 6 caractères, sans espace.');
  return code;
}

/** Vérifie qu'aucun autre professeur (ligne différente) n'a déjà ce code. */
function assertCodeFree_(t, code, exceptRow) {
  var key = normCode_(code);
  t.profs.forEach(function (p) {
    if (p.row !== exceptRow && p.codeKey === key) {
      throw new Error('Ce code est déjà utilisé. Choisissez-en un autre.');
    }
  });
}

function profsTableForWrite_() {
  return profTable_(ss_().getSheetByName(SHEET_PROFS), true);
}

/* ------------------------------------------------------------------ */
/* Code personnel et gestion des professeurs (direction)               */
/* ------------------------------------------------------------------ */

function changeCode_(prof, req) {
  var code = checkNewCode_(req.newCode);
  if (normCode_(code) === prof.codeKey) throw new Error('Le nouveau code doit être différent de l\'ancien.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var t = profsTableForWrite_();
    assertCodeFree_(t, code, prof.row);
    setProfCell_(t, prof.row, 'code', code);
    setProfCell_(t, prof.row, 'personal', 'Oui (' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd') + ')');
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function requireAdmin_(prof) {
  if (prof.role !== 'admin') throw new Error('Réservé à la direction.');
}

/** Liste des professeurs pour la direction (les codes ne sont jamais renvoyés). */
function listProfs_(prof) {
  requireAdmin_(prof);
  var t = profsTableForWrite_();
  var profs = t.profs.filter(function (p) { return p.codeKey || p.rawName; }).map(function (p) {
    return { row: p.row, name: p.name, matiere: p.matiere, classes: p.classes, role: p.role,
             personal: p.personal, self: p.row === prof.row };
  });
  return { ok: true, profs: profs, classes: readStudents_().order };
}

/** Ajoute (sans row) ou modifie un professeur. profCode fourni = nouveau code provisoire. */
function saveProf_(prof, req) {
  requireAdmin_(prof);
  var name = String(req.name || '').trim();
  if (!name) throw new Error('Le nom est obligatoire.');
  var matiere = String(req.matiere || '').trim();
  var role = req.role === 'admin' ? 'admin' : 'prof';
  var all = readStudents_().order;
  var classes = (Array.isArray(req.classes) ? req.classes : []).map(String);
  if (role === 'admin' || classes.indexOf('*') >= 0) classes = ['*'];
  classes.forEach(function (c) {
    if (c !== '*' && all.indexOf(c) < 0) throw new Error('Classe inconnue : ' + c);
  });
  if (!classes.length) throw new Error('Choisissez au moins une classe.');
  var code = req.profCode ? checkNewCode_(req.profCode) : '';

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var t = profsTableForWrite_();
    var row = Number(req.row) || 0;
    if (row) {
      checkTarget_(t, row, req.origName);
      if (row === prof.row && role !== 'admin') throw new Error('Vous ne pouvez pas retirer votre propre rôle de direction.');
      if (code) assertCodeFree_(t, code, row);
    } else {
      if (!code) throw new Error('Indiquez un code provisoire.');
      assertCodeFree_(t, code, -1);
      row = t.sh.getLastRow() + 1;
    }
    setProfCell_(t, row, 'name', name);
    setProfCell_(t, row, 'matiere', matiere);
    setProfCell_(t, row, 'classes', classes.join(', '));
    setProfCell_(t, row, 'role', role);
    if (code) {
      setProfCell_(t, row, 'code', code);
      setProfCell_(t, row, 'personal', ''); // code provisoire : à changer à la prochaine connexion
    }
    return { ok: true, row: row };
  } finally {
    lock.releaseLock();
  }
}

function deleteProf_(prof, req) {
  requireAdmin_(prof);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var t = profsTableForWrite_();
    var row = Number(req.row) || 0;
    checkTarget_(t, row, req.origName);
    if (row === prof.row) throw new Error('Vous ne pouvez pas supprimer votre propre compte.');
    t.sh.deleteRows(row, 1);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/** Vérifie que la ligne visée est bien celle affichée (la feuille a pu changer entre-temps). */
function checkTarget_(t, row, origName) {
  var p = t.profs.filter(function (x) { return x.row === row; })[0];
  if (!p) throw new Error('Professeur introuvable. Actualisez la liste.');
  if (p.rawName !== String(origName || '').trim()) throw new Error('La liste a changé. Actualisez-la puis recommencez.');
}

function readStudents_() {
  var ss = ss_();
  var sh = ss && ss.getSheetByName(SHEET_ELEVES);
  var out = { order: [], byClass: {} };
  if (!sh) return out;
  dataRows_(sh, HEAD_ELEVES.length).forEach(function (r) {
    var c = String(r[0]).trim();
    var n = Number(r[1]);
    if (!c || !n) return;
    if (!out.byClass[c]) { out.byClass[c] = []; out.order.push(c); }
    out.byClass[c].push({ n: n, name: String(r[2]).trim(), massar: String(r[3]).trim() });
  });
  out.order.forEach(function (c) {
    out.byClass[c].sort(function (a, b) { return a.n - b.n; });
  });
  return out;
}

function allowedClasses_(prof, students) {
  if (prof.role === 'admin' || prof.classes.indexOf('*') >= 0) return students.order.slice();
  return prof.classes.filter(function (c) { return students.byClass[c]; });
}

function readAbsences_() {
  var ss = ss_();
  var sh = ss && ss.getSheetByName(SHEET_ABS);
  if (!sh) return [];
  return dataRows_(sh, HEAD_ABS.length).map(function (r) {
    return {
      date: cellDate_(r[0]), seance: String(r[1]).trim(), classe: String(r[2]).trim(),
      n: r[3] === '' ? '' : Number(r[3]), name: String(r[4]), massar: String(r[5]),
      statut: String(r[6]).trim(), prof: String(r[7]),
      savedAt: isDate_(r[8]) ? Utilities.formatDate(r[8], TZ, 'yyyy-MM-dd HH:mm:ss') : String(r[8]),
      id: String(r[9]),
      matiere: String(r[10] == null ? '' : r[10]).trim()
    };
  }).filter(function (r) { return r.date && r.classe; });
}

/** Supprime les lignes d'une séance (par blocs contigus, du bas vers le haut). */
function deleteSessionRows_(sh, date, seance, classe) {
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var vals = sh.getRange(2, 1, last - 1, 3).getValues();
  var idx = [];
  for (var i = 0; i < vals.length; i++) {
    if (cellDate_(vals[i][0]) === date && String(vals[i][1]).trim() === seance &&
        String(vals[i][2]).trim() === classe) idx.push(i + 2);
  }
  for (var k = idx.length - 1; k >= 0;) {
    var end = idx[k], startRow = end;
    while (k > 0 && idx[k - 1] === startRow - 1) { k--; startRow--; }
    sh.deleteRows(startRow, end - startRow + 1);
    k--;
  }
  return idx.length;
}

/* ------------------------------------------------------------------ */
/* Outils                                                              */
/* ------------------------------------------------------------------ */

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function today_() {
  return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
}

function cellDate_(v) {
  if (isDate_(v)) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  return String(v == null ? '' : v).trim();
}

function isDate_(v) {
  return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime());
}

function dataRows_(sh, width) {
  var last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, width).getValues();
}

function sheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function checkDate_(d) {
  d = String(d || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('Date invalide (yyyy-mm-dd).');
  return d;
}

function checkSeance_(s) {
  s = String(s || '').trim();
  if (SEANCES.indexOf(s) < 0) throw new Error('Séance invalide.');
  return s;
}

function checkClasse_(prof, c) {
  c = String(c || '').trim();
  if (allowedClasses_(prof, readStudents_()).indexOf(c) < 0) {
    throw new Error('Classe non autorisée : ' + c);
  }
  return c;
}

/* ------------------------------------------------------------------ */
/* Emploi du temps et tableau de bord (direction / administration)     */
/* ------------------------------------------------------------------ */

var JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];

/** Jour de la semaine (Lundi…Samedi, ou '' le dimanche) d'une date yyyy-mm-dd. */
function jourOf_(date) {
  var p = date.split('-');
  var d = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2])));
  var i = d.getUTCDay(); // 0 = dimanche
  return i === 0 ? '' : JOURS[i - 1];
}

function normName_(s) {
  return String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Lignes de l'emploi du temps : {row, jour, seance, classe, prof}. */
function readEdt_() {
  var ss = ss_();
  var sh = ss && ss.getSheetByName(SHEET_EDT);
  if (!sh) return [];
  return dataRows_(sh, HEAD_EDT.length).map(function (r, i) {
    return { row: i + 2, jour: String(r[0]).trim(), seance: String(r[1]).trim(),
             classe: String(r[2]).trim(), prof: String(r[3]).trim() };
  }).filter(function (e) { return e.jour && e.seance && e.classe; });
}

/** Emploi du temps d'un professeur (pour proposer la classe au moment de l'appel). */
function edtOf_(prof) {
  var me = normName_(prof.name);
  return readEdt_().filter(function (e) { return normName_(e.prof) === me; }).map(function (e) {
    return { jour: e.jour, seance: e.seance, classe: e.classe };
  });
}

function listEdt_(prof) {
  requireAdmin_(prof);
  var t = profTable_(ss_().getSheetByName(SHEET_PROFS), false);
  var mat = {};
  t.profs.forEach(function (p) { if (p.rawName) mat[normName_(p.rawName)] = p.matiere; });
  return {
    ok: true,
    edt: readEdt_().map(function (e) {
      e.matiere = mat[normName_(e.prof)] || '';
      return e;
    }),
    profs: t.profs.filter(function (p) { return p.rawName; }).map(function (p) {
      return { name: p.rawName, matiere: p.matiere, role: p.role };
    }),
    classes: readStudents_().order,
    jours: JOURS,
    seances: SEANCES
  };
}

function checkEdtTarget_(row, origKey) {
  var cur = readEdt_().filter(function (e) { return e.row === row; })[0];
  var key = cur ? [cur.jour, cur.seance, cur.classe, cur.prof].join('|') : '';
  if (!cur || key !== String(origKey || '')) throw new Error('L\'emploi du temps a changé. Actualisez puis recommencez.');
}

/** Ajoute (sans row) ou modifie un créneau. Refuse les chevauchements. */
function saveEdt_(prof, req) {
  requireAdmin_(prof);
  var jour = String(req.jour || '').trim();
  if (JOURS.indexOf(jour) < 0) throw new Error('Jour invalide.');
  var seance = checkSeance_(req.seance);
  var classe = String(req.classe || '').trim();
  if (readStudents_().order.indexOf(classe) < 0) throw new Error('Classe inconnue : ' + classe);
  var name = String(req.prof || '').trim();
  var known = profTable_(ss_().getSheetByName(SHEET_PROFS), false).profs.some(function (p) {
    return normName_(p.rawName) === normName_(name);
  });
  if (!known) throw new Error('Professeur inconnu : ' + name);

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheet_(ss_(), SHEET_EDT, HEAD_EDT);
    var row = Number(req.row) || 0;
    if (row) checkEdtTarget_(row, req.origKey);
    readEdt_().forEach(function (e) {
      if (e.row === row || e.jour !== jour || e.seance !== seance) return;
      if (e.classe === classe) throw new Error(classe + ' a déjà cours le ' + jour + ' à ' + seance + ' (' + e.prof + ').');
      if (normName_(e.prof) === normName_(name)) throw new Error(name + ' a déjà cours le ' + jour + ' à ' + seance + ' (' + e.classe + ').');
    });
    if (!row) row = sh.getLastRow() + 1;
    sh.getRange(row, 1, 1, 4).setNumberFormat('@');
    sh.getRange(row, 1, 1, 4).setValues([[jour, seance, classe, name]]);
    return { ok: true, row: row };
  } finally {
    lock.releaseLock();
  }
}

function deleteEdt_(prof, req) {
  requireAdmin_(prof);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var row = Number(req.row) || 0;
    checkEdtTarget_(row, req.origKey);
    ss_().getSheetByName(SHEET_EDT).deleteRows(row, 1);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Tableau de bord d'une journée : chaque créneau de l'emploi du temps avec l'état de l'appel,
 * plus les appels enregistrés hors emploi du temps.
 */
function dashboard_(prof, req) {
  requireAdmin_(prof);
  var date = checkDate_(req.date);
  var jour = jourOf_(date);
  var sessions = {};
  readAbsences_().forEach(function (r) {
    if (r.date !== date) return;
    var k = r.seance + '|' + r.classe;
    if (!sessions[k]) sessions[k] = { prof: r.prof, matiere: r.matiere, savedAt: r.savedAt, absents: 0, retards: 0 };
    if (r.statut === 'Absent') sessions[k].absents++;
    if (r.statut === 'Retard') sessions[k].retards++;
  });
  var mat = {};
  profTable_(ss_().getSheetByName(SHEET_PROFS), false).profs.forEach(function (p) {
    if (p.rawName) mat[normName_(p.rawName)] = p.matiere;
  });
  var used = {};
  var slots = readEdt_().filter(function (e) { return e.jour === jour; }).map(function (e) {
    var k = e.seance + '|' + e.classe;
    used[k] = true;
    return { seance: e.seance, classe: e.classe, prof: e.prof, matiere: mat[normName_(e.prof)] || '',
             planned: true, appel: sessions[k] || null };
  });
  Object.keys(sessions).forEach(function (k) {
    if (used[k]) return;
    var p = k.split('|');
    slots.push({ seance: p[0], classe: p[1], prof: sessions[k].prof, matiere: sessions[k].matiere || '',
                 planned: false, appel: sessions[k] });
  });
  slots.sort(function (a, b) {
    return SEANCES.indexOf(a.seance) - SEANCES.indexOf(b.seance) || a.classe.localeCompare(b.classe);
  });
  return { ok: true, date: date, jour: jour, slots: slots, classes: readStudents_().order };
}

/* ------------------------------------------------------------------ */
/* Feuille d'absences du jour (élèves × heures, matière par heure)     */
/* ------------------------------------------------------------------ */

function niveauOf_(classe) {
  var c = String(classe || '').trim().toUpperCase().replace(/\s+/g, '');
  if (/^TC/.test(c)) return 'Tronc Commun';
  if (/^1(ERE|ÈRE)?B/.test(c)) return '1ère Année Bac';
  if (/^2(EME|ÈME)?B/.test(c)) return '2ème Année Bac';
  return 'Autre';
}

/**
 * Construit la feuille : pour chaque classe, les heures où un cours est prévu (emploi du temps)
 * ou un appel enregistré, avec matière et professeur, et pour chaque élève A / R / vide (présent) / ? (appel non fait).
 */
function buildFeuille_(prof, req) {
  var date = checkDate_(req.date);
  var periode = ['matin', 'apres', 'jour'].indexOf(req.periode) >= 0 ? req.periode : 'matin';
  var seances = SEANCES.filter(function (s) {
    var h = Number(s.slice(0, 2));
    return periode === 'jour' || (periode === 'matin' ? h < 13 : h >= 13);
  });
  var all = readStudents_();
  var classes = req.classe ? [checkClasse_(prof, req.classe)] : allowedClasses_(prof, all);
  var jour = jourOf_(date);
  var edt = readEdt_().filter(function (e) { return e.jour === jour; });
  var mat = {};
  profTable_(ss_().getSheetByName(SHEET_PROFS), false).profs.forEach(function (p) {
    if (p.rawName) mat[normName_(p.rawName)] = p.matiere;
  });
  var abs = readAbsences_().filter(function (r) { return r.date === date; });

  var blocks = classes.map(function (c) {
    var cols = [];
    seances.forEach(function (s) {
      var recs = abs.filter(function (r) { return r.classe === c && r.seance === s; });
      var plan = edt.filter(function (e) { return e.classe === c && e.seance === s; })[0];
      if (!recs.length && !plan) return;
      var who = recs.length ? recs[0].prof : plan.prof;
      var marks = {};
      recs.forEach(function (r) {
        if (r.statut === 'Absent') marks[r.n] = 'A';
        else if (r.statut === 'Retard') marks[r.n] = 'R';
      });
      cols.push({
        seance: s, prof: who, done: recs.length > 0, marks: marks,
        matiere: (recs.length && recs[0].matiere) || mat[normName_(who)] || ''
      });
    });
    var students = (all.byClass[c] || []).map(function (st) {
      var cells = cols.map(function (col) { return col.done ? (col.marks[st.n] || '') : '?'; });
      return {
        n: st.n, name: st.name, massar: st.massar, cells: cells,
        abs: cells.filter(function (v) { return v === 'A'; }).length,
        ret: cells.filter(function (v) { return v === 'R'; }).length
      };
    });
    return {
      classe: c, niveau: niveauOf_(c), students: students,
      cols: cols.map(function (col) { return { seance: col.seance, prof: col.prof, matiere: col.matiere, done: col.done }; })
    };
  });
  return { ok: true, date: date, jour: jour, periode: periode, blocks: blocks };
}

function feuille_(prof, req) {
  return buildFeuille_(prof, req);
}

/** Écrit la feuille dans un onglet « Abs aaaa-mm-jj (période) » de la feuille Hodor (remplacé s'il existe). */
function feuilleSheet_(prof, req) {
  requireAdmin_(prof);
  var f = buildFeuille_(prof, req);
  var label = { matin: 'matin', apres: 'après-midi', jour: 'journée' }[f.periode];
  var name = 'Abs ' + f.date + ' ' + label + (req.classe ? ' ' + req.classe : '');
  var ss = ss_();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var old = ss.getSheetByName(name);
    if (old) ss.deleteSheet(old);
    var sh = ss.insertSheet(name);
    var width = 5;
    f.blocks.forEach(function (b) { width = Math.max(width, 3 + b.cols.length + 2); });
    var pad = function (row) { while (row.length < width) row.push(''); return row; };
    var rows = [], bold = [], heads = [];
    rows.push(pad(['Feuille d\'absences — ' + (f.jour || 'Dimanche') + ' ' + f.date.split('-').reverse().join('/') +
      ' — ' + label + '   (A = absent, R = retard, vide = présent, ? = appel non fait)']));
    bold.push(rows.length);
    f.blocks.forEach(function (b) {
      rows.push(pad([]));
      rows.push(pad([b.classe + ' · ' + b.niveau]));
      bold.push(rows.length);
      if (!b.cols.length) {
        rows.push(pad(['Aucun cours ni appel sur cette période.']));
        return;
      }
      rows.push(pad(['', '', 'Matière'].concat(b.cols.map(function (c) { return c.matiere || '—'; }))));
      heads.push(rows.length);
      rows.push(pad(['', '', 'Professeur'].concat(b.cols.map(function (c) { return c.prof + (c.done ? '' : ' (non fait)'); }))));
      rows.push(pad(['N°', 'Nom et prénom', 'Code Massar'].concat(b.cols.map(function (c) { return c.seance; }), ['Total A', 'Total R'])));
      heads.push(rows.length);
      b.students.forEach(function (s) {
        rows.push(pad([s.n, s.name, s.massar].concat(s.cells, [s.abs, s.ret])));
      });
    });
    var range = sh.getRange(1, 1, rows.length, width);
    range.setNumberFormat('@');
    range.setValues(rows);
    bold.forEach(function (r) { sh.getRange(r, 1, 1, width).setFontWeight('bold'); });
    heads.forEach(function (r) {
      sh.getRange(r, 1, 1, width).setFontWeight('bold').setBackground('#e8f0f8').setFontColor('#1f4e79');
    });
    sh.setFrozenRows(1);
    sh.autoResizeColumns(1, width);
    return { ok: true, sheet: name, url: ss.getUrl() + '#gid=' + sh.getSheetId() };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Installation : exécuter setup() une fois depuis l'éditeur           */
/* ------------------------------------------------------------------ */

function setup() {
  var ss = ss_();
  if (!ss) {
    // Projet Apps Script autonome (non lié à une feuille) : on crée la feuille dans Drive.
    ss = SpreadsheetApp.create('Hodor – Absences 2026-2027');
    PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());
  }
  ss.setSpreadsheetTimeZone(TZ);

  var eleves = sheet_(ss, SHEET_ELEVES, HEAD_ELEVES);
  if (eleves.getLastRow() < 2) {
    var ex = [];
    ['2BACL-1', '2BACL-2', '2BACL-3'].forEach(function (c, ci) {
      for (var n = 1; n <= 3; n++) {
        ex.push([c, n, 'Élève exemple ' + (ci + 1) + '-' + n, 'X00000000' + (ci * 3 + n)]);
      }
    });
    eleves.getRange(2, 1, ex.length, 4).setNumberFormat('@').setValues(ex);
    eleves.getRange(2, 2, ex.length, 1).setNumberFormat('0');
  }

  var profs = sheet_(ss, SHEET_PROFS, HEAD_PROFS);
  if (profs.getLastRow() < 2) {
    profs.getRange(2, 1, 2, 6).setNumberFormat('@').setValues([
      ['prof-2026-a7k3', 'Prof. Exemple', 'Français', '2BACL-1, 2BACL-2, 2BACL-3', 'prof', ''],
      ['admin-2026-q9z5', 'Direction', '', '*', 'admin', '']
    ]);
  }
  profTable_(profs, true); // ajoute « Matière » / « Code personnel » si absentes

  var abs = sheet_(ss, SHEET_ABS, HEAD_ABS);
  if (String(abs.getRange(1, 11).getValues()[0][0]) === '') abs.getRange(1, 11).setValues([['Matière']]);
  abs.getRange('A:C').setNumberFormat('@');
  abs.getRange('I:J').setNumberFormat('@');

  var edt = sheet_(ss, SHEET_EDT, HEAD_EDT);
  edt.getRange('A:D').setNumberFormat('@');

  var journal = sheet_(ss, SHEET_JOURNAL, HEAD_JOURNAL);
  journal.getRange('A:E').setNumberFormat('@');

  [eleves, profs, abs, edt, journal].forEach(function (sh) {
    var w = sh.getLastColumn();
    sh.getRange(1, 1, 1, w).setFontWeight('bold').setBackground('#1f4e79').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.autoResizeColumns(1, w);
  });

  var def = ss.getSheetByName('Feuille 1') || ss.getSheetByName('Sheet1') || ss.getSheetByName('Hoja 1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);

  Logger.log('Feuille Hodor prête : ' + ss.getUrl());
}

/**
 * Feuille de calcul utilisée : celle à laquelle le script est lié,
 * ou, pour un projet autonome, celle créée par setup() (ID mémorisé).
 */
function ss_() {
  var active = null;
  try { active = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { active = null; }
  if (active) return active;
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : null;
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Hodor')
    .addItem('Configurer les feuilles (setup)', 'setup')
    .addToUi();
}
