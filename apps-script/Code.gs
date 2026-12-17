/**
 * Hodor · حضور — Backend Google Apps Script
 * Lycée Al Baroudi (ثانوية البارودي) — 2026-2027
 *
 * API : doPost reçoit un JSON {action, code, ...} envoyé en text/plain.
 * Actions : login, session, submit, report, direction (profs, emploi du temps, calendrier,
 * absences des professeurs, justifications, statistiques).
 * Le code du professeur est vérifié sur le serveur à CHAQUE requête.
 */

var TZ = 'Africa/Casablanca';
var VERSION = '1.4.0';

var SHEET_ELEVES = 'Élèves';
var SHEET_PROFS = 'Professeurs';
var SHEET_ABS = 'Absences';
var SHEET_JOURNAL = 'Journal';
var SHEET_EDT = 'Emploi du temps';
var SHEET_VAC = 'Vacances';
var SHEET_CONGES = 'Absences profs';
var SHEET_MOTIFS = 'Motifs';

var HEAD_ELEVES = ['Classe', 'N°', 'Nom et prénom', 'Code Massar'];
var HEAD_EDT = ['Jour', 'Séance', 'Classe', 'Professeur', 'Salle'];
var HEAD_VAC = ['Du', 'Au', 'Libellé'];
var HEAD_MOTIFS = ['Motif'];
var HEAD_CONGES = ['Professeur', 'Du', 'Au', 'Motif', 'Remplaçant'];
var HEAD_PROFS = ['Code (secret)', 'Nom', 'Matière', 'Classes', 'Rôle', 'Code personnel'];
var HEAD_ABS = ['Date', 'Séance', 'Classe', 'N°', 'Nom et prénom', 'Code Massar',
                'Statut', 'Professeur', 'Enregistré le', 'ID envoi', 'Matière', 'Justification'];
var HEAD_JOURNAL = ['ID envoi', 'Reçu le', 'Date', 'Séance', 'Classe', 'Professeur',
                    'Lignes', 'Créé (client, ms)'];

var SEANCES = ['08:00-09:00', '09:00-10:00', '10:00-11:00', '11:00-12:00',
               '14:00-15:00', '15:00-16:00', '16:00-17:00', '17:00-18:00'];

var STATUTS = ['Absent', 'Retard'];

/** Jours fériés nationaux à date fixe de l'année scolaire (pré-remplis ; la direction ajoute
 *  les vacances scolaires du calendrier du Ministère et les fêtes religieuses). */
// Motifs proposés pour justifier une absence ou un retard (modifiables dans l'onglet « Motifs »).
var MOTIFS_DEFAUT = ['Certificat médical', 'Maladie (sans certificat)', 'Raison familiale', 'Décès dans la famille',
  'Convocation officielle', 'Rendez-vous médical', 'Problème de transport', 'Intempéries',
  'Autorisation de la direction', 'Retard justifié par les parents'];

