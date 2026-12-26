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
/** Version du Code.gs (affichée dans l'application pour vérifier la mise à jour). */
var API_VERSION = '1.54.0';
var VERSION = '1.5.0';

var SHEET_ELEVES = 'Élèves';
var SHEET_PROFS = 'Professeurs';
var SHEET_ABS = 'Absences';
var SHEET_JOURNAL = 'Journal';
var SHEET_EDT = 'Emploi du temps';
var SHEET_VAC = 'Vacances';
var SHEET_CONGES = 'Absences profs';
var SHEET_MOTIFS = 'Motifs';
var SHEET_COMPORT = 'Comportement';
var SHEET_CAHIER = 'Cahier de textes';
var SHEET_CONVOC = 'Convocations';
var SHEET_ENTREE = 'Retards entrée';
var SHEET_AVIS = 'Avis';
var SHEET_BILLETS = 'Billets';
var SHEET_NOTES = 'Notes';
var SHEET_MOUV = 'Mouvements élèves';
var HEAD_MOUV = ['ID', 'Date', 'Type', 'Classe', 'N°', 'Nom et prénom', 'Code Massar', 'Motif / détail', 'Établissement',
                 'Demandé par', 'Statut', 'Décidé le', 'Saisi par', 'Décidé par'];
var TYPES_DEPART = ['Abandon', 'Transfert', 'Autre'];
var SHEET_MVPROF = 'Mouvements profs';
var SHEET_RAPCENS = 'Rapports du censeur';
var SHEET_CERTIF = 'Certificats profs';
var SHEET_AUTOR = 'Autorisations élèves';
var HEAD_AUTOR = ['ID', 'Créé le', 'Classe', 'N°', 'Nom et prénom', 'Type', 'Du', 'Au', 'Détail', 'Fichier', 'ID fichier', 'Par'];
var TYPES_AUTOR = ['Dispense d\'EPS (certificat médical)', 'Activité sportive (compétition, sélection)', 'Autorisation de sortie',
  'Autorisation d\'entrée (retard / absence)', 'Activité parascolaire', 'Autre'];
var SHEET_HORAIRES = 'Horaires déposés';
var HEAD_HORAIRES = ['Professeur', 'Déposé le', 'Fichier', 'ID fichier', 'Type', 'Nom du fichier'];
var HEAD_CERTIF = ['ID', 'Déposé le', 'Professeur', 'Du', 'Au', 'Motif', 'Fichier', 'ID fichier', 'Statut', 'Traité par', 'Traité le', 'Remarque'];
var MOTIFS_CERTIF = ['Certificat médical', 'Congé de maladie', 'Convocation officielle', 'Autre justificatif'];
var TYPES_CERTIF = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
var SHEET_CONTACTS = 'Contacts parents';
var HEAD_CONTACTS = ['Classe', 'N°', 'Nom et prénom', 'Code Massar', 'Parent / tuteur', 'Lien', 'Téléphone 1', 'Téléphone 2',
                     'Adresse', 'Remarque', 'Modifié le', 'Par'];
var LIENS_PARENT = ['Père', 'Mère', 'Tuteur', 'Tutrice', 'Frère / sœur', 'Autre'];
var HEAD_RAPCENS = ['ID', 'Envoyé le', 'Du', 'Au', 'Censeur', 'Professeurs (détail)', 'Commentaire', 'Lu par le directeur le'];
var HEAD_MVPROF = ['ID', 'Date', 'Type', 'Professeur', 'Matière', 'Classes', 'Établissement', 'Cours repris par', 'Saisi par', 'Enregistré le'];
var TYPES_DEPART_PROF = ['Mutation', 'Retraite', 'Démission', 'Autre'];
var VACANT = 'Poste vacant · ';
function isVacant_(name) { return String(name || '').indexOf(VACANT) === 0; }

var HEAD_ELEVES = ['Classe', 'N°', 'Nom et prénom', 'Code Massar', 'Nom (arabe)', 'Sexe', 'Date de naissance', 'Lieu de naissance', 'Prénom (arabe)', 'Prénom'];
var HEAD_EDT = ['Jour', 'Séance', 'Classe', 'Professeur', 'Salle'];
var HEAD_VAC = ['Du', 'Au', 'Libellé'];
var HEAD_MOTIFS = ['Motif'];
var HEAD_COMPORT = ['ID', 'Date', 'Heure', 'Classe', 'N°', 'Nom et prénom', 'Type', 'Gravité', 'Description',
                    'Mesure prise', 'Auteur', 'Statut', 'Suivi', 'Enregistré le'];
var HEAD_CAHIER = ['Date', 'Séance', 'Classe', 'Professeur', 'Matière', 'Contenu', 'Enregistré le',
                   'Visa', 'Visé par', 'Visé le', 'Remarque du censeur', 'État'];
var ETATS_CAHIER = ['Complet', 'Incomplet'];
var VISE = 'Visé · مؤشَّر عليه', NON_VISE = 'Non visé · غير مؤشَّر عليه';
function isVise_(v) { return String(v).indexOf('Visé') === 0; }
var HEAD_CONVOC = ['ID', 'Créée le', 'Classe', 'N°', 'Nom et prénom', 'Code Massar', 'Motif', 'Détail',
                   'Date RDV', 'Heure RDV', 'Statut', 'Note', 'Par'];
var HEAD_ENTREE = ['ID', 'Date', 'Heure', 'Classe', 'N°', 'Nom et prénom', 'Code Massar', 'Motif', 'Par', 'Enregistré le', 'Matière'];
var HEAD_AVIS = ['ID', 'Date', 'Pour', 'Message', 'Par', 'Jusqu\'au', 'Type', 'Pièce jointe', 'ID fichier'];
var SHEET_AVIS_LUS = 'Avis lus';
var HEAD_AVIS_LUS = ['ID avis', 'Professeur', 'Lu le'];
var TYPES_AVIS = ['Avis', 'Note ministérielle', 'Note interne', 'Urgent', 'Rappel cahier'];
var HEAD_NOTES = ['Année', 'Semestre', 'Classe', 'N°', 'Nom et prénom', 'Code Massar', 'Matière', 'Professeur', 'CC1', 'CC2', 'Enregistré le'];
var HEAD_BILLETS = ['ID', 'Date', 'Heure', 'Classe', 'N°', 'Nom et prénom', 'Type', 'Période', 'Motif', 'Par', 'Reçu par', 'Reçu le', 'Matière'];

// Rôles : prof, directeur (ancien « admin »), censeur (الناظر), surveillant (surveillant général)
var ROLES = ['prof', 'directeur', 'censeur', 'surveillant'];
var STAFF = ['directeur', 'censeur', 'surveillant'];
var GESTION_PROFS = ['directeur', 'censeur'];       // professeurs, horaire, calendrier, cahier de textes, avis
var GESTION_ELEVES = ['directeur', 'surveillant']; // justifications, convocations, retards à l'entrée, rapports

var TYPES_COMPORT = ['Bavardage', 'Téléphone', 'Insolence', 'Refus de travailler', 'Triche', 'Violence',
                     'Matériel oublié', 'Retards répétés', 'Autre', 'Positif'];
var GRAVITES = ['Léger', 'Moyen', 'Grave'];
var STATUTS_RAPPORT = ['Nouveau', 'Vu', 'Traité', 'Archivé'];
var STATUTS_CONVOC = ['À envoyer', 'Envoyée', 'Venu', 'Non venu', 'Annulée'];
var POUR_AVIS = ['Tous', 'Professeurs', 'Administration'];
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
    if (bloque_(req.dev)) {
      return json_({ ok: false, auth: false, bloque: true, error: 'Trop de codes faux sur ce téléphone : réessayez dans 15 minutes.' });
    }
    var prof = auth_(req.code);
    if (!prof) {
      var total = noterEchec_(req.dev, req.code);
      Utilities.sleep(total > 30 ? 3000 : 800); // ralentit les essais de codes au hasard
      var reste = ESSAIS_MAX - Number(CacheService.getScriptCache().get(cleEssais_(req.dev)) || 0);
      return json_({ ok: false, auth: false, error: reste > 0 ? 'Code incorrect (' + reste + ' essai' + (reste > 1 ? 's' : '') + ' avant blocage de 15 minutes).'
        : 'Trop de codes faux sur ce téléphone : réessayez dans 15 minutes.' });
    }
    CacheService.getScriptCache().removeAll([cleEssais_(req.dev), cleEssais_(req.dev) + ':der']);
    SECTEUR_ = secteurOf_(prof);
    // surveillant à secteur : il ne gère que ses classes
    if (SECTEUR_ && req.classe && !SECTEUR_[String(req.classe).trim()]) {
      return json_({ ok: false, error: 'Classe hors de votre secteur : ' + req.classe + '. Seul le directeur peut modifier votre secteur.' });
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
      case 'deposerHoraire': return json_(deposerHoraire_(prof, req));
      case 'horaireFichier': return json_(horaireFichier_(prof, req));
      case 'edt':        return json_(listEdt_(prof));
      case 'saveEdt':    return json_(saveEdt_(prof, req));
      case 'deleteEdt':  return json_(deleteEdt_(prof, req));
      case 'dashboard':  return json_(dashboard_(prof, req));
      case 'feuille':    return json_(feuille_(prof, req));
      case 'feuilleSheet': return json_(feuilleSheet_(prof, req));
      case 'bilan':        return json_(bilan_(prof, req));
      case 'bilanSheet':   return json_(bilanSheet_(prof, req));
      case 'importEleves': return json_(importEleves_(prof, req));
      case 'listesEleves': return json_(listesEleves_(prof));
      case 'importEdt':    return json_(importEdt_(prof, req));
      case 'viderEdt':     return json_(viderEdt_(prof, req));
      case 'archiver':     return json_(archiver_(prof, req));
      case 'effacerClasse': return json_(effacerClasse_(prof, req));
      case 'edtGrilleSheet': return json_(edtGrilleSheet_(prof, req));
      case 'saveAutorisation': return json_(saveAutorisation_(prof, req));
      case 'autorisations': return json_(autorisations_(prof, req));
      case 'deleteAutorisation': return json_(deleteAutorisation_(prof, req));
      case 'autorisationFichier': return json_(autorisationFichier_(prof, req));
      case 'sauvegarde':   return json_(sauvegardeAction_(prof, req));
      case 'copieSemestre': return json_(copieSemestre_(prof, req));
      case 'notesClasse':  return json_(notesClasse_(prof, req));
      case 'saveNotes':    return json_(saveNotes_(prof, req));
      case 'notesSuivi':   return json_(notesSuivi_(prof, req));
      case 'calendrier':   return json_(calendrier_(prof));
      case 'saveVacance':  return json_(saveVacance_(prof, req));
      case 'deleteVacance': return json_(deleteVacance_(prof, req));
      case 'saveConge':    return json_(saveConge_(prof, req));
      case 'deleteConge':  return json_(deleteConge_(prof, req));
      case 'justify':      return json_(justify_(prof, req));
      case 'stats':        return json_(stats_(prof, req));
      case 'saveRapport':  return json_(saveRapport_(prof, req));
      case 'rapports':     return json_(rapports_(prof, req));
      case 'traiterRapport': return json_(traiterRapport_(prof, req));
      case 'cahier':       return json_(cahier_(prof, req));
      case 'viserCahier':  return json_(viserCahier_(prof, req));
      case 'convocations': return json_(convocations_(prof, req));
      case 'saveConvocation': return json_(saveConvocation_(prof, req));
      case 'retardEntree': return json_(retardEntree_(prof, req));
      case 'entrees':      return json_(entrees_(prof, req));
      case 'deleteEntree': return json_(deleteEntree_(prof, req));
      case 'billetDigital': return json_(billetDigital_(prof, req));
      case 'recuBillet':   return json_(recuBillet_(prof, req));
      case 'avis':         return json_(listAvis_(prof));
      case 'saveAvis':     return json_(saveAvis_(prof, req));
      case 'deleteAvis':   return json_(deleteAvis_(prof, req));
      case 'avisLu':       return json_(avisLu_(prof, req));
      case 'avisFichier':  return json_(avisFichier_(prof, req));
      case 'importProfs':  return json_(importProfs_(prof, req));
      case 'equipe':       return json_(equipe_(prof, req));
      case 'fiche':        return json_(fiche_(prof, req));
      case 'controle':     return json_(controle_(prof, req));
      case 'mouvements':   return json_(mouvements_(prof, req));
      case 'inscrire':     return json_(inscrire_(prof, req));
      case 'demandeDepart': return json_(demandeDepart_(prof, req));
      case 'deciderDepart': return json_(deciderDepart_(prof, req));
      case 'departProf':   return json_(departProf_(prof, req));
      case 'rapportCahier':  return json_(rapportCahier_(prof, req));
      case 'contacts':     return json_(contacts_(prof, req));
      case 'deposerCertificat': return json_(deposerCertificat_(prof, req));
      case 'certificats':  return json_(certificats_(prof, req));
      case 'certificatFichier': return json_(certificatFichier_(prof, req));
      case 'traiterCertificat': return json_(traiterCertificat_(prof, req));
      case 'saveContact':  return json_(saveContact_(prof, req));
      case 'importContacts': return json_(importContacts_(prof, req));
      case 'rapportsCenseur': return json_(rapportsCenseur_(prof, req));
      case 'lireRapportCenseur': return json_(lireRapportCenseur_(prof, req));
      default:        return json_({ ok: false, error: 'Action inconnue.' });
    }
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  } finally {
    SECTEUR_ = null;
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
    api: API_VERSION,
    prof: { name: prof.name, matiere: prof.matiere, role: prof.role, mustChange: !prof.personal,
            secteur: prof.role === 'surveillant' ? prof.classes.filter(function (c) { return c !== '*' && all.byClass[c]; }) : [] },
    classes: classes,
    seances: SEANCES,
    edt: edtOf_(prof),
    vacances: readVacances_().map(function (v) { return { du: v.du, au: v.au, label: v.label }; }),
    motifs: readMotifs_(),
    avis: avisPour_(prof),
    autorisations: autorPourProf_(allowed),
    today: today_()
  };
}

function getSession_(prof, req) {
  var date = checkDate_(req.date);
  var seance = checkSeance_(req.seance);
  var classe = checkClasse_(prof, req.classe);

  var rows = readAbsences_();
  var records = [], info = null, avant = {};
  rows.forEach(function (r) {
    if (r.date === date && r.seance === seance && r.classe === classe) {
      info = { prof: r.prof, matiere: r.matiere, savedAt: r.savedAt };
      if (r.statut !== TOUS_PRESENTS && r.n !== '') {
        records.push({ n: r.n, statut: r.statut });
      }
    } else if (r.date === date && r.classe === classe && r.seance < seance && r.statut === 'Absent' && r.n !== '') {
      // absents aux heures précédentes du même jour : proposés au professeur (un toque pour confirmer)
      (avant[r.n] = avant[r.n] || []).push(r.seance.slice(0, 2) + 'h');
    }
  });
  return { ok: true, exists: !!info, info: info, records: records, avant: avant,
           cahier: cahierOf_(date, seance, classe), cahierVisa: cahierVisaOf_(date, seance, classe), entree: entreesSeance_(date, seance, classe),
           billets: billetsOf_(date, classe) };
}

function submit_(prof, req) {
  if (prof.role !== 'prof') throw new Error('Seuls les professeurs font l\'appel. La direction, le censeur et la surveillance suivent les appels dans « Aujourd\'hui ».');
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

    if (req.cahier != null) saveCahier_(ss, date, seance, classe, prof, req.cahier, now);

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
  var key = hashCode_(code);
  var t = profTable_(sh, false);
  for (var i = 0; i < t.profs.length; i++) {
    if (t.profs[i].codeKey === key) {
      if (t.profs[i].codeClair) {
        var lock = LockService.getScriptLock();
        if (lock.tryLock(5000)) { try { cacherCodes_(sh); } finally { lock.releaseLock(); } }
      }
      return t.profs[i];
    }
  }
  return null;
}

/** Les codes ne tiennent compte ni des majuscules ni des espaces autour. */
function normCode_(c) {
  return String(c == null ? '' : c).trim().toLowerCase();
}

/**
 * Codes cachés dans la feuille : on n'y garde qu'une empreinte (« h1$… », SHA-256), jamais le code lui-même.
 * Une case encore en clair (ancienne version, ou tapée à la main) est convertie à la première connexion.
 */
var CODE_HASH = 'h1$';
function hashCode_(c) {
  var k = normCode_(c);
  if (!k) return '';
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'hodor·code·' + k, Utilities.Charset.UTF_8);
  return CODE_HASH + Utilities.base64Encode(b);
}
function codeKey_(cell) {
  var v = String(cell == null ? '' : cell).trim();
  return !v ? '' : v.indexOf(CODE_HASH) === 0 ? v : hashCode_(v);
}

/** Remplace dans la feuille tous les codes encore en clair par leur empreinte. */
function cacherCodes_(sh) {
  var t = profTable_(sh, false), col = t.cols.code, last = sh.getLastRow();
  if (last < 2) return 0;
  var rg = sh.getRange(2, col, last - 1, 1), v = rg.getValues(), n = 0;
  v.forEach(function (r) {
    var x = String(r[0] == null ? '' : r[0]).trim();
    if (x && x.indexOf(CODE_HASH) !== 0) { r[0] = hashCode_(x); n++; }
  });
  if (n) rg.setNumberFormat('@').setValues(v);
  return n;
}

/* ---------- Trop de codes faux : blocage 15 minutes (par téléphone) ---------- */

var ESSAIS_MAX = 5, BLOCAGE_S = 15 * 60;
function cleEssais_(dev) {
  dev = String(dev || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  // « génération » : le menu Hodor → Débloquer les téléphones la change, ce qui efface tous les blocages
  var gen = PropertiesService.getScriptProperties().getProperty('ESSAIS_GEN') || '0';
  return 'essais' + gen + ':' + (dev.length >= 8 ? dev : 'inconnu');
}
function bloque_(dev) {
  var n = Number(CacheService.getScriptCache().get(cleEssais_(dev)) || 0);
  return n >= ESSAIS_MAX;
}
function noterEchec_(dev, code) {
  var c = CacheService.getScriptCache(), k = cleEssais_(dev);
  // le même code faux renvoyé plusieurs fois (ancien code gardé par le téléphone, envois en attente)
  // ne compte qu'une fois : seuls des codes DIFFÉRENTS rapprochent du blocage
  var h = hashCode_(code), der = c.get(k + ':der');
  if (der && der === h) return Number(c.get('essais:tous') || 0);
  c.put(k + ':der', h, BLOCAGE_S);
  c.put(k, String(Number(c.get(k) || 0) + 1), BLOCAGE_S);
  // beaucoup d'échecs au total (attaque) : chaque essai devient plus lent
  var g = Number(c.get('essais:tous') || 0) + 1;
  c.put('essais:tous', String(g), 600);
  return g;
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
  if (/^(tel|portable|gsm|mobile|whats)/.test(h)) return 'tel';
  if (/^e-?mail|^courriel/.test(h)) return 'email';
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
    [['matiere', 'Matière'], ['personal', 'Code personnel'], ['tel', 'Téléphone'], ['email', 'E-mail']].forEach(function (x) {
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
      codeKey: codeKey_(get(r, 'code')),
      codeClair: !!String(get(r, 'code') || '').trim() && String(get(r, 'code')).trim().indexOf(CODE_HASH) !== 0,
      name: rawName || 'Professeur',
      rawName: rawName,
      matiere: String(get(r, 'matiere') || '').trim(),
      classes: classes,
      role: normRole_(get(r, 'role')),
      personal: String(get(r, 'personal') == null ? '' : get(r, 'personal')).trim() !== '',
      tel: String(get(r, 'tel') == null ? '' : get(r, 'tel')).trim(),
      email: String(get(r, 'email') == null ? '' : get(r, 'email')).trim()
    };
  });
  return { sh: sh, cols: cols, profs: profs };
}

function setProfCell_(t, row, key, value) {
  var cell = t.sh.getRange(row, t.cols[key]);
  if (key === 'code') { cell.setNumberFormat('@'); value = hashCode_(value); }
  if (key === 'tel') cell.setNumberFormat('@'); // garde le 0 du début (06…)
  cell.setValues([[value]]);
}

function checkNewCode_(code) {
  code = String(code == null ? '' : code).trim();
  if (!/^\S{6,40}$/.test(code)) throw new Error('Le code doit contenir au moins 6 caractères, sans espace.');
  return code;
}

/** Vérifie qu'aucun autre professeur (ligne différente) n'a déjà ce code. */
function assertCodeFree_(t, code, exceptRow) {
  var key = hashCode_(code);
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

/**
 * Code personnel choisi par l'utilisateur : 6 caractères minimum, avec au moins une lettre et un chiffre
 * (ex. « baroudi27 »). Les majuscules ne comptent pas. La protection vient surtout du blocage
 * de 15 minutes après 5 codes faux (bloque_).
 */
function checkStrongCode_(code) {
  code = checkNewCode_(code);
  var manque = [];
  if (!/[A-Za-zÀ-ÿ]/.test(code)) manque.push('une lettre');
  if (!/[0-9]/.test(code)) manque.push('un chiffre');
  if (manque.length) throw new Error('Code trop simple : il faut ' + manque.join(' et ') + ' (6 caractères minimum, ex. baroudi27).');
  return code;
}

function changeCode_(prof, req) {
  var code = checkStrongCode_(req.newCode);
  if (hashCode_(code) === prof.codeKey) throw new Error('Le nouveau code doit être différent de l\'ancien.');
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

/** Rôle lu dans la feuille : « admin » (anciennes versions) = directeur ; inconnu = prof. */
function normRole_(v) {
  var r = String(v == null ? '' : v).trim().toLowerCase()
    .replace(/[éèê]/g, 'e').replace(/\s+/g, ' ');
  if (r === 'admin' || r === 'direction' || r === 'directeur' || r === 'directrice') return 'directeur';
  if (r === 'censeur' || r === 'censeure' || r.indexOf('nad') === 0 || r.indexOf('etudes') >= 0) return 'censeur';
  if (r.indexOf('surveill') === 0) return 'surveillant';
  return 'prof';
}

function isStaff_(prof) { return STAFF.indexOf(prof.role) >= 0; }

function requireRole_(prof, roles) {
  if (roles.indexOf(prof.role) < 0) throw new Error('Réservé à la direction (accès non autorisé pour votre rôle).');
}

/** Tout le personnel de direction (directeur, censeur, surveillant général). */
function requireAdmin_(prof) { requireRole_(prof, STAFF); }

/** Liste des professeurs pour la direction (les codes ne sont jamais renvoyés). */
function listProfs_(prof) {
  requireRole_(prof, GESTION_PROFS);
  var t = profsTableForWrite_();
  var edt = readEdt_();
  var profs = t.profs.filter(function (p) { return p.codeKey || p.rawName; }).map(function (p) {
    return { row: p.row, name: p.name, matiere: p.matiere, classes: p.classes, role: p.role,
             edtClasses: edtClassesOf_(p.rawName || p.name, edt).filter(function (c) { return p.classes.indexOf(c) < 0; }),
             personal: p.personal, sansCode: !p.codeKey, self: p.row === prof.row,
             // téléphone et e-mail : seulement pour le directeur
             tel: prof.role === 'directeur' ? p.tel : undefined, email: prof.role === 'directeur' ? p.email : undefined,
             cours: edt.filter(function (e) { return normName_(e.prof) === normName_(p.rawName || p.name); }).length };
  });
  var vac = {};
  edt.forEach(function (e) { if (isVacant_(e.prof)) vac[e.prof] = (vac[e.prof] || 0) + 1; });
  return { ok: true, profs: profs, classes: readStudents_().order,
           vacants: Object.keys(vac).map(function (k) { return { name: k, cours: vac[k] }; }),
           mouvements: readMvProfs_().slice(-40).reverse() };
}

/** Ajoute (sans row) ou modifie un professeur. profCode fourni = nouveau code provisoire. */
function saveProf_(prof, req) {
  requireRole_(prof, GESTION_PROFS);
  var name = String(req.name || '').trim();
  if (!name) throw new Error('Le nom est obligatoire.');
  var matiere = String(req.matiere || '').trim();
  var role = normRole_(req.role);
  if (role !== 'prof' && prof.role !== 'directeur') throw new Error('Seul le directeur peut attribuer un rôle de direction.');
  var all = readStudents_().order;
  var classes = (Array.isArray(req.classes) ? req.classes : []).map(String);
  // professeur : ses classes ; surveillant général : son secteur (vide = toutes les classes)
  if ((role !== 'prof' && role !== 'surveillant') || classes.indexOf('*') >= 0 || (role === 'surveillant' && !classes.length)) classes = ['*'];
  classes.forEach(function (c) {
    if (c !== '*' && all.indexOf(c) < 0) throw new Error('Classe inconnue : ' + c);
  });
  if (req.profCode && prof.role !== 'directeur') throw new Error('Seul le directeur peut attribuer ou changer un code.');
  var code = req.profCode ? checkNewCode_(req.profCode) : '';
  var tel = prof.role === 'directeur' && req.tel !== undefined ? telProf_(req.tel) : null;
  var email = prof.role === 'directeur' && req.email !== undefined ? emailProf_(req.email) : null;

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var t = profsTableForWrite_();
    var row = Number(req.row) || 0;
    if (row) {
      checkTarget_(t, row, req.origName);
      if (row === prof.row && role !== prof.role) throw new Error('Vous ne pouvez pas changer votre propre rôle.');
      var cible = t.profs.filter(function (p) { return p.row === row; })[0];
      if (cible && cible.role !== 'prof' && prof.role !== 'directeur') throw new Error('Seul le directeur peut modifier ce compte.');
      if (code) assertCodeFree_(t, code, row);
    } else {
      if (!code && prof.role === 'directeur') throw new Error('Indiquez un code provisoire.');
      if (code) assertCodeFree_(t, code, -1);
      if (t.profs.some(function (x) { return normName_(x.rawName) === normName_(name); })) throw new Error('Ce nom existe déjà : ' + name);
      row = t.sh.getLastRow() + 1;
      var nouveau = true;
    }
    setProfCell_(t, row, 'name', name);
    setProfCell_(t, row, 'matiere', matiere);
    setProfCell_(t, row, 'classes', classes.join(', '));
    setProfCell_(t, row, 'role', role);
    if (tel !== null) setProfCell_(t, row, 'tel', tel);
    if (email !== null) setProfCell_(t, row, 'email', email);
    if (code) {
      setProfCell_(t, row, 'code', code);
      setProfCell_(t, row, 'personal', ''); // code provisoire : à changer à la prochaine connexion
    }
    var repris = 0;
    if (req.reprend) {
      if (!isVacant_(req.reprend) || role !== 'prof') throw new Error('Poste vacant introuvable.');
      repris = setEdtProf_(req.reprend, name);
    }
    if (nouveau && role === 'prof') {
      appendT_(sheetT_(SHEET_MVPROF, HEAD_MVPROF), [Utilities.getUuid(), req.date ? checkDate_(req.date) : today_(), 'Arrivée', name, matiere,
        classes.join(', '), txt_(req.etab, 120), repris ? String(req.reprend).slice(VACANT.length) : '', prof.name, nowStr_()]);
    }
    return { ok: true, row: row, repris: repris };
  } finally {
    lock.releaseLock();
  }
}

/** Téléphone d'un professeur : chiffres, espaces, +, tirets ; 8 à 15 chiffres (vide accepté). */
function telProf_(v) {
  v = String(v == null ? '' : v).trim();
  if (!v) return '';
  if (!/^[\d\s+().-]+$/.test(v) || v.replace(/\D/g, '').length < 8 || v.replace(/\D/g, '').length > 15) {
    throw new Error('Numéro de téléphone invalide : ' + v + ' (ex. 06 12 34 56 78).');
  }
  return v.replace(/\s+/g, ' ');
}

function emailProf_(v) {
  v = String(v == null ? '' : v).trim();
  if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new Error('Adresse e-mail invalide : ' + v);
  return v.slice(0, 120);
}

/**
 * Directeur : ajoute d'un coup la liste des professeurs (fichier Excel).
 * Code provisoire = initiale du prénom + nom + « @ » + numéro (01, 02…), à changer à la première connexion.
 * Les noms déjà présents sont ignorés.
 */
function importProfs_(prof, req) {
  requireRole_(prof, ['directeur']);
  var list = Array.isArray(req.profs) ? req.profs.slice(0, 400) : [];
  if (!list.length) throw new Error('Aucun professeur à importer.');
  var all = readStudents_().order;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var t = profsTableForWrite_();
    var noms = {}, cles = {};
    t.profs.forEach(function (p) { noms[normName_(p.rawName)] = true; if (p.codeKey) cles[p.codeKey] = true; });
    var plain = function (v) {
      return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
    };
    var num = 0, out = [], ignores = [], alertes = [], row = t.sh.getLastRow();
    list.forEach(function (x) {
      var nom = txt_(x.nom, 60), prenom = txt_(x.prenom, 60);
      var name = (prenom ? prenom + ' ' : '') + nom;
      if (!nom) return;
      if (noms[normName_(name)]) { ignores.push(name); return; }
      noms[normName_(name)] = true;
      var role = normRole_(x.role);
      if (role === 'directeur') role = 'prof';
      var classes = [];
      String(x.classes || '').split(/[,;\/\n]+|\s{2,}/).map(function (c) { return c.trim().toUpperCase().replace(/\s+/g, ''); })
        .forEach(function (c) {
          if (!c) return;
          var k = all.filter(function (a) { return a.toUpperCase().replace(/\s+/g, '') === c; })[0];
          if (k) { if (classes.indexOf(k) < 0) classes.push(k); } else alertes.push(name + ' : classe inconnue « ' + c + ' »');
        });
      if (role !== 'prof' && role !== 'surveillant') classes = [];
      var base = (plain(prenom).charAt(0) + plain(nom)) || ('prof' + plain(name));
      if (base.length < 3) base = 'prof' + base;
      var code;
      do { num++; code = base + '@' + (num < 10 ? '0' : '') + num; } while (cles[hashCode_(code)]);
      cles[hashCode_(code)] = true;
      row++;
      setProfCell_(t, row, 'name', name);
      setProfCell_(t, row, 'matiere', txt_(x.matiere, 60));
      setProfCell_(t, row, 'classes', classes.length ? classes.join(', ') : (role === 'prof' ? '' : '*'));
      setProfCell_(t, row, 'role', role);
      setProfCell_(t, row, 'code', code);
      setProfCell_(t, row, 'personal', '');
      var telI = '', mailI = '';
      try { telI = telProf_(x.tel); } catch (e) { alertes.push(name + ' : téléphone ignoré (« ' + txt_(x.tel, 30) + ' »)'); }
      try { mailI = emailProf_(x.email); } catch (e) { alertes.push(name + ' : e-mail ignoré'); }
      if (telI) setProfCell_(t, row, 'tel', telI);
      if (mailI) setProfCell_(t, row, 'email', mailI);
      out.push({ name: name, matiere: txt_(x.matiere, 60), role: role, classes: classes, code: code });
    });
    return { ok: true, ajoutes: out, ignores: ignores, alertes: alertes };
  } finally {
    lock.releaseLock();
  }
}