var VACANCES_DEFAUT = [
  ['2026-11-06', '2026-11-06', 'Fête de la Marche verte'],
  ['2026-11-18', '2026-11-18', 'Fête de l\'Indépendance'],
  ['2027-01-01', '2027-01-01', 'Nouvel an'],
  ['2027-01-11', '2027-01-11', 'Manifeste de l\'Indépendance'],
  ['2027-01-14', '2027-01-14', 'Nouvel an amazigh'],
  ['2027-05-01', '2027-05-01', 'Fête du Travail']
];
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
      case 'calendrier':   return json_(calendrier_(prof));
      case 'saveVacance':  return json_(saveVacance_(prof, req));
      case 'deleteVacance': return json_(deleteVacance_(prof, req));
      case 'saveConge':    return json_(saveConge_(prof, req));
      case 'deleteConge':  return json_(deleteConge_(prof, req));
      case 'justify':      return json_(justify_(prof, req));
      case 'stats':        return json_(stats_(prof, req));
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
    vacances: readVacances_().map(function (v) { return { du: v.du, au: v.au, label: v.label }; }),
    motifs: readMotifs_(),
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

    // 3. Justifications déjà saisies pour cette séance : conservées après une correction
    var justifs = {};
    readAbsences_().forEach(function (r) {
      if (r.date === date && r.seance === seance && r.classe === classe && r.justif) justifs[String(r.n)] = r.justif;
    });

    // Construire les lignes à partir de la liste officielle (serveur)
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
      newRows.push([date, seance, classe, s.n, s.name, s.massar, st, prof.name, now, id, prof.matiere, justifs[n] || '']);
    });
    newRows.sort(function (a, b) { return a[3] - b[3]; });
    if (newRows.length === 0) {
      newRows.push([date, seance, classe, '', '', '', TOUS_PRESENTS, prof.name, now, id, prof.matiere, '']);
    }

    // 4. Remplacer (pas dupliquer) les lignes existantes de cette séance
    var abs = sheet_(ss, SHEET_ABS, HEAD_ABS);
    ensureHeaders_(abs, HEAD_ABS);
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
               massar: r.massar, statut: r.statut, prof: r.prof, matiere: r.matiere, savedAt: r.savedAt,
               justif: r.justif };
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
  var own = prof.classes.filter(function (c) { return students.byClass[c]; });
  // remplaçant d'un professeur absent aujourd'hui : accès à ses classes pendant l'absence
  var day = today_(), me = normName_(prof.name);
  var absents = readConges_().filter(function (c) {
    return c.remplacant && normName_(c.remplacant) === me && c.du <= day && day <= c.au;
  });
  if (absents.length) {
    var t = profTable_(ss_().getSheetByName(SHEET_PROFS), false);
    absents.forEach(function (c) {
      t.profs.forEach(function (p) {
        if (normName_(p.rawName) !== normName_(c.prof)) return;
        p.classes.forEach(function (k) { if (students.byClass[k] && own.indexOf(k) < 0) own.push(k); });
      });
    });
  }
  return own;
}