function deleteProf_(prof, req) {
  requireRole_(prof, GESTION_PROFS);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var t = profsTableForWrite_();
    var row = Number(req.row) || 0;
    checkTarget_(t, row, req.origName);
    if (row === prof.row) throw new Error('Vous ne pouvez pas supprimer votre propre compte.');
    var cible = t.profs.filter(function (p) { return p.row === row; })[0];
    if (cible && cible.role !== 'prof' && prof.role !== 'directeur') throw new Error('Seul le directeur peut supprimer ce compte.');
    t.sh.deleteRows(row, 1);
    // ses cours disparaissent aussi de l'emploi du temps (les absences déjà faites restent)
    var cours = 0, shE = ss_().getSheetByName(SHEET_EDT);
    if (shE && shE.getLastRow() > 1 && cible) {
      var data = shE.getRange(2, 1, shE.getLastRow() - 1, HEAD_EDT.length).getValues(), me = normName_(cible.rawName);
      for (var d = data.length - 1; d >= 0; d--) if (normName_(String(data[d][3])) === me) { shE.deleteRow(d + 2); cours++; }
    }
    return { ok: true, cours: cours };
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

function readStudents_(withGone, details) {
  var ss = ss_();
  var sh = ss && ss.getSheetByName(SHEET_ELEVES);
  var out = { order: [], byClass: {} };
  if (!sh) return out;
  var gone = withGone ? {} : departsValides_();
  dataRows_(sh, HEAD_ELEVES.length).forEach(function (r) {
    var c = String(r[0]).trim();
    var n = Number(r[1]);
    if (!c || !n) return;
    if (!out.byClass[c]) { out.byClass[c] = []; out.order.push(c); }
    if (gone[c + '|' + n + '|' + normName_(r[2])]) return; // élève parti : retiré des listes, historique conservé
    var st = { n: n, name: String(r[2]).trim(), massar: String(r[3]).trim() };
    var ar = String(r[4] == null ? '' : r[4]).trim();
    if (ar) st.ar = ar; // nom en arabe (facultatif) : recherche en arabe ou en français
    var pr = String(r[9] == null ? '' : r[9]).trim();
    if (pr) st.prenom = pr; // prénom seul : le nom de famille est le début de « Nom et prénom »
    if (details) { st.sexe = String(r[5] == null ? '' : r[5]).trim(); st.naissance = cellDate_(r[6]) || String(r[6] == null ? '' : r[6]).trim(); st.lieu = String(r[7] == null ? '' : r[7]).trim(); st.prenomAr = String(r[8] == null ? '' : r[8]).trim(); }
    out.byClass[c].push(st);
  });
  out.order.forEach(function (c) {
    out.byClass[c].sort(function (a, b) { return a.n - b.n; });
  });
  return out;
}

/** Classes où un professeur a cours d'après l'emploi du temps (l'import de l'horaire suffit à les lui donner). */
function edtClassesOf_(name, edt) {
  var me = normName_(name), out = [];
  (edt || readEdt_()).forEach(function (e) {
    if (normName_(e.prof) === me && out.indexOf(e.classe) < 0) out.push(e.classe);
  });
  return out;
}

function allowedClasses_(prof, students) {
  var sect = secteurOf_(prof);
  if (sect) return students.order.filter(function (c) { return sect[c]; });
  if (isStaff_(prof) || prof.classes.indexOf('*') >= 0) return students.order.slice();
  var edt = readEdt_();
  var own = prof.classes.concat(edtClassesOf_(prof.name, edt)).filter(function (c, i, a) {
    return students.byClass[c] && a.indexOf(c) === i;
  });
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
        p.classes.concat(edtClassesOf_(p.rawName, edt)).forEach(function (k) { if (students.byClass[k] && own.indexOf(k) < 0) own.push(k); });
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

/** Secteur du surveillant connecté (null = tout le lycée) : rien d'une autre classe ne sort du serveur. */
var SECTEUR_ = null;

function secteurOf_(prof) {
  if (prof.role !== 'surveillant' || prof.classes.indexOf('*') >= 0) return null;
  var s = {};
  prof.classes.forEach(function (c) { if (c) s[c] = true; });
  return Object.keys(s).length ? s : null;
}

/** Retire des réponses tout ce qui porte une classe hors du secteur (listes, compteurs, fiches…). */
function filtreSecteur_(x, sect) {
  if (Array.isArray(x)) {
    return x.filter(function (e) {
      if (e && typeof e === 'object' && !Array.isArray(e)) {
        if (typeof e.classe === 'string' && e.classe && !sect[e.classe]) return false;
        if (typeof e.name === 'string' && Array.isArray(e.students) && !sect[e.name]) return false;
      }
      return true;
    }).map(function (e) { return filtreSecteur_(e, sect); });
  }
  if (x && typeof x === 'object' && !(x instanceof Date)) {
    var o = {};
    Object.keys(x).forEach(function (k) {
      var v = x[k];
      // listes de noms de classes (menus) : seulement celles du secteur
      if (k === 'classes' && Array.isArray(v) && v.every(function (c) { return typeof c === 'string'; })) {
        o[k] = v.filter(function (c) { return c === '*' || sect[c]; });
      } else o[k] = filtreSecteur_(v, sect);
    });
    return o;
  }
  return x;
}

function json_(obj) {
  if (SECTEUR_ && obj && obj.ok !== false) obj = filtreSecteur_(obj, SECTEUR_);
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

/** Nom sans civilité, accents ni ponctuation (« M. Alami » = « ALAMI »), pour l'import. */
function looseName_(s) {
  return normName_(s).normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f]/g, '')
    .replace(/^(m|mr|mme|mlle|melle|pr|prof|monsieur|madame|ذ|الاستاذ|الأستاذ|الأستاذة)[.\s]+/, '')
    .replace(/[^a-z0-9\u0600-\u06ff ]/g, '').replace(/\s+/g, ' ').trim();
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
    profs: (function () {
      var dep = {};
      readHoraires_().forEach(function (h) { dep[normName_(h.prof)] = h.le; });
      return t.profs.filter(function (p) { return p.rawName; }).map(function (p) {
        return { name: p.rawName, matiere: p.matiere, role: p.role, horaire: dep[normName_(p.rawName)] || '' };
      });
    })(),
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
  requireRole_(prof, GESTION_PROFS);
  var jour = String(req.jour || '').trim();
  if (JOURS.indexOf(jour) < 0) throw new Error('Jour invalide.');
  var seance = checkSeance_(req.seance);
  var classe = String(req.classe || '').trim();
  if (readStudents_().order.indexOf(classe) < 0) throw new Error('Classe inconnue : ' + classe);
  var name = String(req.prof || '').trim();
  var known = profTable_(ss_().getSheetByName(SHEET_PROFS), false).profs.some(function (p) {
    return normName_(p.rawName) === normName_(name);
  });
  if (!known && !isVacant_(name)) throw new Error('Professeur inconnu : ' + name);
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
  requireRole_(prof, GESTION_PROFS);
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
    if (!sessions[k]) sessions[k] = { prof: r.prof, matiere: r.matiere, savedAt: r.savedAt, absents: 0, retards: 0, eleves: [] };
    if (r.statut === 'Absent') sessions[k].absents++;
    if (r.statut === 'Retard') sessions[k].retards++;
    // noms des absents / retards : pour la surveillance (appeler les parents), pas pour le censeur
    if ((r.statut === 'Absent' || r.statut === 'Retard') && prof.role !== 'censeur') {
      sessions[k].eleves.push({ n: r.n, name: r.name, statut: r.statut, justif: r.justif || '' });
    }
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

/**
 * Emplois du temps en grille dans Google Sheets : un bloc par professeur (ou par classe),
 * les jours à gauche, les heures de 8 h à 18 h de gauche à droite, comme dans l'application.
 */
function edtGrilleSheet_(prof, req) {
  requireRole_(prof, GESTION_PROFS);
  var mode = req.mode === 'classe' ? 'classe' : 'prof';
  var edt = readEdt_();
  var mat = {};
  profTable_(ss_().getSheetByName(SHEET_PROFS), false).profs.forEach(function (p) { if (p.rawName) mat[normName_(p.rawName)] = p.matiere; });
  var keys = [];
  edt.forEach(function (e) { var k = mode === 'classe' ? e.classe : e.prof; if (keys.indexOf(k) < 0) keys.push(k); });
  keys.sort(function (a, b) { return a.localeCompare(b, 'fr', { numeric: true }); });
  if (req.valeur) keys = keys.filter(function (k) { return k === String(req.valeur); });
  if (!keys.length) throw new Error('Aucun emploi du temps à mettre en grille.');
  var name = mode === 'classe' ? 'EDT grilles classes' : 'EDT grilles professeurs';
  var width = 1 + SEANCES.length;
  var pad = function (row) { while (row.length < width) row.push(''); return row; };
  var rows = [], titres = [], heads = [], jours = [];
  rows.push(pad(['Emplois du temps — ' + (mode === 'classe' ? 'par classe' : 'par professeur') + ' — mis à jour le ' + nowStr_()]));
  keys.forEach(function (k) {
    var mine = edt.filter(function (e) { return (mode === 'classe' ? e.classe : e.prof) === k; });
    rows.push(pad([]));
    rows.push(pad([mode === 'classe' ? 'Classe ' + k : k + (mat[normName_(k)] ? ' · ' + mat[normName_(k)] : '') + ' · ' + mine.length + ' h / semaine']));
    titres.push(rows.length);
    rows.push(pad(['Jour'].concat(SEANCES.map(function (s) { return s.replace('-', ' – '); }))));
    heads.push(rows.length);
    JOURS.forEach(function (j) {
      rows.push(pad([j].concat(SEANCES.map(function (s) {
        return mine.filter(function (e) { return e.jour === j && e.seance === s; }).map(function (e) {
          return mode === 'classe' ? [mat[normName_(e.prof)] || '', e.prof, e.salle].filter(String).join('\n')
            : [e.classe, e.salle].filter(String).join('\n');
        }).join('\n—\n');
      }))));
      jours.push(rows.length);
    });
  });
  var ss = ss_();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var old = ss.getSheetByName(name);
    if (old) ss.deleteSheet(old);
    var sh = ss.insertSheet(name);
    var range = sh.getRange(1, 1, rows.length, width);
    range.setNumberFormat('@');
    range.setValues(rows);
    range.setWrap(true).setVerticalAlignment('middle').setHorizontalAlignment('center');
    sh.getRange(1, 1, 1, width).setFontWeight('bold').setHorizontalAlignment('left');
    titres.forEach(function (r) { sh.getRange(r, 1, 1, width).setFontWeight('bold').setFontColor('#1f4e79').setHorizontalAlignment('left'); });
    heads.forEach(function (r) {
      sh.getRange(r, 1, 1 + JOURS.length, width).setBorder(true, true, true, true, true, true);
      sh.getRange(r, 1, 1, width).setFontWeight('bold').setBackground('#1f4e79').setFontColor('#ffffff');
    });
    jours.forEach(function (r) { sh.getRange(r, 1, 1, 1).setFontWeight('bold').setBackground('#e8f0f8'); });
    sh.setColumnWidth(1, 90);
    for (var c = 2; c <= width; c++) sh.setColumnWidth(c, 105);
    sh.setFrozenRows(1);
    return { ok: true, sheet: name, blocs: keys.length, url: ss.getUrl() + '#gid=' + sh.getSheetId() };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Bilan du jour (directeur) : tout ce qu'ont fait profs, censeur,      */
/* surveillance — tableaux communs à l'écran, Excel et Google Sheets    */
/* ------------------------------------------------------------------ */

function bilan_(prof, req) {
  requireRole_(prof, ['directeur']);
  var date = checkDate_(req.date);
  var d = dashboard_(prof, { date: date });
  var cahier = readCahier_().filter(function (c) { return c.date === date; });
  var cahierOf = {};
  cahier.forEach(function (c) { cahierOf[c.seance + '|' + c.classe] = c; });
  var visesJour = readCahier_().filter(function (c) { return c.vise && c.viseLe.slice(0, 10) === date; });

  // 1) Professeurs : séances prévues / appels / cahier / visa
  var profRows = d.slots.map(function (s) {
    var c = cahierOf[s.seance + '|' + s.classe];
    var etat = s.appel ? 'Appel fait' : s.conge ? 'Prof absent' + (s.conge.motif ? ' (' + s.conge.motif + ')' : '') : 'Appel NON fait';
    return [s.seance, s.classe, s.prof, s.matiere || '', s.salle || '', etat,
            s.conge && s.conge.remplacant ? s.conge.remplacant : '',
            s.appel ? s.appel.absents : '', s.appel ? s.appel.retards : '',
            c ? c.contenu : (s.appel ? '— vide —' : ''), c ? (c.vise ? 'مؤشَّر عليه ✓' : 'Non visé') : ''];
  });

  // 2) Élèves absents / en retard (appels de la journée)
  var per = {};
  readAbsences_().forEach(function (r) {
    if (r.date !== date || r.n === '' || (r.statut !== 'Absent' && r.statut !== 'Retard')) return;
    var k = r.classe + '|' + r.n;
    var e = per[k] = per[k] || { classe: r.classe, n: r.n, name: r.name, massar: r.massar, a: [], r: [], j: 0 };
    var h = r.seance.replace(':00-', 'h-').replace(':00', 'h') + (r.matiere ? ' ' + r.matiere : '');
    if (r.statut === 'Absent') { e.a.push(h); if (r.justif) e.j++; } else e.r.push(h);
  });
  var eleves = Object.keys(per).map(function (k) { return per[k]; })
    .sort(function (a, b) { return a.classe.localeCompare(b.classe) || a.n - b.n; });
  var eleveRows = eleves.map(function (e) {
    return [e.classe, e.n, e.name, e.massar, e.a.length, e.j, e.r.length, e.a.join(' ; '), e.r.join(' ; ')];
  });

  // 3) Surveillance : retards à l'entrée, convocations
  var entrees = readEntrees_().filter(function (e) { return e.date === date; })
    .sort(function (a, b) { return a.heure.localeCompare(b.heure); });
  var convs = readConvocations_().filter(function (c) { return c.creee.slice(0, 10) === date || c.dateRdv === date; });

  var billets = readBillets_().filter(function (x) { return x.date === date; })
    .sort(function (a, b) { return a.heure.localeCompare(b.heure); });

  // 4) Rapports de comportement
  var raps = readRapports_().filter(function (r) { return r.date === date; });

  var tables = [
    { title: 'Professeurs : appels, cahier de textes, visa du censeur', key: 'profs',
      head: ['Séance', 'Classe', 'Professeur', 'Matière', 'Salle', 'État', 'Remplaçant', 'Abs.', 'Ret.', 'Cahier de textes', 'Visa'],
      rows: profRows },
    { title: 'Élèves absents ou en retard', key: 'eleves',
      head: ['Classe', 'N°', 'Nom et prénom', 'Code Massar', 'H. abs.', 'Dont justifiées', 'Retards', 'Heures d\'absence', 'Heures de retard'],
      rows: eleveRows },
    { title: 'Surveillance : retards à l\'entrée', key: 'entrees',
      head: ['Heure d\'arrivée', 'Classe', 'N°', 'Nom et prénom', 'Matière', 'Motif', 'Noté par'],
      rows: entrees.map(function (e) { return [e.heure, e.classe, e.n, e.name, e.matiere, e.motif, e.par]; }) },
    { title: 'Billets digitaux (reçus par les professeurs ?)', key: 'billets',
      head: ['Heure', 'Classe', 'N°', 'Nom et prénom', 'Type', 'Période', 'Matière', 'Motif', 'Par', 'Reçu par', 'Reçu le'],
      rows: billets.map(function (x) {
        return [x.heure, x.classe, x.n, x.name, x.type, x.periode, x.matiere, x.motif, x.par, x.recuPar || 'Pas encore', x.recuLe.slice(11, 16)];
      }) },
    { title: 'Surveillance : convocations des parents', key: 'convocations',
      head: ['Classe', 'N°', 'Nom et prénom', 'Motif', 'Rendez-vous', 'Statut', 'Par'],
      rows: convs.map(function (c) {
        return [c.classe, c.n, c.name, c.motif + (c.detail ? ' — ' + c.detail : ''),
                (c.dateRdv ? c.dateRdv.split('-').reverse().join('/') : '') + (c.heureRdv ? ' ' + c.heureRdv : ''), c.statut, c.par];
      }) },
    { title: 'Rapports de comportement', key: 'rapports',
      head: ['Heure', 'Classe', 'N°', 'Nom et prénom', 'Type', 'Gravité', 'Description', 'Auteur', 'Statut'],
      rows: raps.map(function (r) { return [r.heure, r.classe, r.n, r.name, r.type, r.gravite, r.description, r.auteur, r.statut]; }) },
    { title: 'Censeur : cahiers vises_ ce jour', key: 'visas',
      head: ['Date séance', 'Séance', 'Classe', 'Professeur', 'Visé par', 'Remarque'],
      rows: visesJour.map(function (c) { return [c.date.split('-').reverse().join('/'), c.seance, c.classe, c.prof, c.visePar, c.remarque]; }) }
  ];

  var faits = d.slots.filter(function (s) { return s.appel; }).length;
  var summary = {
    seances: d.slots.length, appels: faits,
    nonFaits: d.slots.filter(function (s) { return !s.appel && !s.conge; }).length,
    profsAbsents: d.slots.filter(function (s) { return !s.appel && s.conge; }).length,
    cahiers: cahier.length, cahiersVises: cahier.filter(function (c) { return c.vise; }).length,
    visesJour: visesJour.length,
    elevesAbs: eleves.filter(function (e) { return e.a.length; }).length,
    heuresAbs: eleves.reduce(function (t, e) { return t + e.a.length; }, 0),
    retards: eleves.reduce(function (t, e) { return t + e.r.length; }, 0),
    entrees: entrees.length, convocations: convs.length,
    billets: billets.length, billetsRecus: billets.filter(function (x) { return x.recuPar; }).length,
    rapports: raps.length, rapportsGraves: raps.filter(function (r) { return r.gravite === 'Grave'; }).length
  };
  return { ok: true, date: date, jour: d.jour, vacance: d.vacance, summary: summary, tables: tables };
}

function bilanSheet_(prof, req) {
  var b = bilan_(prof, req);
  var name = 'Bilan ' + b.date;
  var ss = ss_();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var old = ss.getSheetByName(name);
    if (old) ss.deleteSheet(old);
    var sh = ss.insertSheet(name);
    var width = 11, rows = [], bold = [], heads = [], S = b.summary;
    var pad = function (row) { row = row.slice(); while (row.length < width) row.push(''); return row; };
    rows.push(pad(['Bilan du jour — ' + (b.jour || 'Dimanche') + ' ' + b.date.split('-').reverse().join('/') +
      (b.vacance ? ' — VACANCES : ' + b.vacance : '')]));
    bold.push(rows.length);
    rows.push(pad(['Appels : ' + S.appels + '/' + S.seances + ' · non faits : ' + S.nonFaits + ' · profs absents : ' + S.profsAbsents +
      ' · cahiers remplis : ' + S.cahiers + ' (vises_ : ' + S.cahiersVises + ')']));
    rows.push(pad(['Élèves absents : ' + S.elevesAbs + ' (' + S.heuresAbs + ' h) · retards en classe : ' + S.retards +
      ' · retards à l\'entrée : ' + S.entrees + ' · convocations : ' + S.convocations + ' · rapports : ' + S.rapports +
      (S.rapportsGraves ? ' (' + S.rapportsGraves + ' graves)' : '')]));
    b.tables.forEach(function (t) {
      rows.push(pad([]));
      rows.push(pad([t.title + ' (' + t.rows.length + ')']));
      bold.push(rows.length);
      if (!t.rows.length) { rows.push(pad(['—'])); return; }
      rows.push(pad(t.head));
      heads.push(rows.length);
      t.rows.forEach(function (r) { rows.push(pad(r.map(function (v) { return v == null ? '' : String(v); }))); });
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
/* Import : listes d'élèves (Massar) et emploi du temps                 */
/* ------------------------------------------------------------------ */

/** Directeur : remplace la liste de chaque classe importée (les autres classes ne bougent pas). */
function importEleves_(prof, req) {
  requireRole_(prof, ['directeur']);
  var classes = Array.isArray(req.classes) ? req.classes : [];
  if (!classes.length) throw new Error('Rien à importer.');
  var total = 0, add = [], names = {};
  classes.forEach(function (c) {
    var classe = String(c.classe || '').trim().replace(/\s+/g, '');
    if (!/^[A-Za-z0-9ÀÉÈ._-]{2,20}$/.test(classe)) throw new Error('Nom de classe invalide : « ' + c.classe + ' ».');
    if (names[classe]) throw new Error('Classe en double : ' + classe);
    names[classe] = true;
    var seen = {};
    (c.students || []).forEach(function (st) {
      var n = Number(st.n), name = String(st.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
      var massar = String(st.massar || '').trim().toUpperCase().slice(0, 20);
      var ar = String(st.ar || '').trim().replace(/\s+/g, ' ').slice(0, 80);
      if (!(n > 0 && n < 1000 && Math.floor(n) === n)) throw new Error(classe + ' : numéro invalide (' + st.n + ').');
      if (seen[n]) throw new Error(classe + ' : le N° ' + n + ' apparaît deux fois.');
      if (!name) throw new Error(classe + ' : nom manquant pour le N° ' + n + '.');
      seen[n] = true;
      add.push([classe, n, name, massar, ar, txt_(st.sexe, 10), txt_(st.naissance, 20), txt_(st.lieu, 80), txt_(st.prenomAr, 60), txt_(st.prenom, 60)]);
      total++;
    });
  });
  if (!total || total > 5000) throw new Error('Nombre d\'élèves invalide (' + total + ').');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheet_(ss_(), SHEET_ELEVES, HEAD_ELEVES);
    ensureHeaders_(sh, HEAD_ELEVES);
    var before = readStudents_().order;
    var keep = dataRows_(sh, HEAD_ELEVES.length).filter(function (r) {
      return String(r[0]).trim() && !names[String(r[0]).trim()];
    });
    var rows = keep.concat(add.sort(function (a, b) { return a[0].localeCompare(b[0]) || a[1] - b[1]; }));
    var last = sh.getLastRow();
    if (last > 1) sh.getRange(2, 1, last - 1, HEAD_ELEVES.length).clearContent();
    sh.getRange(2, 1, rows.length, HEAD_ELEVES.length).setNumberFormat('@').setValues(rows.map(function (r) {
      return HEAD_ELEVES.map(function (h, i) { return String(r[i] == null ? '' : r[i]); });
    }));
    return { ok: true, eleves: total, classes: Object.keys(names).length,
             nouvelles: Object.keys(names).filter(function (c) { return before.indexOf(c) < 0; }) };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Listes complètes (sexe, date et lieu de naissance) pour imprimer « لائحة التلاميذ ».
 * Réservé à la direction et aux surveillants : ces détails ne partent jamais sur le téléphone des professeurs.
 */
function listesEleves_(prof) {
  requireRole_(prof, GESTION_ELEVES);
  var all = readStudents_(false, true);
  return { ok: true, annee: anneeScolaire_(), classes: all.order.map(function (c) { return { name: c, students: all.byClass[c] }; }) };
}

/** Directeur / censeur : importe l'emploi du temps. check = vérifier sans écrire ; mode = 'remplacer' ou 'ajouter'. */
/** Directeur : vide l'emploi du temps (après un mauvais import). Les absences déjà saisies restent. */
function viderEdt_(prof, req) {
  requireRole_(prof, ['directeur']);
  if (req.confirm !== 'EFFACER') throw new Error('Confirmation manquante.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ss_().getSheetByName(SHEET_EDT);
    var n = sh ? Math.max(sh.getLastRow() - 1, 0) : 0;
    if (n) sh.deleteRows(2, n);
    return { ok: true, cours: n };
  } finally {
    lock.releaseLock();
  }
}

function importEdt_(prof, req) {
  requireRole_(prof, GESTION_PROFS);
  var rows = Array.isArray(req.rows) ? req.rows : [];
  if (!rows.length || rows.length > 3000) throw new Error('Rien à importer.');
  var classes = readStudents_().order;
  var profs = {};
  profTable_(ss_().getSheetByName(SHEET_PROFS), false).profs.forEach(function (p) {
    if (!p.rawName) return;
    profs[normName_(p.rawName)] = p.rawName;
    var k = looseName_(p.rawName);
    if (k && !(k in profs)) profs[k] = p.rawName;
  });
  var findProf = function (n) { return profs[normName_(n)] || profs[looseName_(n)]; };
  // 'profs' (par défaut) : remplace seulement l'emploi du temps des professeurs présents dans le fichier ;
  // 'remplacer' : efface tout ; 'ajouter' : garde tout et ajoute.
  var mode = req.mode === 'ajouter' || req.mode === 'remplacer' ? req.mode : 'profs';
  var remplacer = mode === 'remplacer';
  var vises_ = {};
  if (mode === 'profs') rows.forEach(function (r) { var pn = findProf(r.prof); if (pn) vises_[normName_(pn)] = true; });
  var existing = remplacer ? [] : readEdt_().filter(function (e) { return !vises_[normName_(e.prof)]; });
  var used = {}, errors = [], ok = [];
  existing.forEach(function (e) {
    used['c|' + e.jour + '|' + e.seance + '|' + e.classe] = true;
    used['p|' + e.jour + '|' + e.seance + '|' + normName_(e.prof)] = true;
  });
  rows.forEach(function (r, i) {
    var line = r.line || i + 1, err = [];
    var jour = String(r.jour || '').trim(), seance = String(r.seance || '').trim(), classe = String(r.classe || '').trim();
    var pn = findProf(r.prof), salle = String(r.salle || '').trim().slice(0, 40);
    if (JOURS.indexOf(jour) < 0) err.push('jour « ' + r.jour + ' »');
    if (SEANCES.indexOf(seance) < 0) err.push('séance « ' + r.seance + ' »');
    if (classes.indexOf(classe) < 0) err.push('classe inconnue « ' + r.classe + ' »');
    if (!pn) err.push('professeur inconnu « ' + r.prof + ' »');
    if (!err.length) {
      if (used['c|' + jour + '|' + seance + '|' + classe]) err.push(classe + ' a déjà cours ' + jour + ' ' + seance);
      else if (used['p|' + jour + '|' + seance + '|' + normName_(pn)]) err.push(pn + ' a déjà cours ' + jour + ' ' + seance);
    }
    if (err.length) { errors.push({ line: line, message: err.join(', ') }); return; }
    used['c|' + jour + '|' + seance + '|' + classe] = true;
    used['p|' + jour + '|' + seance + '|' + normName_(pn)] = true;
    ok.push([jour, seance, classe, pn, salle]);
  });
  if (req.check) return { ok: true, valid: ok.length, errors: errors.slice(0, 200), nbErrors: errors.length };
  var vider = req.vider === true && mode === 'profs' && Object.keys(vises_).length === 1;
  if (!ok.length && !vider) throw new Error('Aucune ligne valide.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheet_(ss_(), SHEET_EDT, HEAD_EDT);
    ensureHeaders_(sh, HEAD_EDT);
    if (remplacer) {
      var last = sh.getLastRow();
      if (last > 1) sh.deleteRows(2, last - 1);
    } else if (mode === 'profs') {
      var data = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, HEAD_EDT.length).getValues() : [];
      for (var d = data.length - 1; d >= 0; d--) if (vises_[normName_(String(data[d][3]))]) sh.deleteRow(d + 2);
    }
    var start = sh.getLastRow() + 1;
    if (ok.length) sh.getRange(start, 1, ok.length, 5).setNumberFormat('@').setValues(ok);
    return { ok: true, imported: ok.length, skipped: errors.length, profs: Object.keys(vises_).length };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Archiver l'année : les lignes datées d'avant une date partent dans   */
/* un nouveau fichier Google Sheets « Hodor – Archive … »               */
/* ------------------------------------------------------------------ */

var ARCHIVE_SHEETS = [
  [SHEET_ABS, 0], [SHEET_JOURNAL, 2], [SHEET_ENTREE, 1], [SHEET_BILLETS, 1], [SHEET_CAHIER, 0],
  [SHEET_COMPORT, 1], [SHEET_CONVOC, 1], [SHEET_AVIS, 1], [SHEET_CONGES, 2], [SHEET_NOTES, 10]
];

function archiver_(prof, req) {
  requireRole_(prof, ['directeur']);
  var avant = checkDate_(req.avant);
  if (req.confirm !== 'ARCHIVER') throw new Error('Confirmation manquante.');
  if (avant > today_()) throw new Error('La date doit être passée.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var ss = ss_(), counts = {}, arch = null, total = 0;
    ARCHIVE_SHEETS.forEach(function (a) {
      var sh = ss.getSheetByName(a[0]);
      if (!sh || sh.getLastRow() < 2) return;
      var width = sh.getLastColumn();
      var head = sh.getRange(1, 1, 1, width).getValues()[0];
      var data = sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues();
      var old = [], keep = [];
      data.forEach(function (r) {
        var d = cellDate_(r[a[1]]) || String(r[a[1]]).slice(0, 10);
        (/^\d{4}-\d{2}-\d{2}$/.test(d) && d < avant ? old : keep).push(r);
      });
      if (!old.length) return;
      if (!arch) arch = SpreadsheetApp.create('Hodor – Archive jusqu\'au ' + avant.split('-').reverse().join('-'));
      var as = arch.insertSheet(a[0]);
      as.getRange(1, 1, 1, width).setValues([head]).setFontWeight('bold');
      as.getRange(2, 1, old.length, width).setValues(old);
      as.setFrozenRows(1);
      sh.getRange(2, 1, data.length, width).clearContent();
      if (keep.length) sh.getRange(2, 1, keep.length, width).setValues(keep);
      counts[a[0]] = old.length;
      total += old.length;
    });
    if (!arch) return { ok: true, total: 0, counts: counts };
    var first = arch.getSheetByName('Sheet1') || arch.getSheetByName('Feuille 1') || arch.getSheetByName('Hoja 1');
    if (first && arch.getSheets().length > 1) arch.deleteSheet(first);
    return { ok: true, total: total, counts: counts, url: arch.getUrl(), name: arch.getName() };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Autorisations et dispenses des élèves (surveillance) ---------- */

function autorFolder_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('AUTOR_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* supprimé : recréé */ } }
  var f = DriveApp.createFolder('Hodor · Autorisations et dispenses des élèves');
  f.setDescription('Certificats de dispense et autorisations des élèves. Dossier privé : ne pas partager.');
  props.setProperty('AUTOR_FOLDER_ID', f.getId());
  return f;
}

function readAutor_() {
  var sh = ss_() && ss_().getSheetByName(SHEET_AUTOR);
  if (!sh) return [];
  return dataRows_(sh, HEAD_AUTOR.length).map(function (r, i) {
    return { row: i + 2, id: String(r[0]), cree: String(r[1]), classe: String(r[2]), n: Number(r[3]), name: String(r[4]),
             type: String(r[5]), du: cellDate_(r[6]) || String(r[6]), au: cellDate_(r[7]) || String(r[7]), detail: String(r[8]),
             fid: String(r[10]), par: String(r[11]) };
  }).filter(function (a) { return a.id; });
}

/** Le surveillant (ou le directeur) accorde une autorisation / enregistre une dispense, avec la pièce justificative. */
function saveAutorisation_(prof, req) {
  requireRole_(prof, GESTION_ELEVES);
  var classe = checkClasse_(prof, req.classe), st = studentOf_(classe, req.n);
  var type = String(req.type || '');
  if (TYPES_AUTOR.indexOf(type) < 0) throw new Error('Type d\'autorisation invalide.');
  var du = checkDate_(req.du || today_()), au = checkDate_(req.au || du);
  if (au < du) throw new Error('La date de fin est avant la date de début.');
  var fileUrl = '', fileId = '';
  var f = req.fichier;
  if (f && f.data) {
    if (TYPES_CERTIF.indexOf(String(f.type)) < 0) throw new Error('Pièce jointe : photo (JPG, PNG) ou PDF.');
    if (String(f.data).length > 8 * 1024 * 1024) throw new Error('Pièce jointe trop lourde (maximum 6 Mo).');
    var ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' }[f.type];
    var file = autorFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(f.data), f.type,
      du + ' ' + classe + ' N' + st.n + ' - ' + type.replace(/[^\wÀ-ÿ' -]/g, '') + ext));
    fileUrl = file.getUrl(); fileId = file.getId();
  }
  var id = Utilities.getUuid();
  appendT_(sheetT_(SHEET_AUTOR, HEAD_AUTOR), [id, nowStr_(), classe, st.n, st.name, type, du, au, txt_(req.detail, 200), fileUrl, fileId, prof.name]);
  return { ok: true, id: id };
}

/** Liste : en cours (par défaut), ou tout l'historique d'un élève. */
function autorisations_(prof, req) {
  requireRole_(prof, STAFF);
  var t = today_(), allowed = {};
  allowedClasses_(prof, readStudents_()).forEach(function (c) { allowed[c] = true; });
  var list = readAutor_().filter(function (a) {
    if (!allowed[a.classe]) return false;
    if (req.classe && a.classe !== req.classe) return false;
    if (req.n && a.n !== Number(req.n)) return false;
    return req.tout || a.au >= t;
  }).sort(function (a, b) { return b.du.localeCompare(a.du); }).map(function (a) {
    return { id: a.id, classe: a.classe, n: a.n, name: a.name, type: a.type, du: a.du, au: a.au, detail: a.detail,
             piece: !!a.fid, par: a.par, cree: a.cree, actif: a.du <= t && t <= a.au };
  });
  return { ok: true, autorisations: list, types: TYPES_AUTOR };
}

function deleteAutorisation_(prof, req) {
  requireRole_(prof, GESTION_ELEVES);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var a = readAutor_().filter(function (x) { return x.id === String(req.id); })[0];
    if (!a) throw new Error('Autorisation introuvable.');
    checkClasse_(prof, a.classe);
    if (a.fid) { try { DriveApp.getFileById(a.fid).setTrashed(true); } catch (e) { /* déjà supprimé */ } }
    ss_().getSheetByName(SHEET_AUTOR).deleteRow(a.row);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function autorisationFichier_(prof, req) {
  requireRole_(prof, STAFF);
  var a = readAutor_().filter(function (x) { return x.id === String(req.id); })[0];
  if (!a || !a.fid) throw new Error('Pas de pièce jointe.');
  checkClasse_(prof, a.classe);
  var blob = DriveApp.getFileById(a.fid).getBlob();
  return { ok: true, type: blob.getContentType(), name: blob.getName(), data: Utilities.base64Encode(blob.getBytes()) };
}

/** Pour l'appel du professeur : dispenses / autorisations en cours dans ses classes (sans pièce jointe). */
function autorPourProf_(classes) {
  var t = today_(), set = {};
  classes.forEach(function (c) { set[c] = true; });
  return readAutor_().filter(function (a) { return set[a.classe] && a.du <= t && t <= a.au; })
    .map(function (a) { return { classe: a.classe, n: a.n, type: a.type, au: a.au }; });
}

/* ---------- Sauvegarde automatique (copie de la Google Sheet chaque dimanche) ---------- */

var SAUV_GARDER = 8;   // on garde les 8 dernières copies (2 mois)

function sauvFolder_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('SAUV_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* supprimé : recréé */ } }
  var f = DriveApp.createFolder('Hodor · Sauvegardes');
  f.setDescription('Copies automatiques de la Google Sheet de Hodor. Dossier privé : ne pas partager.');
  props.setProperty('SAUV_FOLDER_ID', f.getId());
  return f;
}

/** Fait une copie complète de la Google Sheet et ne garde que les plus récentes. */
function sauvegarder_() {
  var ss = ss_(), folder = sauvFolder_();
  var nom = 'Hodor – Sauvegarde ' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH-mm');
  var copie = DriveApp.getFileById(ss.getId()).makeCopy(nom, folder);
  var list = [], it = folder.getFiles();
  while (it.hasNext()) { var f = it.next(); if (/^Hodor – Sauvegarde /.test(f.getName())) list.push(f); }
  list.sort(function (a, b) { return b.getName().localeCompare(a.getName()); });
  list.slice(SAUV_GARDER).forEach(function (f) { f.setTrashed(true); });
  PropertiesService.getScriptProperties().setProperty('SAUV_DERNIERE', nowStr_());
  return { nom: nom, url: copie.getUrl() };
}

/** Déclencheur du dimanche soir (ne pas renommer). */
function sauvegardeHebdo() { sauvegarder_(); }

/**
 * À lancer UNE fois depuis l'éditeur Apps Script (▶ Exécuter) pour accepter les autorisations :
 * active la sauvegarde chaque dimanche vers 20 h et fait une première copie.
 */
function activerSauvegarde() {
  activerDeclencheur_();
  return sauvegarder_();
}

function activerDeclencheur_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sauvegardeHebdo') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sauvegardeHebdo').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(20).create();
}

function sauvegardeAction_(prof, req) {
  requireRole_(prof, ['directeur']);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var faite = null;
    if (req.activer) activerDeclencheur_();
    if (req.faire || req.activer) faite = sauvegarder_();
    var actif = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'sauvegardeHebdo'; });
    var props = PropertiesService.getScriptProperties(), fid = props.getProperty('SAUV_FOLDER_ID'), url = '';
    if (fid) { try { url = DriveApp.getFolderById(fid).getUrl(); } catch (e) { /* absent */ } }
    return { ok: true, actif: actif, derniere: props.getProperty('SAUV_DERNIERE') || '', dossier: url, faite: faite };
  } finally {
    lock.releaseLock();
  }
}

/** Le directeur efface la liste d'une classe (feuille Élèves). Absences et historique restent dans leurs feuilles. */
function effacerClasse_(prof, req) {
  requireRole_(prof, ['directeur']);
  var classe = String(req.classe || '').trim();
  if (!classe || req.confirm !== classe) throw new Error('Confirmation manquante : tapez le nom de la classe.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ss_().getSheetByName(SHEET_ELEVES);
    if (!sh || sh.getLastRow() < 2) throw new Error('Aucune liste.');
    var w = Math.max(sh.getLastColumn(), HEAD_ELEVES.length);
    var data = sh.getRange(2, 1, sh.getLastRow() - 1, w).getValues();
    var keep = data.filter(function (r) { return String(r[0]).trim() !== classe; });
    var n = data.length - keep.length;
    if (!n) throw new Error('Classe introuvable : ' + classe);
    sh.getRange(2, 1, data.length, w).clearContent();
    if (keep.length) sh.getRange(2, 1, keep.length, w).setValues(keep);
    return { ok: true, eleves: n };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Copie d'un semestre SANS RIEN EFFACER : un nouveau fichier Google Sheets avec les lignes datées
 * du … au … (notes : celles du semestre choisi), plus la liste des élèves. L'application ne change pas.
 */
function copieSemestre_(prof, req) {
  requireRole_(prof, ['directeur']);
  var du = checkDate_(req.du), au = checkDate_(req.au), sem = checkSemestre_(req.semestre), annee = anneeScolaire_();
  if (du > au) throw new Error('La date de début est après la date de fin.');
  var ss = ss_(), counts = {}, total = 0;
  var fr = function (d) { return d.split('-').reverse().join('/'); };
  var copie = SpreadsheetApp.create('Hodor – Copie ' + sem + ' ' + annee + ' (' + fr(du) + ' au ' + fr(au) + ')');
  var put = function (name, head, rows) {
    var sh = copie.insertSheet(name);
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    if (rows.length) sh.getRange(2, 1, rows.length, head.length).setValues(rows);
    sh.setFrozenRows(1);
  };
  ARCHIVE_SHEETS.forEach(function (a) {
    var sh = ss.getSheetByName(a[0]);
    if (!sh || sh.getLastRow() < 2) return;
    var width = sh.getLastColumn();
    var head = sh.getRange(1, 1, 1, width).getValues()[0];
    var rows = sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues().filter(function (r) {
      if (a[0] === SHEET_NOTES) return String(r[0]) === annee && String(r[1]) === sem;
      var d = cellDate_(r[a[1]]) || String(r[a[1]]).slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= du && d <= au;
    });
    if (!rows.length) return;
    put(a[0], head, rows);
    counts[a[0]] = rows.length;
    total += rows.length;
  });
  var el = ss.getSheetByName(SHEET_ELEVES);
  if (el && el.getLastRow() > 1) {
    var w = el.getLastColumn();
    put(SHEET_ELEVES, el.getRange(1, 1, 1, w).getValues()[0], el.getRange(2, 1, el.getLastRow() - 1, w).getValues());
  }
  var res = copie.insertSheet('Résumé', 0);
  var lines = [['Copie du semestre', sem + ' · ' + annee], ['Période', fr(du) + ' au ' + fr(au)], ['Faite le', nowStr_() + ' par ' + prof.name],
               ['Rien n\'a été effacé dans Hodor.', '']].concat(Object.keys(counts).map(function (k) { return [k, counts[k]]; }));
  res.getRange(1, 1, lines.length, 2).setValues(lines);
  var first = copie.getSheetByName('Sheet1') || copie.getSheetByName('Feuille 1') || copie.getSheetByName('Hoja 1');
  if (first && copie.getSheets().length > 1) copie.deleteSheet(first);
  return { ok: true, total: total, counts: counts, url: copie.getUrl(), name: copie.getName() };
}

/* ------------------------------------------------------------------ */
/* Notes des contrôles continus (CC1, CC2) remises à la surveillance    */
/* ------------------------------------------------------------------ */

function anneeScolaire_() {
  var t = today_(), y = Number(t.slice(0, 4)) - (Number(t.slice(5, 7)) >= 9 ? 0 : 1);
  return y + '-' + (y + 1);
}

function checkSemestre_(s) {
  s = String(s || '').trim();
  if (s !== 'S1' && s !== 'S2') throw new Error('Semestre invalide.');
  return s;
}

function readNotes_() {
  var sh = ss_().getSheetByName(SHEET_NOTES);
  if (!sh) return [];
  return dataRows_(sh, HEAD_NOTES.length).map(function (r) {
    return { annee: String(r[0]), semestre: String(r[1]), classe: String(r[2]), n: Number(r[3]), name: String(r[4]),
             massar: String(r[5]), matiere: String(r[6]), prof: String(r[7]),
             cc1: r[8] === '' || r[8] == null ? '' : String(r[8]), cc2: r[9] === '' || r[9] == null ? '' : String(r[9]),
             savedAt: String(r[10]) };
  }).filter(function (x) { return x.classe && x.n; });
}

function noteVal_(v) {
  if (v === '' || v == null) return '';
  var x = Number(String(v).replace(',', '.').trim());
  if (!(x >= 0 && x <= 20)) throw new Error('Note invalide : « ' + v + ' » (entre 0 et 20).');
  return String(Math.round(x * 100) / 100);
}

/** Notes d'une classe : un professeur voit sa matière ; le personnel voit toutes les matières. */
function notesClasse_(prof, req) {
  var classe = checkClasse_(prof, req.classe), semestre = checkSemestre_(req.semestre), annee = anneeScolaire_();
  var matiere = isStaff_(prof) ? String(req.matiere || '') : (prof.matiere || String(req.matiere || ''));
  var notes = readNotes_().filter(function (x) {
    return x.annee === annee && x.semestre === semestre && x.classe === classe && (!matiere || x.matiere === matiere);
  });
  return { ok: true, annee: annee, semestre: semestre, classe: classe, matiere: matiere,
           students: readStudents_().byClass[classe] || [], notes: notes };
}

/** Le professeur remet les notes CC1 / CC2 de sa matière pour une classe (remplace la version précédente). */
function saveNotes_(prof, req) {
  if (prof.role !== 'prof') throw new Error('Seuls les professeurs saisissent les notes.');
  var classe = checkClasse_(prof, req.classe), semestre = checkSemestre_(req.semestre), annee = anneeScolaire_();
  var matiere = txt_(prof.matiere || req.matiere, 60);
  if (!matiere) throw new Error('Choisissez la matière.');
  var students = readStudents_().byClass[classe] || [];
  var byN = {};
  students.forEach(function (st) { byN[st.n] = st; });
  var now = nowStr_(), rows = [];
  (req.notes || []).forEach(function (x) {
    var st = byN[Number(x.n)];
    if (!st) return;
    var cc1 = noteVal_(x.cc1), cc2 = noteVal_(x.cc2);
    if (cc1 === '' && cc2 === '') return;
    rows.push([annee, semestre, classe, String(st.n), st.name, st.massar, matiere, prof.name, cc1, cc2, now]);
  });
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheetT_(SHEET_NOTES, HEAD_NOTES);
    var data = dataRows_(sh, HEAD_NOTES.length);
    for (var i = data.length - 1; i >= 0; i--) {
      var r = data[i];
      if (String(r[0]) === annee && String(r[1]) === semestre && String(r[2]) === classe && String(r[6]) === matiere) sh.deleteRows(i + 2, 1);
    }
    if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, HEAD_NOTES.length).setNumberFormat('@').setValues(rows);
    return { ok: true, saved: rows.length, savedAt: now, matiere: matiere };
  } finally {
    lock.releaseLock();
  }
}

/** Personnel : quelles matières ont remis leurs notes, classe par classe (matières attendues d'après l'horaire). */
function notesSuivi_(prof, req) {
  requireAdmin_(prof);
  var semestre = checkSemestre_(req.semestre), annee = anneeScolaire_();
  var all = readStudents_();
  var mat = {};
  profTable_(ss_().getSheetByName(SHEET_PROFS), false).profs.forEach(function (p) { if (p.rawName) mat[normName_(p.rawName)] = p.matiere; });
  var grid = {};
  var cell = function (classe, matiere, prof) {
    var g = grid[classe] = grid[classe] || {};
    return g[matiere] = g[matiere] || { matiere: matiere, prof: prof || '', cc1: 0, cc2: 0, savedAt: '' };
  };
  readEdt_().forEach(function (e) {
    var m = mat[normName_(e.prof)];
    if (m && all.byClass[e.classe]) cell(e.classe, m, e.prof);
  });
  var notes = readNotes_().filter(function (x) { return x.annee === annee && x.semestre === semestre; });
  notes.forEach(function (x) {
    var c = cell(x.classe, x.matiere, x.prof);
    c.prof = x.prof;
    if (x.cc1 !== '') c.cc1++;
    if (x.cc2 !== '') c.cc2++;
    if (x.savedAt > c.savedAt) c.savedAt = x.savedAt;
  });
  var classes = (req.classe ? [req.classe] : all.order).map(function (c) {
    var g = grid[c] || {};
    return { classe: c, effectif: (all.byClass[c] || []).length,
             matieres: Object.keys(g).sort().map(function (k) { return g[k]; }) };
  });
  return { ok: true, annee: annee, semestre: semestre, classes: classes,
           notes: req.withNotes ? notes : undefined };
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
    profs: t.profs.filter(function (p) { return p.rawName && p.role === 'prof'; }).map(function (p) {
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
  requireRole_(prof, GESTION_PROFS);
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
  requireRole_(prof, GESTION_PROFS);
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
  requireRole_(prof, GESTION_PROFS);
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
  requireRole_(prof, GESTION_PROFS);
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
  requireRole_(prof, GESTION_ELEVES);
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


/* ------------------------------------------------------------------ */
/* Outils communs aux nouvelles feuilles                               */
/* ------------------------------------------------------------------ */

function nowStr_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }

function txt_(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 300); }

/** Feuille créée à la demande, en-têtes complétées, colonnes en texte. */
function sheetT_(name, head) {
  var sh = sheet_(ss_(), name, head);
  ensureHeaders_(sh, head);
  return sh;
}

function appendT_(sh, row) {
  var r = sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  return r;
}

/** Ligne (2…) dont la 1re colonne vaut id, ou 0. */
function rowById_(sh, width, id) {
  var rows = dataRows_(sh, width);
  for (var i = 0; i < rows.length; i++) if (String(rows[i][0]) === String(id)) return i + 2;
  return 0;
}

function studentOf_(classe, n) {
  var s = (readStudents_().byClass[classe] || []).filter(function (x) { return Number(x.n) === Number(n); })[0];
  if (!s) throw new Error('Élève N° ' + n + ' introuvable en ' + classe + '.');
  return s;
}

function checkHeure_(h) {
  h = String(h || '').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(h)) throw new Error('Heure invalide.');
  return h;
}

/* ------------------------------------------------------------------ */
/* Rapports de comportement                                            */
/* ------------------------------------------------------------------ */

function readRapports_() {
  var sh = ss_().getSheetByName(SHEET_COMPORT);
  if (!sh) return [];
  return dataRows_(sh, HEAD_COMPORT.length).map(function (r, i) {
    return { row: i + 2, id: String(r[0]), date: cellDate_(r[1]), heure: String(r[2]), classe: String(r[3]), n: Number(r[4]),
             name: String(r[5]), type: String(r[6]), gravite: String(r[7]), description: String(r[8]), mesure: String(r[9]),
             auteur: String(r[10]), statut: String(r[11]) || 'Nouveau', suivi: String(r[12]), savedAt: String(r[13]) };
  }).filter(function (r) { return r.id; });
}

/** Un professeur (ou la direction) signale un comportement ; id = identifiant du téléphone (pas de doublon). */
function saveRapport_(prof, req) {
  var classe = checkClasse_(prof, req.classe);
  var st = studentOf_(classe, req.n);
  var date = checkDate_(req.date || today_());
  var heure = req.heure ? checkHeure_(req.heure) : Utilities.formatDate(new Date(), TZ, 'HH:mm');
  var type = String(req.type || '');
  if (TYPES_COMPORT.indexOf(type) < 0) throw new Error('Type de comportement invalide.');
  var gravite = type === 'Positif' ? 'Positif' : String(req.gravite || '');
  if (type !== 'Positif' && GRAVITES.indexOf(gravite) < 0) throw new Error('Choisissez la gravité.');
  var description = txt_(req.description, 600);
  if (!description) throw new Error('Décrivez ce qui s\'est passé.');
  var id = String(req.id || '').trim();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) throw new Error('ID d\'envoi invalide.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheetT_(SHEET_COMPORT, HEAD_COMPORT);
    if (rowById_(sh, 1, id)) return { ok: true, duplicate: true, id: id };
    appendT_(sh, [id, date, heure, classe, st.n, st.name, type, gravite, description, txt_(req.mesure, 200),
                  prof.name, 'Nouveau', '', nowStr_()]);
    return { ok: true, id: id };
  } finally {
    lock.releaseLock();
  }
}

/** Direction : tous les rapports ; professeur : ceux qu'il a écrits. Filtres : from, to, classe, n. */
function rapports_(prof, req) {
  var from = req.from ? checkDate_(req.from) : '0000-00-00', to = req.to ? checkDate_(req.to) : '9999-12-31';
  var list = readRapports_().filter(function (r) {
    if (!isStaff_(prof) && r.auteur !== prof.name) return false;
    if (req.classe && r.classe !== req.classe) return false;
    if (req.n && r.n !== Number(req.n)) return false;
    return r.date >= from && r.date <= to;
  }).sort(function (a, b) { return (b.date + b.heure).localeCompare(a.date + a.heure); });
  return { ok: true, rapports: list.map(function (r) { delete r.row; return r; }) };
}

function traiterRapport_(prof, req) {
  requireRole_(prof, GESTION_ELEVES);
  var statut = String(req.statut || '');
  if (STATUTS_RAPPORT.indexOf(statut) < 0) throw new Error('Statut invalide.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ss_().getSheetByName(SHEET_COMPORT);
    var row = sh ? rowById_(sh, 1, req.id) : 0;
    if (!row) throw new Error('Rapport introuvable.');
    var suivi = req.suivi == null ? String(sh.getRange(row, 13).getValues()[0][0]) : txt_(req.suivi, 300);
    sh.getRange(row, 12, 1, 2).setValues([[statut, suivi]]);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Cahier de textes (contenu de la séance, saisi avec l'appel)          */
/* ------------------------------------------------------------------ */

function saveCahier_(ss, date, seance, classe, prof, contenu, now) {
  contenu = txt_(contenu, 300);
  var sh = sheet_(ss, SHEET_CAHIER, HEAD_CAHIER);
  ensureHeaders_(sh, HEAD_CAHIER);
  var rows = dataRows_(sh, HEAD_CAHIER.length), keep = null;
  for (var i = rows.length - 1; i >= 0; i--) {
    if (cellDate_(rows[i][0]) === date && String(rows[i][1]) === seance && String(rows[i][2]) === classe) {
      // Le visa reste si le texte n'a pas changé ; un texte modifié doit être revisé.
      if (String(rows[i][5]) === contenu) keep = rows[i].slice(7, 12);
      sh.deleteRows(i + 2, 1);
    }
  }
  if (contenu) appendT_(sh, [date, seance, classe, prof.name, prof.matiere, contenu, now].concat(keep || ['', '', '', '', '']));
}

function readCahier_() {
  var sh = ss_().getSheetByName(SHEET_CAHIER);
  if (!sh) return [];
  return dataRows_(sh, HEAD_CAHIER.length).map(function (r) {
    return { date: cellDate_(r[0]), seance: String(r[1]), classe: String(r[2]), prof: String(r[3]),
             matiere: String(r[4]), contenu: String(r[5]), vise: isVise_(r[7]),
             visePar: String(r[8]), viseLe: String(r[9]), remarque: String(r[10]), etat: String(r[11] == null ? '' : r[11]) };
  });
}

function cahierOf_(date, seance, classe) {
  var e = readCahier_().filter(function (c) { return c.date === date && c.seance === seance && c.classe === classe; })[0];
  return e ? e.contenu : '';
}

/** Visa vu par le professeur dans l'écran d'appel. */
function cahierVisaOf_(date, seance, classe) {
  var e = readCahier_().filter(function (c) { return c.date === date && c.seance === seance && c.classe === classe; })[0];
  return e && (e.vise || e.remarque || e.etat) ? { vise: e.vise, par: e.visePar, le: e.viseLe, remarque: e.remarque, etat: e.etat } : null;
}

/** Censeur / directeur : vise (ou retire le visa) d'une ou plusieurs séances. */
function viserCahier_(prof, req) {
  requireRole_(prof, GESTION_PROFS);
  var items = Array.isArray(req.items) ? req.items : [{ date: req.date, seance: req.seance, classe: req.classe }];
  if (!items.length || items.length > 300) throw new Error('Rien à viser.');
  var vise = req.vise !== false;
  var remarque = req.remarque == null ? null : txt_(req.remarque, 200);
  var etat = req.etat == null ? null : String(req.etat);
  if (etat !== null && etat !== '' && ETATS_CAHIER.indexOf(etat) < 0) throw new Error('État invalide.');
  var want = {};
  items.forEach(function (it) { want[checkDate_(it.date) + '|' + String(it.seance) + '|' + String(it.classe)] = true; });
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheetT_(SHEET_CAHIER, HEAD_CAHIER);
    ensureHeaders_(sh, HEAD_CAHIER);
    var rows = dataRows_(sh, HEAD_CAHIER.length), n = 0, now = nowStr_();
    rows.forEach(function (r, i) {
      if (!want[cellDate_(r[0]) + '|' + String(r[1]) + '|' + String(r[2])]) return;
      var rem = remarque == null ? String(r[10]) : remarque;
      var et = etat == null ? String(r[11] == null ? '' : r[11]) : etat;
      // visa déjà posé : on garde son auteur et sa date
      var keepVisa = vise && isVise_(r[7]) && String(r[9]);
      sh.getRange(i + 2, 8, 1, 5).setNumberFormat('@')
        .setValues([vise ? [VISE, keepVisa ? String(r[8]) : prof.name, keepVisa ? String(r[9]) : now, rem, et] : [NON_VISE, '', '', rem, et]]);
      n++;
    });
    if (!n) throw new Error('Séance introuvable dans le cahier de textes.');
    return { ok: true, n: n, vise: vise };
  } finally {
    lock.releaseLock();
  }
}

/** Censeur / directeur : cahier de textes d'une période et taux de remplissage par professeur. */
/** Censeur / directeur : chaque professeur avec matière, classes, salles, heures et avancement du cahier de textes. */
function equipe_(prof, req) {
  requireRole_(prof, GESTION_PROFS);
  var from = checkDate_(req.from), to = checkDate_(req.to);
  var edt = readEdt_(), all = readStudents_();
  var cah = {};
  readCahier_().forEach(function (c) { if (c.date >= from && c.date <= to) cah[c.date + '|' + c.seance + '|' + c.classe] = c; });
  var stat = {}, seen = {};
  var st = function (name) {
    var k = normName_(name);
    return stat[k] = stat[k] || { appels: 0, remplis: 0, vises: 0, dernier: '', dernierVisa: '' };
  };
  readAbsences_().forEach(function (r) {
    if (r.date < from || r.date > to) return;
    var k = r.date + '|' + r.seance + '|' + r.classe;
    if (seen[k]) return;
    seen[k] = true;
    var x = st(r.prof);
    x.appels++;
    if (cah[k]) { x.remplis++; if (cah[k].vise) x.vises++; }
  });
  Object.keys(cah).forEach(function (k) {
    var c = cah[k], x = st(c.prof);
    if (c.date > x.dernier) x.dernier = c.date;
    if (c.vise && c.viseLe > x.dernierVisa) x.dernierVisa = c.viseLe;
  });
  var profs = profTable_(ss_().getSheetByName(SHEET_PROFS), false).profs.filter(function (p) {
    return p.rawName && (p.role || 'prof') === 'prof';
  }).map(function (p) {
    var mine = edt.filter(function (e) { return normName_(e.prof) === normName_(p.rawName); });
    var salles = [];
    mine.forEach(function (e) { if (e.salle && salles.indexOf(e.salle) < 0) salles.push(e.salle); });
    var classes = (p.classes.indexOf('*') >= 0 ? [] : p.classes).concat(edtClassesOf_(p.rawName, edt))
      .filter(function (c, i, a) { return all.byClass[c] && a.indexOf(c) === i; });
    var x = stat[normName_(p.rawName)] || st(p.rawName);
    return { name: p.rawName, matiere: p.matiere, classes: classes, salles: salles.sort(), heures: mine.length,
             appels: x.appels, remplis: x.remplis, vises: x.vises, dernier: x.dernier, dernierVisa: x.dernierVisa };
  }).sort(function (a, b) { return a.name.localeCompare(b.name); });
  return { ok: true, from: from, to: to, profs: profs };
}

function cahier_(prof, req) {
  requireRole_(prof, GESTION_PROFS);
  var from = checkDate_(req.from), to = checkDate_(req.to);
  var entries = readCahier_().filter(function (c) {
    return c.date >= from && c.date <= to && (!req.classe || c.classe === req.classe);
  });
  var rempli = {}, missing = [];
  entries.forEach(function (c) { rempli[c.date + '|' + c.seance + '|' + c.classe] = c; });
  var per = {}, seen = {};
  readAbsences_().forEach(function (r) {
    if (r.date < from || r.date > to || (req.classe && r.classe !== req.classe)) return;
    var k = r.date + '|' + r.seance + '|' + r.classe;
    if (seen[k]) return;
    seen[k] = true;
    var p = per[r.prof] = per[r.prof] || { name: r.prof, matiere: '', appels: 0, remplis: 0, vises: 0, complets: 0, incomplets: 0 };
    if (!p.matiere && r.matiere) p.matiere = r.matiere;
    p.appels++;
    if (rempli[k]) {
      p.remplis++;
      if (rempli[k].vise) p.vises++;
      if (rempli[k].etat === 'Complet') p.complets++;
      if (rempli[k].etat === 'Incomplet') p.incomplets++;
    }
    else missing.push({ date: r.date, seance: r.seance, classe: r.classe, prof: r.prof, matiere: r.matiere });
  });
  var profs = Object.keys(per).map(function (k) { return per[k]; })
    .sort(function (a, b) { return (a.remplis / a.appels) - (b.remplis / b.appels) || a.name.localeCompare(b.name); });
  entries.sort(function (a, b) { return (b.date + b.seance).localeCompare(a.date + a.seance) || a.classe.localeCompare(b.classe); });
  missing.sort(function (a, b) { return (b.date + b.seance).localeCompare(a.date + a.seance) || a.classe.localeCompare(b.classe); });
  return { ok: true, entries: entries, profs: profs, missing: missing };
}

/* ------------------------------------------------------------------ */
/* Certificats médicaux des professeurs (photo ou PDF → Google Drive)  */
/* ------------------------------------------------------------------ */

/** Dossier Drive privé du propriétaire du script (créé une seule fois). */
function certifFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('CERTIF_FOLDER_ID');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* dossier supprimé : on le recrée */ }
  }
  var f = DriveApp.createFolder('Hodor · Certificats médicaux des professeurs');
  f.setDescription('Justificatifs déposés depuis l\'application Hodor. Dossier privé : ne pas partager.');
  props.setProperty('CERTIF_FOLDER_ID', f.getId());
  return f;
}

function readCertifs_() {
  var sh = ss_() && ss_().getSheetByName(SHEET_CERTIF);
  if (!sh) return [];
  return dataRows_(sh, HEAD_CERTIF.length).map(function (r, i) {
    return { row: i + 2, id: String(r[0]), depose: String(r[1]), prof: String(r[2]), du: cellDate_(r[3]), au: cellDate_(r[4]),
             motif: String(r[5]), url: String(r[6]), fileId: String(r[7]), statut: String(r[8]) || 'Reçu',
             par: String(r[9]), le: String(r[10]), remarque: String(r[11]) };
  }).filter(function (c) { return c.id; });
}

/* ---------- Emploi du temps envoyé par le professeur (photo ou PDF) ---------- */

function horairesFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('HORAIRES_FOLDER_ID');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* dossier supprimé : on le recrée */ }
  }
  var f = DriveApp.createFolder('Hodor · Emplois du temps des professeurs');
  f.setDescription('Emplois du temps envoyés depuis Hodor (photo ou PDF). Dossier privé : ne pas partager.');
  props.setProperty('HORAIRES_FOLDER_ID', f.getId());
  return f;
}

function readHoraires_() {
  var sh = ss_() && ss_().getSheetByName(SHEET_HORAIRES);
  if (!sh) return [];
  return dataRows_(sh, HEAD_HORAIRES.length).map(function (r, i) {
    return { row: i + 2, prof: String(r[0]), le: String(r[1]), url: String(r[2]), fid: String(r[3]), type: String(r[4]), name: String(r[5]) };
  }).filter(function (h) { return h.prof && h.fid; });
}

/** Le professeur envoie la photo ou le PDF de son emploi du temps ; le nouvel envoi remplace l'ancien. */
function deposerHoraire_(prof, req) {
  var f = req.fichier || {}, type = String(f.type || '');
  if (TYPES_CERTIF.indexOf(type) < 0) throw new Error('Format non accepté : photo (JPG, PNG) ou PDF.');
  var data = String(f.data || '');
  if (!data || data.length > 8 * 1024 * 1024) throw new Error('Fichier vide ou trop lourd (maximum 6 Mo).');
  var ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' }[type];
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var file = horairesFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(data), type, 'Emploi du temps - ' + prof.name + ext));
    var sh = sheetT_(SHEET_HORAIRES, HEAD_HORAIRES), me = normName_(prof.name);
    var old = readHoraires_().filter(function (h) { return normName_(h.prof) === me; });
    var line = [prof.name, nowStr_(), file.getUrl(), file.getId(), type, txt_(f.name, 120)];
    if (old.length) {
      try { DriveApp.getFileById(old[0].fid).setTrashed(true); } catch (e) { /* déjà supprimé */ }
      sh.getRange(old[0].row, 1, 1, HEAD_HORAIRES.length).setNumberFormat('@').setValues([line]);
    } else appendT_(sh, line);
    return { ok: true, le: line[1] };
  } finally {
    lock.releaseLock();
  }
}

/** Le fichier de l'emploi du temps d'un professeur : lui-même, ou la direction (directeur, censeur). */
function horaireFichier_(prof, req) {
  var who = String(req.prof || prof.name);
  if (normName_(who) !== normName_(prof.name)) requireRole_(prof, GESTION_PROFS);
  var h = readHoraires_().filter(function (x) { return normName_(x.prof) === normName_(who); })[0];
  if (!h) return { ok: true, none: true };
  var blob = DriveApp.getFileById(h.fid).getBlob();
  return { ok: true, type: h.type, name: h.name, le: h.le, data: Utilities.base64Encode(blob.getBytes()) };
}

/** Un professeur (ou un membre de la direction) dépose un certificat : photo ou PDF. */
function deposerCertificat_(prof, req) {
  var p = checkPeriod_(req);
  var motif = MOTIFS_CERTIF.indexOf(String(req.motif)) >= 0 ? String(req.motif) : 'Certificat médical';
  var f = req.fichier || {};
  var type = String(f.type || '');
  if (TYPES_CERTIF.indexOf(type) < 0) throw new Error('Format non accepté : photo (JPG, PNG) ou PDF.');
  var data = String(f.data || '');
  if (!data || data.length > 8 * 1024 * 1024) throw new Error('Fichier vide ou trop lourd (maximum 6 Mo).');
  var ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' }[type];
  var name = p.du + ' ' + prof.name + ' - ' + motif + ext;
  var file = certifFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(data), type, name));
  var id = Utilities.getUuid();
  appendT_(sheetT_(SHEET_CERTIF, HEAD_CERTIF), [id, nowStr_(), prof.name, p.du, p.au, motif, file.getUrl(), file.getId(),
    'Reçu', '', '', txt_(req.remarque, 200)]);
  return { ok: true, id: id };
}

function certifView_(c, staff) {
  var o = { id: c.id, depose: c.depose, prof: c.prof, du: c.du, au: c.au, motif: c.motif, statut: c.statut, par: c.par, le: c.le, remarque: c.remarque };
  if (staff) o.url = c.url;
  return o;
}

/** Direction : tous les certificats ; professeur : les siens. */
function certificats_(prof) {
  var staff = GESTION_PROFS.indexOf(prof.role) >= 0;
  var list = readCertifs_().filter(function (c) { return staff || normName_(c.prof) === normName_(prof.name); })
    .reverse().slice(0, 60).map(function (c) { return certifView_(c, staff); });
  return { ok: true, certificats: list, nouveaux: list.filter(function (c) { return c.statut === 'Reçu'; }).length };
}

/** Contenu du fichier (pour l'afficher dans l'application sans compte Google). */
function certificatFichier_(prof, req) {
  var c = readCertifs_().filter(function (x) { return x.id === String(req.id || ''); })[0];
  if (!c) throw new Error('Certificat introuvable.');
  if (GESTION_PROFS.indexOf(prof.role) < 0 && normName_(c.prof) !== normName_(prof.name)) throw new Error('Réservé à la direction.');
  var blob = DriveApp.getFileById(c.fileId).getBlob();
  return { ok: true, type: blob.getContentType(), name: blob.getName(), data: Utilities.base64Encode(blob.getBytes()) };
}