function readAbsences_() {
  var ss = ss_();
  var sh = ss && ss.getSheetByName(SHEET_ABS);
  if (!sh) return [];
  return dataRows_(sh, HEAD_ABS.length).map(function (r) {
    return {
      justif: String(r[11] == null ? '' : r[11]).trim(),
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

/** Ajoute les titres de colonnes manquants (feuilles créées par une version précédente). */
function ensureHeaders_(sh, headers) {
  var cur = sh.getRange(1, 1, 1, headers.length).getValues()[0];
  headers.forEach(function (h, i) {
    if (String(cur[i] == null ? '' : cur[i]).trim() === '') sh.getRange(1, i + 1).setValues([[h]]);
  });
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
             classe: String(r[2]).trim(), prof: String(r[3]).trim(),
             salle: String(r[4] == null ? '' : r[4]).trim() };
  }).filter(function (e) { return e.jour && e.seance && e.classe; });
}

/** Emploi du temps d'un professeur (pour proposer la classe au moment de l'appel). */
function edtOf_(prof) {
  var me = normName_(prof.name);
  return readEdt_().filter(function (e) { return normName_(e.prof) === me; }).map(function (e) {
    return { jour: e.jour, seance: e.seance, classe: e.classe, salle: e.salle };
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
  var salle = String(req.salle || '').trim().slice(0, 40);

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheet_(ss_(), SHEET_EDT, HEAD_EDT);
    ensureHeaders_(sh, HEAD_EDT);
    var row = Number(req.row) || 0;
    if (row) checkEdtTarget_(row, req.origKey);
    readEdt_().forEach(function (e) {
      if (e.row === row || e.jour !== jour || e.seance !== seance) return;
      if (e.classe === classe) throw new Error(classe + ' a déjà cours le ' + jour + ' à ' + seance + ' (' + e.prof + ').');
      if (normName_(e.prof) === normName_(name)) throw new Error(name + ' a déjà cours le ' + jour + ' à ' + seance + ' (' + e.classe + ').');
      if (salle && normName_(e.salle) === normName_(salle)) {
        throw new Error('La salle ' + salle + ' est déjà occupée le ' + jour + ' à ' + seance + ' (' + e.classe + ').');
      }
    });
    if (!row) row = sh.getLastRow() + 1;
    sh.getRange(row, 1, 1, 5).setNumberFormat('@');
    sh.getRange(row, 1, 1, 5).setValues([[jour, seance, classe, name, salle]]);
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
  var conges = readConges_();
  var slots = readEdt_().filter(function (e) { return e.jour === jour; }).map(function (e) {
    var k = e.seance + '|' + e.classe;
    used[k] = true;
    var cg = congeOf_(e.prof, date, conges);
    return { seance: e.seance, classe: e.classe, prof: e.prof, matiere: mat[normName_(e.prof)] || '',
             salle: e.salle, planned: true, appel: sessions[k] || null,
             conge: cg ? { motif: cg.motif, du: cg.du, au: cg.au, remplacant: cg.remplacant } : null };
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
  return { ok: true, date: date, jour: jour, slots: slots, classes: readStudents_().order,
           vacance: vacanceOf_(date, readVacances_()) };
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
  var conges = readConges_();
  var vacance = vacanceOf_(date, readVacances_());

  var blocks = classes.map(function (c) {
    var cols = [];
    seances.forEach(function (s) {
      var recs = abs.filter(function (r) { return r.classe === c && r.seance === s; });
      var plan = edt.filter(function (e) { return e.classe === c && e.seance === s; })[0];
      if (!recs.length && !plan) return;
      var who = recs.length ? recs[0].prof : plan.prof;
      var marks = {};
      recs.forEach(function (r) {
        if (r.statut === 'Absent') marks[r.n] = r.justif ? 'J' : 'A';
        else if (r.statut === 'Retard') marks[r.n] = 'R';
      });
      var cg = recs.length ? null : congeOf_(who, date, conges);
      cols.push({
        seance: s, prof: who, done: recs.length > 0, marks: marks, conge: cg ? cg.motif : '',
        matiere: (recs.length && recs[0].matiere) || mat[normName_(who)] || ''
      });
    });
    var students = (all.byClass[c] || []).map(function (st) {
      var cells = cols.map(function (col) {
        return col.done ? (col.marks[st.n] || '') : (col.conge || vacance ? '' : '?');
      });
      return {
        n: st.n, name: st.name, massar: st.massar, cells: cells,
        abs: cells.filter(function (v) { return v === 'A' || v === 'J'; }).length,
        nj: cells.filter(function (v) { return v === 'A'; }).length,
        ret: cells.filter(function (v) { return v === 'R'; }).length
      };
    });
    return {
      classe: c, niveau: niveauOf_(c), students: students,
      cols: cols.map(function (col) {
        return { seance: col.seance, prof: col.prof, matiere: col.matiere, done: col.done, conge: col.conge };
      })
    };
  });
  return { ok: true, date: date, jour: jour, periode: periode, blocks: blocks, vacance: vacance };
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
      ' — ' + label + (f.vacance ? ' — VACANCES : ' + f.vacance : '') +
      '   (A = absent, J = absence justifiée, R = retard, vide = présent, ? = appel non fait)']));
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
      rows.push(pad(['', '', 'Professeur'].concat(b.cols.map(function (c) {
        return c.prof + (c.done ? '' : c.conge ? ' (absent : ' + c.conge + ')' : ' (non fait)');
      }))));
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
/* Calendrier : vacances / jours fériés, absences des professeurs      */
/* ------------------------------------------------------------------ */

/** Feuille « Vacances », créée avec les jours fériés à date fixe si elle n'existe pas. */
function vacSheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(SHEET_VAC);
  if (!sh) {
    sh = sheet_(ss, SHEET_VAC, HEAD_VAC);
    sh.getRange(2, 1, VACANCES_DEFAUT.length, 3).setNumberFormat('@');
    sh.getRange(2, 1, VACANCES_DEFAUT.length, 3).setValues(VACANCES_DEFAUT);
  }
  return sh;
}

/** Motifs de justification : colonne A de l'onglet « Motifs » (sinon la liste par défaut). */
function readMotifs_() {
  var ss = ss_();
  var sh = ss && ss.getSheetByName(SHEET_MOTIFS);
  if (!sh) return MOTIFS_DEFAUT.slice();
  var seen = {}, out = [];
  dataRows_(sh, 1).forEach(function (r) {
    var m = String(r[0] == null ? '' : r[0]).trim().slice(0, 80);
    if (m && !seen[m]) { seen[m] = true; out.push(m); }
  });
  return out.length ? out : MOTIFS_DEFAUT.slice();
}

/** Vacances et jours fériés : {row, du, au, label}. Sans feuille : les jours fériés par défaut. */
function readVacances_() {
  var ss = ss_();
  var sh = ss && ss.getSheetByName(SHEET_VAC);
  var rows = sh ? dataRows_(sh, HEAD_VAC.length) : VACANCES_DEFAUT;
  return rows.map(function (r, i) {
    var du = cellDate_(r[0]), au = cellDate_(r[1]) || du;
    return { row: sh ? i + 2 : 0, du: du, au: au < du ? du : au, label: String(r[2] == null ? '' : r[2]).trim() };
  }).filter(function (v) { return /^\d{4}-\d{2}-\d{2}$/.test(v.du); });
}

function vacanceOf_(date, vacs) {
  for (var i = 0; i < vacs.length; i++) {
    if (vacs[i].du <= date && date <= vacs[i].au) return vacs[i].label || 'Vacances';
  }
  return '';
}

/** Absences des professeurs : {row, prof, du, au, motif, remplacant}. */
function readConges_() {
  var ss = ss_();
  var sh = ss && ss.getSheetByName(SHEET_CONGES);
  if (!sh) return [];
  return dataRows_(sh, HEAD_CONGES.length).map(function (r, i) {
    var du = cellDate_(r[1]), au = cellDate_(r[2]) || du;
    return { row: i + 2, prof: String(r[0]).trim(), du: du, au: au < du ? du : au,
             motif: String(r[3] == null ? '' : r[3]).trim(), remplacant: String(r[4] == null ? '' : r[4]).trim() };
  }).filter(function (c) { return c.prof && /^\d{4}-\d{2}-\d{2}$/.test(c.du); });
}

function congeOf_(name, date, conges) {
  var k = normName_(name);
  for (var i = 0; i < conges.length; i++) {
    if (normName_(conges[i].prof) === k && conges[i].du <= date && date <= conges[i].au) return conges[i];
  }
  return null;
}

function calendrier_(prof) {
  requireAdmin_(prof);
  vacSheet_();
  var t = profTable_(ss_().getSheetByName(SHEET_PROFS), false);
  return {
    ok: true, today: today_(),
    vacances: readVacances_(),
    conges: readConges_(),
    profs: t.profs.filter(function (p) { return p.rawName && p.role !== 'admin'; }).map(function (p) {
      return { name: p.rawName, matiere: p.matiere };
    })
  };
}

function rowKey_(o, keys) { return keys.map(function (k) { return o[k]; }).join('|'); }

/** Vérifie que la ligne à modifier / supprimer est toujours celle que l'utilisateur a vue. */
function checkRowTarget_(list, row, origKey, keys) {
  var cur = list.filter(function (x) { return x.row === row; })[0];
  if (!cur || rowKey_(cur, keys) !== String(origKey || '')) {
    throw new Error('Le calendrier a changé. Actualisez puis recommencez.');
  }
}

function checkPeriod_(req) {
  var du = checkDate_(req.du), au = checkDate_(req.au || req.du);
  if (au < du) throw new Error('La date de fin est avant la date de début.');
  return { du: du, au: au };
}

function saveVacance_(prof, req) {
  requireAdmin_(prof);
  var p = checkPeriod_(req);
  var label = String(req.label || '').trim().slice(0, 80);
  if (!label) throw new Error('Indiquez un libellé (ex. : Vacances de printemps).');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = vacSheet_();
    var row = Number(req.row) || 0;
    if (row) checkRowTarget_(readVacances_(), row, req.origKey, ['du', 'au', 'label']);
    else row = sh.getLastRow() + 1;
    sh.getRange(row, 1, 1, 3).setNumberFormat('@');
    sh.getRange(row, 1, 1, 3).setValues([[p.du, p.au, label]]);
    return { ok: true, row: row };
  } finally {
    lock.releaseLock();
  }
}

function deleteVacance_(prof, req) {
  requireAdmin_(prof);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var row = Number(req.row) || 0;
    checkRowTarget_(readVacances_(), row, req.origKey, ['du', 'au', 'label']);
    vacSheet_().deleteRows(row, 1);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function saveConge_(prof, req) {
  requireAdmin_(prof);
  var p = checkPeriod_(req);
  var names = profTable_(ss_().getSheetByName(SHEET_PROFS), false).profs.map(function (x) { return x.rawName; });
  var find = function (n) {
    return names.filter(function (x) { return normName_(x) === normName_(n); })[0];
  };
  var who = find(String(req.prof || ''));
  if (!who) throw new Error('Professeur inconnu : ' + (req.prof || ''));
  var rempl = String(req.remplacant || '').trim();
  if (rempl) {
    rempl = find(rempl);
    if (!rempl) throw new Error('Remplaçant inconnu : ' + req.remplacant);
    if (normName_(rempl) === normName_(who)) throw new Error('Le remplaçant doit être un autre professeur.');
  }
  var motif = String(req.motif || '').trim().slice(0, 60) || 'Absent';
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheet_(ss_(), SHEET_CONGES, HEAD_CONGES);
    var row = Number(req.row) || 0;
    var list = readConges_();
    if (row) checkRowTarget_(list, row, req.origKey, ['prof', 'du', 'au']);
    list.forEach(function (c) {
      if (c.row !== row && normName_(c.prof) === normName_(who) && c.du <= p.au && p.du <= c.au) {
        throw new Error(who + ' est déjà déclaré absent du ' + c.du + ' au ' + c.au + '.');
      }
    });
    if (!row) row = sh.getLastRow() + 1;
    sh.getRange(row, 1, 1, 5).setNumberFormat('@');
    sh.getRange(row, 1, 1, 5).setValues([[who, p.du, p.au, motif, rempl || '']]);
    return { ok: true, row: row };
  } finally {
    lock.releaseLock();
  }
}

function deleteConge_(prof, req) {
  requireAdmin_(prof);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var row = Number(req.row) || 0;
    checkRowTarget_(readConges_(), row, req.origKey, ['prof', 'du', 'au']);
    ss_().getSheetByName(SHEET_CONGES).deleteRows(row, 1);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Justification des absences (certificat médical…)                    */
/* ------------------------------------------------------------------ */

/** Justifie (ou, avec motif vide, dé-justifie) les absences et retards d'un élève sur une période. */
function justify_(prof, req) {
  requireAdmin_(prof);
  var classe = checkClasse_(prof, req.classe);
  var n = Number(req.n);
  if (!n) throw new Error('Élève invalide.');
  var p = checkPeriod_({ du: req.from, au: req.to });
  var motif = String(req.motif == null ? '' : req.motif).trim().slice(0, 80);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ss_().getSheetByName(SHEET_ABS);
    if (!sh) return { ok: true, count: 0 };
    ensureHeaders_(sh, HEAD_ABS);
    var count = 0;
    dataRows_(sh, HEAD_ABS.length).forEach(function (r, i) {
      var d = cellDate_(r[0]), st = String(r[6]).trim();
      if (d < p.du || d > p.au || String(r[2]).trim() !== classe || Number(r[3]) !== n) return;
      if (STATUTS.indexOf(st) < 0) return;
      sh.getRange(i + 2, 12).setValues([[motif]]);
      count++;
    });
    return { ok: true, count: count };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Statistiques : appels faits par professeur (emploi du temps)        */
/* ------------------------------------------------------------------ */

function addDays_(date, k) {
  var p = date.split('-');
  var d = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + k));
  return d.toISOString().slice(0, 10);
}

/**
 * Pour chaque professeur de l'emploi du temps : cours prévus (jours de classe passés, hors vacances),
 * appels faits, cours non assurés pour absence déclarée. Plus le nombre de jours de classe et de vacances.
 */
function stats_(prof, req) {
  requireAdmin_(prof);
  var from = checkDate_(req.from), to = checkDate_(req.to);
  if (to < from) throw new Error('Période invalide.');
  if (addDays_(from, 366) < to) throw new Error('Période trop longue (1 an maximum).');
  var day = today_();
  var edt = readEdt_(), vacs = readVacances_(), conges = readConges_();
  var mat = {};
  profTable_(ss_().getSheetByName(SHEET_PROFS), false).profs.forEach(function (p) {
    if (p.rawName) mat[normName_(p.rawName)] = p.matiere;
  });
  var done = {};
  readAbsences_().forEach(function (r) {
    if (r.date >= from && r.date <= to) done[r.date + '|' + r.seance + '|' + r.classe] = true;
  });
  var byProf = {}, jours = 0, vacJours = 0;
  for (var d = from; d <= to && d <= day; d = addDays_(d, 1)) {
    var jour = jourOf_(d);
    if (!jour) continue;
    if (vacanceOf_(d, vacs)) { vacJours++; continue; }
    jours++;
    edt.forEach(function (e) {
      if (e.jour !== jour) return;
      var k = normName_(e.prof);
      if (!byProf[k]) byProf[k] = { name: e.prof, matiere: mat[k] || '', prevus: 0, faits: 0, absent: 0 };
      var b = byProf[k];
      if (done[d + '|' + e.seance + '|' + e.classe]) { b.prevus++; b.faits++; }
      else if (congeOf_(e.prof, d, conges)) b.absent++;
      else if (d < day) b.prevus++; // aujourd'hui : la journée n'est pas finie
    });
  }
  var profs = Object.keys(byProf).map(function (k) { return byProf[k]; }).sort(function (a, b) {
    var ra = a.prevus ? a.faits / a.prevus : 1, rb = b.prevus ? b.faits / b.prevus : 1;
    return ra - rb || a.name.localeCompare(b.name);
  });
  return { ok: true, from: from, to: to, jours: jours, vacJours: vacJours, profs: profs };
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

  if (!ss.getSheetByName(SHEET_MOTIFS)) {
    var mo = sheet_(ss, SHEET_MOTIFS, HEAD_MOTIFS);
    mo.getRange(2, 1, MOTIFS_DEFAUT.length, 1).setNumberFormat('@')
      .setValues(MOTIFS_DEFAUT.map(function (m) { return [m]; }));
  }

  var abs = sheet_(ss, SHEET_ABS, HEAD_ABS);
  if (String(abs.getRange(1, 11).getValues()[0][0]) === '') abs.getRange(1, 11).setValues([['Matière']]);
  abs.getRange('A:C').setNumberFormat('@');
  abs.getRange('I:J').setNumberFormat('@');

  var edt = sheet_(ss, SHEET_EDT, HEAD_EDT);
  ensureHeaders_(edt, HEAD_EDT);
  edt.getRange('A:E').setNumberFormat('@');
  ensureHeaders_(abs, HEAD_ABS);
  vacSheet_();
  sheet_(ss, SHEET_CONGES, HEAD_CONGES).getRange('A:E').setNumberFormat('@');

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