/** Directeur / censeur : valide (l'absence est ajoutée au calendrier) ou refuse un certificat. */
function traiterCertificat_(prof, req) {
  requireRole_(prof, GESTION_PROFS);
  var statut = String(req.statut || '');
  if (['Validé', 'Refusé'].indexOf(statut) < 0) throw new Error('Décision invalide.');
  var c = readCertifs_().filter(function (x) { return x.id === String(req.id || ''); })[0];
  if (!c) throw new Error('Certificat introuvable.');
  var conge = false, info = '';
  if (statut === 'Validé') {
    try {
      saveConge_(prof, { prof: c.prof, du: c.du, au: c.au, motif: c.motif, remplacant: req.remplacant || '' });
      conge = true;
    } catch (e) {
      if (!/déjà déclaré absent/.test(e.message)) throw e;
      info = e.message;
    }
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var rem = req.remarque == null ? c.remarque : txt_(req.remarque, 200);
    ss_().getSheetByName(SHEET_CERTIF).getRange(c.row, 9, 1, 4).setNumberFormat('@')
      .setValues([[statut, prof.name, nowStr_(), rem]]);
    return { ok: true, conge: conge, info: info };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Contacts des parents (directeur, surveillance générale)            */
/* ------------------------------------------------------------------ */

/** Clé d'un élève : son code Massar s'il en a un, sinon classe|N°|nom. */
function contactKey_(classe, n, name, massar) {
  massar = String(massar || '').trim().toUpperCase();
  return massar ? 'M:' + massar : 'C:' + classe + '|' + Number(n) + '|' + normName_(name);
}

function checkTel_(t) {
  t = String(t || '').replace(/[^\d+]/g, '');
  if (!t) return '';
  if (!/^\+?\d{9,15}$/.test(t)) throw new Error('Numéro de téléphone invalide : ' + t);
  return t;
}

function readContacts_() {
  var sh = ss_() && ss_().getSheetByName(SHEET_CONTACTS);
  var out = {};
  if (!sh) return out;
  dataRows_(sh, HEAD_CONTACTS.length).forEach(function (r, i) {
    if (!String(r[0]) && !String(r[3])) return;
    out[contactKey_(String(r[0]), r[1], String(r[2]), String(r[3]))] = { row: i + 2, parent: String(r[4]), lien: String(r[5]),
      tel1: String(r[6]), tel2: String(r[7]), adresse: String(r[8]), remarque: String(r[9]), modifie: String(r[10]) };
  });
  return out;
}

function contactOf_(all, classe, st) {
  var c = all[contactKey_(classe, st.n, st.name, st.massar)] || all[contactKey_(classe, st.n, st.name, '')] || null;
  if (!c) return null;
  var o = {};
  Object.keys(c).forEach(function (k) { if (k !== 'row') o[k] = c[k]; });
  return o;
}

/** Contacts des élèves d'une classe (ou de toutes). */
function contacts_(prof, req) {
  requireRole_(prof, GESTION_ELEVES);
  var all = readContacts_(), st = readStudents_();
  var classes = req.classe ? [checkClasse_(prof, req.classe)] : st.order;
  var eleves = [], avec = 0;
  classes.forEach(function (c) {
    (st.byClass[c] || []).forEach(function (s) {
      var ct = contactOf_(all, c, s);
      if (ct && (ct.tel1 || ct.tel2)) avec++;
      eleves.push({ classe: c, n: s.n, name: s.name, massar: s.massar, contact: ct });
    });
  });
  return { ok: true, eleves: eleves, avec: avec, liens: LIENS_PARENT };
}

function writeContact_(sh, all, classe, s, d, who, now) {
  var key = contactKey_(classe, s.n, s.name, s.massar);
  var cur = all[key] || all[contactKey_(classe, s.n, s.name, '')];
  var vals = [classe, String(s.n), s.name, s.massar, d.parent, d.lien, d.tel1, d.tel2, d.adresse, d.remarque, now, who];
  if (cur) sh.getRange(cur.row, 1, 1, vals.length).setNumberFormat('@').setValues([vals]);
  else {
    appendT_(sh, vals);
    all[key] = { row: sh.getLastRow() };
  }
}

function contactData_(req) {
  var lien = String(req.lien || '').trim();
  if (lien && LIENS_PARENT.indexOf(lien) < 0) lien = 'Autre';
  var d = { parent: txt_(req.parent, 80), lien: lien, tel1: checkTel_(req.tel1), tel2: checkTel_(req.tel2),
            adresse: txt_(req.adresse, 150), remarque: txt_(req.remarque, 150) };
  if (!d.tel1 && d.tel2) { d.tel1 = d.tel2; d.tel2 = ''; }
  return d;
}

function saveContact_(prof, req) {
  requireRole_(prof, GESTION_ELEVES);
  var classe = checkClasse_(prof, req.classe);
  var s = studentOf_(classe, req.n);
  var d = contactData_(req);
  if (!d.tel1 && !d.parent) throw new Error('Indiquez au moins le nom du parent ou un téléphone.');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheetT_(SHEET_CONTACTS, HEAD_CONTACTS);
    writeContact_(sh, readContacts_(), classe, s, d, prof.name, nowStr_());
    return { ok: true, contact: d };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Import en masse (collé depuis Excel). Chaque ligne : { massar } ou { classe, n }, puis parent, lien, tel1, tel2.
 * Les lignes inconnues sont renvoyées dans « ignores ».
 */
function importContacts_(prof, req) {
  requireRole_(prof, GESTION_ELEVES);
  var rows = Array.isArray(req.rows) ? req.rows : [];
  if (!rows.length || rows.length > 3000) throw new Error('Rien à importer.');
  var st = readStudents_(), byMassar = {};
  st.order.forEach(function (c) {
    st.byClass[c].forEach(function (s) { if (s.massar) byMassar[s.massar.toUpperCase()] = { classe: c, s: s }; });
  });
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheetT_(SHEET_CONTACTS, HEAD_CONTACTS), all = readContacts_(), now = nowStr_(), n = 0, ignores = [];
    rows.forEach(function (r, i) {
      var hit = null;
      var m = String(r.massar || '').trim().toUpperCase();
      if (m && byMassar[m]) hit = byMassar[m];
      else if (r.classe && st.byClass[String(r.classe).trim()]) {
        var c = String(r.classe).trim();
        var s = st.byClass[c].filter(function (x) { return x.n === Number(r.n); })[0];
        if (s) hit = { classe: c, s: s };
      }
      if (!hit) { ignores.push(i + 1); return; }
      try {
        var d = contactData_(r);
        if (!d.tel1 && !d.parent) { ignores.push(i + 1); return; }
        writeContact_(sh, all, hit.classe, hit.s, d, prof.name, now);
        n++;
      } catch (e) { ignores.push(i + 1); }
    });
    return { ok: true, n: n, ignores: ignores };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Rapport du censeur au directeur (état du cahier de textes)          */
/* ------------------------------------------------------------------ */

/** État d'un professeur : à jour si toutes ses séances sont remplies et aucune n'est incomplète. */
function etatCahierProf_(p) {
  var nonRemplis = Math.max(0, p.appels - p.remplis);
  return { name: p.name, matiere: p.matiere || '', appels: p.appels, remplis: p.remplis, vises: p.vises,
           incomplets: p.incomplets || 0, nonRemplis: nonRemplis,
           etat: nonRemplis || p.incomplets ? 'En retard' : 'À jour' };
}

/** Censeur : envoie au directeur l'état du cahier de textes de chaque professeur sur une période. */
function rapportCahier_(prof, req) {
  requireRole_(prof, ['censeur']);
  var from = checkDate_(req.from), to = checkDate_(req.to);
  if (from > to) throw new Error('Période invalide.');
  var c = cahier_(prof, { from: from, to: to });
  var notes = req.notes && typeof req.notes === 'object' ? req.notes : {};
  var rows = c.profs.map(function (p) {
    var e = etatCahierProf_(p);
    e.note = txt_(notes[p.name], 150);
    return e;
  }).sort(function (a, b) { return (a.etat === 'À jour') - (b.etat === 'À jour') || a.name.localeCompare(b.name); });
  if (!rows.length) throw new Error('Aucune séance sur cette période.');
  var id = Utilities.getUuid();
  appendT_(sheetT_(SHEET_RAPCENS, HEAD_RAPCENS), [id, nowStr_(), from, to, prof.name, JSON.stringify(rows), txt_(req.commentaire, 500), '']);
  return { ok: true, id: id, n: rows.length, enRetard: rows.filter(function (r) { return r.etat !== 'À jour'; }).length };
}

function readRapportsCenseur_() {
  var sh = ss_() && ss_().getSheetByName(SHEET_RAPCENS);
  if (!sh) return [];
  return dataRows_(sh, HEAD_RAPCENS.length).map(function (r, i) {
    var rows = [];
    try { rows = JSON.parse(String(r[5]) || '[]'); } catch (e) { rows = []; }
    return { row: i + 2, id: String(r[0]), envoye: String(r[1]), from: cellDate_(r[2]), to: cellDate_(r[3]), par: String(r[4]),
             profs: rows, commentaire: String(r[6]), lu: String(r[7]) };
  }).filter(function (x) { return x.id; });
}

function rapportsCenseur_(prof) {
  requireRole_(prof, GESTION_PROFS);
  var list = readRapportsCenseur_().reverse().slice(0, 30);
  list.forEach(function (x) { delete x.row; });
  return { ok: true, rapports: list, nonLus: list.filter(function (x) { return !x.lu; }).length };
}

function lireRapportCenseur_(prof, req) {
  requireRole_(prof, ['directeur']);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var x = readRapportsCenseur_().filter(function (r) { return r.id === String(req.id || ''); })[0];
    if (!x) throw new Error('Rapport introuvable.');
    var now = nowStr_();
    if (!x.lu) ss_().getSheetByName(SHEET_RAPCENS).getRange(x.row, 8).setNumberFormat('@').setValues([[now]]);
    return { ok: true, lu: x.lu || now };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Convocations des parents                                            */
/* ------------------------------------------------------------------ */

function readConvocations_() {
  var sh = ss_().getSheetByName(SHEET_CONVOC);
  if (!sh) return [];
  return dataRows_(sh, HEAD_CONVOC.length).map(function (r) {
    return { id: String(r[0]), creee: String(r[1]), classe: String(r[2]), n: Number(r[3]), name: String(r[4]),
             massar: String(r[5]), motif: String(r[6]), detail: String(r[7]), dateRdv: cellDate_(r[8]),
             heureRdv: String(r[9]), statut: String(r[10]) || 'À envoyer', note: String(r[11]), par: String(r[12]) };
  }).filter(function (c) { return c.id; });
}

function convocations_(prof, req) {
  requireRole_(prof, GESTION_ELEVES);
  var list = readConvocations_().filter(function (c) {
    return (!req.classe || c.classe === req.classe) && (!req.n || c.n === Number(req.n));
  }).sort(function (a, b) { return b.creee.localeCompare(a.creee); });
  var all = readContacts_(), st = readStudents_(true);
  list.forEach(function (c) {
    var s = (st.byClass[c.classe] || []).filter(function (x) { return x.n === c.n; })[0];
    c.contact = s ? contactOf_(all, c.classe, s) : null;
  });
  return { ok: true, convocations: list };
}

/** Crée (sans id) ou met à jour une convocation. */
function saveConvocation_(prof, req) {
  requireRole_(prof, GESTION_ELEVES);
  var statut = String(req.statut || 'À envoyer');
  if (STATUTS_CONVOC.indexOf(statut) < 0) throw new Error('Statut invalide.');
  var motif = txt_(req.motif, 120);
  if (!motif) throw new Error('Indiquez le motif de la convocation.');
  var dateRdv = req.dateRdv ? checkDate_(req.dateRdv) : '';
  var heureRdv = req.heureRdv ? checkHeure_(req.heureRdv) : '';
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheetT_(SHEET_CONVOC, HEAD_CONVOC);
    if (req.id) {
      var row = rowById_(sh, 1, req.id);
      if (!row) throw new Error('Convocation introuvable.');
      sh.getRange(row, 7, 1, 6).setNumberFormat('@')
        .setValues([[motif, txt_(req.detail, 300), dateRdv, heureRdv, statut, txt_(req.note, 300)]]);
      return { ok: true, id: String(req.id) };
    }
    var classe = checkClasse_(prof, req.classe);
    var st = studentOf_(classe, req.n);
    var id = Utilities.getUuid();
    appendT_(sh, [id, nowStr_(), classe, st.n, st.name, st.massar, motif, txt_(req.detail, 300), dateRdv, heureRdv,
                  statut, txt_(req.note, 300), prof.name]);
    return { ok: true, id: id };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Retards à l'entrée (surveillance)                                   */
/* ------------------------------------------------------------------ */

function readEntrees_() {
  var sh = ss_().getSheetByName(SHEET_ENTREE);
  if (!sh) return [];
  return dataRows_(sh, HEAD_ENTREE.length).map(function (r) {
    return { id: String(r[0]), date: cellDate_(r[1]), heure: String(r[2]), classe: String(r[3]), n: Number(r[4]),
             name: String(r[5]), massar: String(r[6]), motif: String(r[7]), par: String(r[8]),
             matiere: String(r[10] == null ? '' : r[10]) };
  }).filter(function (e) { return e.id; });
}

function retardEntree_(prof, req) {
  requireRole_(prof, GESTION_ELEVES);
  var classe = checkClasse_(prof, req.classe);
  var st = studentOf_(classe, req.n);
  var date = checkDate_(req.date || today_());
  if (date > today_()) throw new Error('Date dans le futur.');
  var heure = req.heure ? checkHeure_(req.heure) : Utilities.formatDate(new Date(), TZ, 'HH:mm');
  var motif = txt_(req.motif, 120), matiere = txt_(req.matiere, 60);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheetT_(SHEET_ENTREE, HEAD_ENTREE);
    var id = Utilities.getUuid();
    appendT_(sh, [id, date, heure, classe, st.n, st.name, st.massar, motif, prof.name, nowStr_(), matiere]);
    // billet d'entrée digital, visible par le professeur dans l'appel (sauf si billet papier seulement)
    if (req.digital !== false) {
      appendT_(sheetT_(SHEET_BILLETS, HEAD_BILLETS), [id, date, heure, classe, st.n, st.name, 'Retard',
        'Arrivée à ' + heure, motif, prof.name, '', '', matiere]);
    }
    return { ok: true, entree: { id: id, date: date, heure: heure, classe: classe, n: st.n, name: st.name, massar: st.massar,
                                 motif: motif, matiere: matiere, par: prof.name, digital: req.digital !== false } };
  } finally {
    lock.releaseLock();
  }
}

function entrees_(prof, req) {
  requireAdmin_(prof);
  var date = checkDate_(req.date || today_());
  return { ok: true, date: date, entrees: readEntrees_().filter(function (e) { return e.date === date; })
    .sort(function (a, b) { return b.heure.localeCompare(a.heure); }) };
}

function deleteEntree_(prof, req) {
  requireRole_(prof, GESTION_ELEVES);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ss_().getSheetByName(SHEET_ENTREE);
    var row = sh ? rowById_(sh, 1, req.id) : 0;
    if (!row) throw new Error('Retard introuvable.');
    sh.deleteRows(row, 1);
    var bs = ss_().getSheetByName(SHEET_BILLETS);
    var brow = bs ? rowById_(bs, 1, req.id) : 0;
    if (brow) bs.deleteRows(brow, 1);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/** Élèves arrivés en retard à l'entrée pendant cette séance (pour pré-cocher « Retard » dans l'appel). */
function entreesSeance_(date, seance, classe) {
  var debut = seance.slice(0, 5), fin = seance.slice(6, 11);
  return readEntrees_().filter(function (e) {
    return e.date === date && e.classe === classe && e.heure >= debut && e.heure < fin;
  }).map(function (e) { return e.n; });
}

/* ------------------------------------------------------------------ */
/* Billets digitaux : la surveillance autorise, le professeur confirme */
/* ------------------------------------------------------------------ */

function readBillets_() {
  var sh = ss_().getSheetByName(SHEET_BILLETS);
  if (!sh) return [];
  return dataRows_(sh, HEAD_BILLETS.length).map(function (r) {
    return { id: String(r[0]), date: cellDate_(r[1]), heure: String(r[2]), classe: String(r[3]), n: Number(r[4]),
             name: String(r[5]), type: String(r[6]), periode: String(r[7]), motif: String(r[8]), par: String(r[9]),
             recuPar: String(r[10]), recuLe: String(r[11]), matiere: String(r[12] == null ? '' : r[12]) };
  }).filter(function (b) { return b.id; });
}

function billetsOf_(date, classe) {
  return readBillets_().filter(function (b) { return b.date === date && b.classe === classe; })
    .sort(function (a, b) { return a.heure.localeCompare(b.heure); });
}

/** Surveillant / directeur : envoie un billet (excuse ou entrée) aux professeurs de la classe, pour aujourd'hui. */
function billetDigital_(prof, req) {
  requireRole_(prof, GESTION_ELEVES);
  var classe = checkClasse_(prof, req.classe);
  var st = studentOf_(classe, req.n);
  var type = req.type === 'Retard' ? 'Retard' : 'Absence';
  var heure = req.heure ? checkHeure_(req.heure) : Utilities.formatDate(new Date(), TZ, 'HH:mm');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var id = Utilities.getUuid(), date = checkDate_(req.date || today_());
    if (date > today_()) throw new Error('Date dans le futur.');
    var b = { id: id, date: date, heure: heure, classe: classe, n: st.n, name: st.name, type: type,
              periode: txt_(req.periode, 80), motif: txt_(req.motif, 120), par: prof.name, recuPar: '', recuLe: '',
              matiere: txt_(req.matiere, 60) };
    appendT_(sheetT_(SHEET_BILLETS, HEAD_BILLETS), [id, date, heure, classe, st.n, st.name, type, b.periode, b.motif, prof.name, '', '', b.matiere]);
    return { ok: true, billet: b };
  } finally {
    lock.releaseLock();
  }
}

/** Le professeur confirme avoir laissé entrer l'élève. */
function recuBillet_(prof, req) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ss_().getSheetByName(SHEET_BILLETS);
    var row = sh ? rowById_(sh, 1, req.id) : 0;
    if (!row) throw new Error('Billet introuvable.');
    var r = sh.getRange(row, 1, 1, HEAD_BILLETS.length).getValues()[0];
    checkClasse_(prof, String(r[3]));
    if (String(r[10])) return { ok: true, recuPar: String(r[10]), recuLe: String(r[11]) };
    var now = nowStr_();
    sh.getRange(row, 11, 1, 2).setNumberFormat('@').setValues([[prof.name, now]]);
    return { ok: true, recuPar: prof.name, recuLe: now };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Avis internes                                                       */
/* ------------------------------------------------------------------ */

function readAvis_() {
  var sh = ss_().getSheetByName(SHEET_AVIS);
  if (!sh) return [];
  return dataRows_(sh, HEAD_AVIS.length).map(function (r) {
    return { id: String(r[0]), date: cellDate_(r[1]), pour: String(r[2]) || 'Tous', message: String(r[3]),
             par: String(r[4]), jusqua: cellDate_(r[5]), type: TYPES_AVIS.indexOf(String(r[6])) >= 0 ? String(r[6]) : 'Avis',
             fichier: String(r[7] == null ? '' : r[7]), fid: String(r[8] == null ? '' : r[8]) };
  }).filter(function (a) { return a.id && a.message; });
}

/** Avis en cours visibles pour ce compte (les plus récents d'abord). */
function avisPour_(prof) {
  var today = today_();
  return readAvis_().filter(function (a) {
    if (a.date > today || (a.jusqua && a.jusqua < today)) return false;
    if (a.pour.indexOf('Prof:') === 0) return normName_(a.pour.slice(5)) === normName_(prof.name);
    return a.pour === 'Tous' || (a.pour === 'Professeurs' ? prof.role === 'prof' : isStaff_(prof));
  }).sort(function (a, b) { return b.date.localeCompare(a.date); }).slice(0, 15).map(avisPublic_);
}

/** Avis renvoyé à l'application : sans l'identifiant Drive de la pièce jointe. */
function avisPublic_(a) {
  var o = {};
  Object.keys(a).forEach(function (k) { if (k !== 'fid') o[k] = a[k]; });
  return o;
}

/** Dossier Drive privé des pièces jointes des avis (notes ministérielles, notes internes…). */
function avisFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('AVIS_FOLDER_ID');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* dossier supprimé : on le recrée */ }
  }
  var f = DriveApp.createFolder('Hodor · Notes ministérielles et avis');
  f.setDescription('Pièces jointes des avis publiés depuis l\'application Hodor. Dossier privé : ne pas partager.');
  props.setProperty('AVIS_FOLDER_ID', f.getId());
  return f;
}

/** Contenu de la pièce jointe d'un avis : pour la direction et pour les destinataires de l'avis. */
function avisFichier_(prof, req) {
  var id = String(req.id || '');
  var a = readAvis_().filter(function (x) { return x.id === id; })[0];
  if (!a || !a.fid) throw new Error('Pièce jointe introuvable.');
  var dest = a.pour === 'Tous' || (a.pour === 'Professeurs' ? prof.role === 'prof' : a.pour.indexOf('Prof:') === 0 ?
    normName_(a.pour.slice(5)) === normName_(prof.name) : isStaff_(prof));
  if (!dest && GESTION_PROFS.indexOf(prof.role) < 0) throw new Error('Cette pièce jointe ne vous est pas destinée.');
  var blob = DriveApp.getFileById(a.fid).getBlob();
  return { ok: true, type: blob.getContentType(), name: blob.getName(), data: Utilities.base64Encode(blob.getBytes()) };
}

function readAvisLus_() {
  var sh = ss_().getSheetByName(SHEET_AVIS_LUS);
  if (!sh) return [];
  return dataRows_(sh, HEAD_AVIS_LUS.length).map(function (r) {
    return { id: String(r[0]), prof: String(r[1]), le: String(r[2]) };
  }).filter(function (x) { return x.id; });
}

function listAvis_(prof) {
  requireRole_(prof, GESTION_PROFS);
  var lus = {};
  readAvisLus_().forEach(function (x) { (lus[x.id] = lus[x.id] || []).push({ prof: x.prof, le: x.le }); });
  return { ok: true, avis: readAvis_().map(function (a) { a = avisPublic_(a); a.lus = lus[a.id] || []; return a; })
    .sort(function (a, b) { return b.date.localeCompare(a.date); }) };
}

/** Le destinataire confirme avoir lu un avis (accusé de lecture pour la direction). */
function avisLu_(prof, req) {
  var id = String(req.id || '');
  if (!readAvis_().some(function (a) { return a.id === id; })) return { ok: true };
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheetT_(SHEET_AVIS_LUS, HEAD_AVIS_LUS);
    var deja = dataRows_(sh, HEAD_AVIS_LUS.length).some(function (r) {
      return String(r[0]) === id && normName_(r[1]) === normName_(prof.name);
    });
    if (!deja) appendT_(sh, [id, prof.name, nowStr_()]);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function saveAvis_(prof, req) {
  requireRole_(prof, GESTION_PROFS);
  var message = String(req.message == null ? '' : req.message).trim().slice(0, 500);
  if (!message) throw new Error('Le message est vide.');
  var pour = POUR_AVIS.indexOf(req.pour) >= 0 ? req.pour : 'Tous';
  if (String(req.pour || '').indexOf('Prof:') === 0) {
    var cible = normName_(String(req.pour).slice(5));
    var p = profTable_(ss_().getSheetByName(SHEET_PROFS), false).profs.filter(function (x) { return x.rawName && normName_(x.rawName) === cible; })[0];
    if (!p) throw new Error('Professeur inconnu.');
    pour = 'Prof:' + p.rawName;
  }
  var type = TYPES_AVIS.indexOf(req.type) >= 0 ? req.type : 'Avis';
  var date = checkDate_(req.date || today_());
  var jusqua = req.jusqua ? checkDate_(req.jusqua) : '';
  if (jusqua && jusqua < date) throw new Error('La date de fin est avant la date de début.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheetT_(SHEET_AVIS, HEAD_AVIS);
    ensureHeaders_(sh, HEAD_AVIS);
    var id = Utilities.getUuid();
    var fname = '', fid = '';
    if (req.fichier) {
      var f = req.fichier, ftype = String(f.type || ''), data = String(f.data || '');
      if (TYPES_CERTIF.indexOf(ftype) < 0) throw new Error('Pièce jointe : PDF ou photo (JPG, PNG) seulement.');
      if (!data || data.length > 8 * 1024 * 1024) throw new Error('Pièce jointe vide ou trop lourde (maximum 6 Mo).');
      var ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' }[ftype];
      fname = (txt_(f.name, 80).replace(/\.[a-z0-9]{2,4}$/i, '') || (type + ' ' + date)) + ext;
      var file = avisFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(data), ftype, fname));
      fid = file.getId();
    }
    appendT_(sh, [id, date, pour, message, prof.name, jusqua, type, fname, fid]);
    return { ok: true, id: id };
  } finally {
    lock.releaseLock();
  }
}

function deleteAvis_(prof, req) {
  requireRole_(prof, GESTION_PROFS);
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = ss_().getSheetByName(SHEET_AVIS);
    var row = sh ? rowById_(sh, 1, req.id) : 0;
    if (!row) throw new Error('Avis introuvable.');
    var fid = String(sh.getRange(row, 9).getValues()[0][0] || '');
    if (fid) { try { DriveApp.getFileById(fid).setTrashed(true); } catch (e) { /* déjà supprimé */ } }
    sh.deleteRows(row, 1);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Fiche élève (conseil de classe) : comportement, convocations, entrées */
/* ------------------------------------------------------------------ */

function fiche_(prof, req) {
  requireAdmin_(prof);
  var classe = checkClasse_(prof, req.classe);
  var n = Number(req.n);
  var from = req.from ? checkDate_(req.from) : '0000-00-00', to = req.to ? checkDate_(req.to) : '9999-12-31';
  var mine = function (x) { return x.classe === classe && Number(x.n) === n; };
  var inP = function (d) { return d >= from && d <= to; };
  return {
    ok: true,
    rapports: readRapports_().filter(function (r) { return mine(r) && inP(r.date); })
      .sort(function (a, b) { return (b.date + b.heure).localeCompare(a.date + a.heure); })
      .map(function (r) { delete r.row; return r; }),
    convocations: readConvocations_().filter(mine).sort(function (a, b) { return b.creee.localeCompare(a.creee); }),
    entrees: readEntrees_().filter(function (e) { return mine(e) && inP(e.date); })
      .sort(function (a, b) { return (b.date + b.heure).localeCompare(a.date + a.heure); }),
    autorisations: readAutor_().filter(mine).sort(function (a, b) { return b.du.localeCompare(a.du); })
      .map(function (a) { return { type: a.type, du: a.du, au: a.au, detail: a.detail, par: a.par }; }),
    contact: GESTION_ELEVES.indexOf(prof.role) >= 0 ? (function () {
      var s = (readStudents_(true).byClass[classe] || []).filter(function (x) { return x.n === n; })[0];
      return s ? contactOf_(readContacts_(), classe, s) : null;
    })() : null
  };
}

/* ------------------------------------------------------------------ */
/* Contrôle du jour : le directeur suit les tâches de chaque service   */
/* ------------------------------------------------------------------ */

function controle_(prof, req) {
  requireRole_(prof, ['directeur']);
  var date = checkDate_(req.date);
  var jour = jourOf_(date);
  var hm = Utilities.formatDate(new Date(), TZ, 'HH:mm');
  var nowMin = date === today_() ? Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5)) : date > today_() ? -1 : 24 * 60;
  var team = profTable_(ss_().getSheetByName(SHEET_PROFS), false).profs.filter(function (p) { return p.rawName; });
  var roleOf = {}, mat = {};
  team.forEach(function (p) { roleOf[normName_(p.rawName)] = p.role; mat[normName_(p.rawName)] = p.matiere; });
  var people = function (role) { return team.filter(function (p) { return p.role === role; }).map(function (p) { return p.rawName; }); };

  // 1. Professeurs : appels et cahier de textes des cours prévus
  var appels = {}, absents = 0, retards = 0;
  readAbsences_().forEach(function (r) {
    if (r.date !== date) return;
    appels[r.seance + '|' + r.classe] = r.prof || true;
    if (r.statut === 'Absent') absents++;
    if (r.statut === 'Retard') retards++;
  });
  var cahier = {}, visasJour = 0, visasPar = {};
  readCahier_().forEach(function (c) {
    if (c.date === date && String(c.contenu).trim()) cahier[c.seance + '|' + c.classe] = true;
    if (c.vise && String(c.viseLe).slice(0, 10) === date) { visasJour++; visasPar[c.visePar] = (visasPar[c.visePar] || 0) + 1; }
  });
  var conges = readConges_(), vac = vacanceOf_(date, readVacances_());
  var parProf = {}, manquants = [], prevus = 0, faits = 0, cahiers = 0, passes = 0;
  if (!vac) readEdt_().filter(function (e) { return e.jour === jour; }).forEach(function (e) {
    var k = e.seance + '|' + e.classe, fin = Number(e.seance.slice(6, 8)) * 60 + Number(e.seance.slice(9, 11));
    var cg = congeOf_(e.prof, date, conges), done = !!appels[k], passe = fin <= nowMin;
    var pp = parProf[e.prof] = parProf[e.prof] || { prof: e.prof, matiere: mat[normName_(e.prof)] || '', prevus: 0, faits: 0, cahier: 0, manquants: 0, conge: cg ? (cg.remplacant ? 'Remplacé par ' + cg.remplacant : cg.motif || 'Absent') : '' };
    prevus++; pp.prevus++;
    if (passe) passes++;
    if (done) { faits++; pp.faits++; }
    if (cahier[k]) { cahiers++; pp.cahier++; }
    if (!done && passe) {
      pp.manquants++;
      manquants.push({ seance: e.seance, classe: e.classe, prof: e.prof, salle: e.salle, matiere: pp.matiere,
                       conge: cg ? { motif: cg.motif, remplacant: cg.remplacant } : null });
    }
  });
  manquants.sort(function (a, b) { return a.seance.localeCompare(b.seance) || a.classe.localeCompare(b.classe); });
  var listProfs = Object.keys(parProf).map(function (k) { return parProf[k]; })
    .sort(function (a, b) { return (b.manquants - a.manquants) || a.prof.localeCompare(b.prof); });

  // 2. Surveillance : entrées, billets, convocations, rapports
  var entrees = readEntrees_().filter(function (e) { return e.date === date; });
  var billets = readBillets_().filter(function (b) { return b.date === date; });
  var convs = readConvocations_();
  var rapports = readRapports_();
  var countBy = function (list, f) { var o = {}; list.forEach(function (x) { var k = f(x) || '—'; o[k] = (o[k] || 0) + 1; }); return o; };
  var surv = {
    entrees: entrees.length, billets: billets.length,
    billetsNonRecus: billets.filter(function (b) { return !b.recuPar; }).length,
    convocations: convs.filter(function (c) { return String(c.creee).slice(0, 10) === date; }).length,
    convocAEnvoyer: convs.filter(function (c) { return c.statut === 'À envoyer'; }).length,
    rapportsJour: rapports.filter(function (r) { return r.date === date; }).length,
    rapportsATraiter: rapports.filter(function (r) { return r.statut === 'Nouveau' && r.type !== 'Positif'; }).length,
    absents: absents, retards: retards,
    parPersonne: countBy(entrees.concat(billets), function (x) { return x.par; }),
    equipe: people('surveillant')
  };

  // 3. Censeur : visas du cahier, messages, professeurs absents
  var avis = readAvis_(), lus = {};
  readAvisLus_().forEach(function (x) { (lus[x.id] = lus[x.id] || {})[normName_(x.prof)] = true; });
  var censeurs = people('censeur');
  var isCens = function (name) { return roleOf[normName_(name)] === 'censeur'; };
  var cens = {
    visas: visasJour, visasPar: visasPar,
    messages: avis.filter(function (a) { return a.date === date && isCens(a.par); }).length,
    rappels: avis.filter(function (a) { return a.date === date && a.type === 'Rappel cahier'; }).length,
    absents: conges.filter(function (c) { return c.du <= date && date <= c.au; })
      .map(function (c) { return { prof: c.prof, motif: c.motif, remplacant: c.remplacant, au: c.au }; }),
    equipe: censeurs
  };

  // 4. Direction : avis en cours et lecture par les professeurs
  var profsNames = people('prof');
  var actifs = avis.filter(function (a) { return a.date <= date && (!a.jusqua || a.jusqua >= date); }).map(function (a) {
    var cible = a.pour === 'Professeurs' || a.pour === 'Tous' ? profsNames :
      a.pour.indexOf('Prof:') === 0 ? [a.pour.slice(5)] : [];
    var nonLus = cible.filter(function (n) { return !(lus[a.id] || {})[normName_(n)]; });
    return { type: a.type, message: a.message.slice(0, 120), par: a.par, date: a.date, cible: cible.length, lus: cible.length - nonLus.length, nonLus: nonLus.slice(0, 30) };
  });

  return {
    ok: true, date: date, jour: jour, vacance: vac,
    profs: { prevus: prevus, passes: passes, faits: faits, cahiers: cahiers, manquants: manquants, liste: listProfs },
    surveillance: surv, censeur: cens,
    direction: { avisJour: avis.filter(function (a) { return a.date === date; }).length, actifs: actifs }
  };
}

/* ------------------------------------------------------------------ */
/* Inscriptions et départs (abandon, transfert)                       */
/* ------------------------------------------------------------------ */

function readMouvements_() {
  var sh = ss_() && ss_().getSheetByName(SHEET_MOUV);
  if (!sh) return [];
  return dataRows_(sh, HEAD_MOUV.length).map(function (r, i) {
    return { row: i + 2, id: String(r[0]), date: cellDate_(r[1]), type: String(r[2]), classe: String(r[3]), n: Number(r[4]),
             name: String(r[5]), massar: String(r[6]), motif: String(r[7]), etab: String(r[8]), demandePar: String(r[9]),
             statut: String(r[10]), decideLe: String(r[11]), par: String(r[12]), decidePar: String(r[13]) };
  }).filter(function (m) { return m.id; });
}

/** Clés « classe|N°|nom » des élèves dont le départ est validé. */
function departsValides_() {
  var o = {};
  readMouvements_().forEach(function (m) {
    if (m.type !== 'Inscription' && m.statut === 'Validé') o[m.classe + '|' + m.n + '|' + normName_(m.name)] = true;
  });
  return o;
}

function mouvements_(prof, req) {
  requireRole_(prof, ['directeur']);
  var list = readMouvements_().map(function (m) { delete m.row; return m; })
    .sort(function (a, b) { return (b.date + b.id).localeCompare(a.date + a.id); });
  return { ok: true, mouvements: list, types: TYPES_DEPART };
}

/** Directeur : inscrit un nouvel élève à la fin de la liste de sa classe. */
function inscrire_(prof, req) {
  requireRole_(prof, ['directeur']);
  var classe = String(req.classe || '').trim();
  var name = txt_(req.name, 80);
  var massar = String(req.massar || '').trim().toUpperCase().slice(0, 20);
  var date = req.date ? checkDate_(req.date) : today_();
  if (!name || name.length < 3) throw new Error('Indiquez le nom et le prénom de l\'élève.');
  if (massar && !/^[A-Z0-9]{6,20}$/.test(massar)) throw new Error('Code Massar invalide.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var all = readStudents_(true);
    if (all.order.indexOf(classe) < 0) throw new Error('Classe inconnue : ' + classe);
    var dup = null;
    all.order.forEach(function (c) {
      all.byClass[c].forEach(function (st) { if (massar && st.massar.toUpperCase() === massar && !dup) dup = c + ' N° ' + st.n; });
    });
    if (dup) throw new Error('Ce code Massar est déjà inscrit (' + dup + ').');
    var n = all.byClass[classe].reduce(function (m, st) { return Math.max(m, st.n); }, 0) + 1;
    var shEl = sheet_(ss_(), SHEET_ELEVES, HEAD_ELEVES);
    ensureHeaders_(shEl, HEAD_ELEVES);
    appendT_(shEl, [classe, String(n), name, massar, txt_(req.ar, 80)]);
    appendT_(sheetT_(SHEET_MOUV, HEAD_MOUV), [Utilities.getUuid(), date, 'Inscription', classe, String(n), name, massar,
      txt_(req.motif, 200), txt_(req.etab, 120), '', 'Validé', nowStr_(), prof.name, prof.name]);
    return { ok: true, classe: classe, n: n, name: name };
  } finally {
    lock.releaseLock();
  }
}

/** Directeur : enregistre la demande de départ d'un élève (abandon, transfert…), puis la valide ou la refuse. */
function demandeDepart_(prof, req) {
  requireRole_(prof, ['directeur']);
  var type = String(req.type || '');
  if (TYPES_DEPART.indexOf(type) < 0) throw new Error('Type de départ invalide.');
  var classe = checkClasse_(prof, req.classe);
  var st = studentOf_(classe, req.n);
  var date = req.date ? checkDate_(req.date) : today_();
  var motif = txt_(req.motif, 300);
  if (!motif) throw new Error('Indiquez le motif de la demande.');
  if (type === 'Transfert' && !txt_(req.etab, 120)) throw new Error('Indiquez l\'établissement d\'accueil.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var deja = readMouvements_().filter(function (m) {
      return m.type !== 'Inscription' && m.classe === classe && m.n === st.n && m.statut === 'Demandé';
    })[0];
    if (deja) throw new Error('Une demande est déjà en attente pour cet élève.');
    var id = Utilities.getUuid();
    appendT_(sheetT_(SHEET_MOUV, HEAD_MOUV), [id, date, type, classe, String(st.n), st.name, st.massar, motif,
      txt_(req.etab, 120), txt_(req.demandePar, 120), 'Demandé', '', prof.name, '']);
    return { ok: true, id: id };
  } finally {
    lock.releaseLock();
  }
}

/** Directeur : valide (l'élève quitte les listes) ou refuse une demande de départ ; « Annulé » le remet dans les listes. */
function deciderDepart_(prof, req) {
  requireRole_(prof, ['directeur']);
  var statut = String(req.statut || '');
  if (['Validé', 'Refusé', 'Annulé'].indexOf(statut) < 0) throw new Error('Décision invalide.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = sheetT_(SHEET_MOUV, HEAD_MOUV);
    var m = readMouvements_().filter(function (x) { return x.id === String(req.id); })[0];
    if (!m || m.type === 'Inscription') throw new Error('Demande introuvable.');
    sh.getRange(m.row, 11, 1, 2).setNumberFormat('@').setValues([[statut, nowStr_()]]);
    sh.getRange(m.row, 14).setNumberFormat('@').setValues([[prof.name]]);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Arrivées et départs des professeurs                                */
/* ------------------------------------------------------------------ */

function readMvProfs_() {
  var sh = ss_() && ss_().getSheetByName(SHEET_MVPROF);
  if (!sh) return [];
  return dataRows_(sh, HEAD_MVPROF.length).map(function (r) {
    return { id: String(r[0]), date: cellDate_(r[1]), type: String(r[2]), prof: String(r[3]), matiere: String(r[4]),
             classes: String(r[5]), etab: String(r[6]), remplacant: String(r[7]), par: String(r[8]) };
  }).filter(function (m) { return m.id; });
}

/** Remplace le professeur « from » par « to » dans l'emploi du temps ; renvoie le nombre de cours. */
function setEdtProf_(from, to) {
  var sh = ss_().getSheetByName(SHEET_EDT);
  if (!sh) return 0;
  var n = 0;
  readEdt_().forEach(function (e) {
    if (normName_(e.prof) !== normName_(from)) return;
    sh.getRange(e.row, 4).setNumberFormat('@').setValues([[to]]);
    n++;
  });
  return n;
}

/**
 * Directeur / censeur : un professeur quitte l'établissement (mutation, retraite…).
 * Son code ne fonctionne plus ; ses cours passent au remplaçant, ou deviennent « Poste vacant · Nom »
 * (à reprendre par le nouveau professeur). Les absences et le cahier de textes déjà saisis sont conservés.
 */
function departProf_(prof, req) {
  requireRole_(prof, GESTION_PROFS);
  var type = String(req.type || '');
  if (TYPES_DEPART_PROF.indexOf(type) < 0) throw new Error('Type de départ invalide.');
  var date = req.date ? checkDate_(req.date) : today_();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var t = profsTableForWrite_();
    var row = Number(req.row) || 0;
    checkTarget_(t, row, req.origName);
    if (row === prof.row) throw new Error('Vous ne pouvez pas enregistrer votre propre départ.');
    var cible = t.profs.filter(function (p) { return p.row === row; })[0];
    if (cible.role !== 'prof') throw new Error('Réservé aux professeurs.');
    var to = String(req.remplacant || '').trim(), dest = null;
    if (to) {
      dest = t.profs.filter(function (p) { return normName_(p.rawName) === normName_(to); })[0];
      if (!dest || dest.role !== 'prof' || dest.row === row) throw new Error('Remplaçant invalide.');
      // ses classes « cochées » passent aussi au remplaçant
      var merged = dest.classes.slice();
      cible.classes.forEach(function (c) { if (c !== '*' && merged.indexOf(c) < 0) merged.push(c); });
      setProfCell_(t, dest.row, 'classes', merged.join(', '));
    }
    var n = setEdtProf_(cible.rawName, dest ? dest.rawName : VACANT + cible.rawName);
    appendT_(sheetT_(SHEET_MVPROF, HEAD_MVPROF), [Utilities.getUuid(), date, type, cible.rawName, cible.matiere,
      cible.classes.join(', '), txt_(req.etab, 120), dest ? dest.rawName : '', prof.name, nowStr_()]);
    t.sh.deleteRows(row, 1);
    return { ok: true, cours: n, vacant: dest ? '' : VACANT + cible.rawName };
  } finally {
    lock.releaseLock();
  }
}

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
        ex.push([c, n, 'Élève exemple ' + (ci + 1) + '-' + n, 'X00000000' + (ci * 3 + n), '']);
      }
    });
    eleves.getRange(2, 1, ex.length, 5).setNumberFormat('@').setValues(ex);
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
    .addItem('🔓 Débloquer les téléphones (codes faux)', 'debloquerTelephones')
    .addToUi();
}

/** Menu de la feuille : efface tous les blocages de 15 minutes (après un changement de code, par exemple). */
function debloquerTelephones() {
  var props = PropertiesService.getScriptProperties();
  props.setProperty('ESSAIS_GEN', String(Number(props.getProperty('ESSAIS_GEN') || 0) + 1));
  try { SpreadsheetApp.getUi().alert('Tous les téléphones sont débloqués : vous pouvez vous reconnecter tout de suite.'); } catch (e) { /* lancé depuis l'éditeur */ }
}
