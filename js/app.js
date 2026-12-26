/* Hodor · حضور — application */
(function () {
  'use strict';

  var VERSION = '1.54.0';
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
    sent: 'hodor.sent', iosHint: 'hodor.iosHintClosed', avisVus: 'hodor.avisVus'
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

  /** Identifiant aléatoire de ce téléphone : le blocage après 5 codes faux ne touche que lui. */
  function deviceId() {
    var d = localStorage.getItem('hodor.dev');
    if (!d) {
      var a = new Uint8Array(12);
      (self.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach(function (x, i) { a[i] = Math.random() * 256; });
      d = Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
      localStorage.setItem('hodor.dev', d);
    }
    return d;
  }

  function api(action, payload) {
    if (!apiConfigured()) {
      var e = new Error('Serveur non configuré (config.js).');
      e.network = true;
      return Promise.reject(e);
    }
    var body = Object.assign({ action: action, code: state.code, dev: deviceId() }, payload || {});
    return Q.post(API_URL, body).then(function (res) {
      if (!res || !res.ok) {
        var msg = (res && res.error) || 'Erreur du serveur';
        // Code.gs plus ancien que l'application : fonction absente côté serveur
        if (msg === 'Action inconnue.') msg = 'Apps Script n\'est pas à jour : copiez le nouveau Code.gs puis Implémenter → Gérer les implémentations → Modifier → Nouvelle version.';
        var err = new Error(msg);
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
      mustChange: !!res.prof.mustChange, classes: res.classes, edt: res.edt || [],
      vacances: res.vacances || [], motifs: res.motifs || null, avis: res.avis || [], autorisations: res.autorisations || [], updated: Date.now(),
      api: res.api || '', secteur: res.prof.secteur || []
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
      $('loginError').textContent = err.auth ? (/essai|minutes/.test(err.message) ? err.message : 'Code incorrect.') :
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
    state.mjDone = null;
    state.marks = {};
    state.dirty = false;
    $('tabbar').classList.add('hidden');
    showScreen('Login');
  }

  /* ================================================================ */
  /* Importer : listes d'élèves (Massar), emploi du temps ; archive    */
  /* ================================================================ */

  /** Texte CSV / copié d'Excel → lignes (séparateur tabulation, point-virgule ou virgule). */
  function parseDelimited(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    var head = text.split(/\r?\n/).slice(0, 5).join('\n');
    var sc = (head.match(/;/g) || []).length, cc = (head.match(/,/g) || []).length;
    var d = head.indexOf('\t') >= 0 ? '\t' : (sc && sc >= cc ? ';' : ',');
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      if (q) {
        if (ch === '"') { if (text.charAt(i + 1) === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
      } else if (ch === '"' && !cur) q = true;
      else if (ch === d) { row.push(cur.trim()); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text.charAt(i + 1) === '\n') i++;
        row.push(cur.trim()); rows.push(row); row = []; cur = '';
      } else cur += ch;
    }
    if (cur || row.length) { row.push(cur.trim()); rows.push(row); }
    return rows;
  }

  /** Fichier choisi → Promise<[{name, rows}]> (.xlsx ou CSV). */
  /* ---------- Feuille Massar « مطبوع نقط المراقبة المستمرة » (PDF, Excel ou texte collé) ---------- */

  var MASSAR_CODE = /[A-Z]\d{9}/g;

  function loadPdfJs() {
    if (self.pdfjsLib) return Promise.resolve(self.pdfjsLib);
    return new Promise(function (resolve, reject) {
      var sc = document.createElement('script');
      sc.src = 'js/vendor/pdfjs/pdf.min.js';
      sc.onload = function () {
        self.pdfjsLib.GlobalWorkerOptions.workerSrc = 'js/vendor/pdfjs/pdf.worker.min.js';
        resolve(self.pdfjsLib);
      };
      sc.onerror = function () { reject(new Error('Lecteur PDF indisponible : vérifiez la connexion.')); };
      document.head.appendChild(sc);
    });
  }

  /** Texte d'un PDF, ligne par ligne (de droite à gauche dans chaque ligne, comme l'arabe). */
  function readPdfLines(buf) {
    return loadPdfJs().then(function (lib) {
      return lib.getDocument({ data: new Uint8Array(buf) }).promise;
    }).then(function (pdf) {
      var pages = [];
      for (var i = 1; i <= pdf.numPages; i++) pages.push(pdf.getPage(i).then(function (pg) { return pg.getTextContent(); }));
      return Promise.all(pages);
    }).then(function (contents) {
      var lines = [];
      contents.forEach(function (tc) {
        var rows = [];
        tc.items.forEach(function (it) {
          if (!it.str || !it.str.trim()) return;
          var y = it.transform[5], x = it.transform[4];
          var row = rows.filter(function (r) { return Math.abs(r.y - y) < 3; })[0];
          if (!row) { row = { y: y, items: [] }; rows.push(row); }
          row.items.push({ x: x, w: it.width || 0, h: Math.abs(it.transform[3]) || 10, s: it.str });
        });
        rows.sort(function (a, b) { return b.y - a.y; }).forEach(function (r) {
          // de droite à gauche ; lettres collées si elles se touchent (PDF qui écrit l'arabe lettre par lettre)
          var its = r.items.sort(function (a, b) { return b.x - a.x; }), out = '';
          its.forEach(function (i, k) {
            var prev = its[k - 1];
            var gap = prev ? prev.x - (i.x + i.w) : 0;
            out += (prev && gap > i.h * 0.25 ? ' ' : '') + i.s;
          });
          lines.push(out.normalize('NFKC').replace(/\s+/g, ' ').trim());
        });
      });
      return lines;
    });
  }

  /**
   * PDF d'emploi du temps (une page par professeur, ou plusieurs) → feuilles en grille.
   * Les colonnes sont celles des jours (ou des séances) de la ligne d'en-tête ; chaque texte va dans la colonne la plus proche.
   */
  function readPdfTables(buf, fname) {
    return loadPdfJs().then(function (lib) {
      return lib.getDocument({ data: new Uint8Array(buf) }).promise;
    }).then(function (pdf) {
      var pages = [];
      for (var i = 1; i <= pdf.numPages; i++) pages.push(pdf.getPage(i).then(function (pg) { return pg.getTextContent(); }));
      return Promise.all(pages);
    }).then(function (contents) {
      var sheets = [];
      contents.forEach(function (tc, pi) {
        var lines = [];
        tc.items.forEach(function (it) {
          var t = (it.str || '').normalize('NFKC').trim();
          if (!t) return;
          var y = it.transform[5], x = it.transform[4], w = it.width || 0;
          var ln = lines.filter(function (l) { return Math.abs(l.y - y) < 4; })[0];
          if (!ln) { ln = { y: y, items: [] }; lines.push(ln); }
          ln.items.push({ cx: x + w / 2, x: x, w: w, s: t });
        });
        lines.sort(function (a, b) { return b.y - a.y; });
        lines.forEach(function (l) {  // fusionne les morceaux collés d'une même case
          l.items.sort(function (a, b) { return a.x - b.x; });
          var out = [];
          l.items.forEach(function (i) {
            var p = out[out.length - 1];
            if (p && i.x - (p.x + p.w) < 4) { p.s += (i.x - (p.x + p.w) > 1 ? ' ' : '') + i.s; p.w = i.x + i.w - p.x; p.cx = p.x + p.w / 2; }
            else out.push({ cx: i.cx, x: i.x, w: i.w, s: i.s });
          });
          l.items = out;
        });
        var prof = '', hi = -1;
        lines.forEach(function (l, k) {
          var txt = l.items.map(function (i) { return i.s; }).join(' ');
          var m = /(?:prof(?:esseur)?|enseignant|الأستاذ|الاستاذ|الأستاذة)\s*[:：]?\s*(.+)$/i.exec(txt);
          if (m && !prof && hi < 0) prof = m[1].replace(/(mati[eè]re|المادة).*$/i, '').trim();
          if (hi < 0 && (l.items.filter(function (i) { return isJour(i.s); }).length >= 3 ||
                         l.items.filter(function (i) { return isSeanceTxt(i.s); }).length >= 3)) hi = k;
        });
        if (hi < 0) return;
        var head = lines[hi].items.filter(function (i) { return isJour(i.s) || isSeanceTxt(i.s); });
        var cols = head.map(function (i) { return i.cx; });
        var step = cols.length > 1 ? (cols[cols.length - 1] - cols[0]) / (cols.length - 1) : 100;
        var colOf = function (cx) {
          if (cx < cols[0] - step / 2) return 0;
          var best = 0;
          cols.forEach(function (c, j) { if (Math.abs(c - cx) < Math.abs(cols[best] - cx)) best = j; });
          return best + 1;
        };
        var rows = [['Professeur : ' + (prof || fname + (contents.length > 1 ? ' ' + (pi + 1) : ''))], [''].concat(head.map(function (i) { return i.s; }))];
        var cur = null;
        lines.slice(hi + 1).forEach(function (l) {
          var r = [];
          l.items.forEach(function (i) { var c = colOf(i.cx); r[c] = (r[c] ? r[c] + ' ' : '') + i.s; });
          var lab = r[0] && (isJour(r[0]) || isSeanceTxt(r[0]));
          if (lab || !cur) { cur = []; rows.push(cur); }
          r.forEach(function (v, c) { if (v) cur[c] = (cur[c] ? cur[c] + ' ' : '') + v; });
        });
        for (var k = 0; k < rows.length; k++) for (var c = 0; c < rows[k].length; c++) if (rows[k][c] == null) rows[k][c] = '';
        sheets.push({ name: prof || fname + ' ' + (pi + 1), rows: rows });
      });
      if (!sheets.length) throw new Error('PDF sans grille reconnue (il faut les jours Lundi… ou les heures en en-tête). Utilisez « ✏️ Saisir à la main ».');
      return sheets;
    });
  }

  var MASSAR_HEAD = /(اسم التلميذ|رقم التلميذ|النقطة)/g;

  /** Lignes de texte d'une feuille Massar → classe, matière, contrôle et élèves (code, nom arabe, note éventuelle). */
  function massarFeuille(lines) {
    var text = lines.join('\n'), codes = text.match(MASSAR_CODE) || [];
    if (codes.length < 2) return null;
    var meta = { classe: '', semestre: '', controle: '', matiere: '', niveau: '' };
    lines.forEach(function (l) {
      if (MASSAR_CODE.test(l)) { MASSAR_CODE.lastIndex = 0; return; }
      MASSAR_CODE.lastIndex = 0;
      var c = /(^|[^A-Za-z0-9-])(\d?[A-Z]{2,}[A-Z0-9]*-\d{1,2})(?![A-Za-z0-9])/.exec(l);
      if (c && !meta.classe) meta.classe = c[2];
      if (/الدورة الأولى/.test(l)) meta.semestre = 'S1';
      if (/الدورة الثانية/.test(l)) meta.semestre = 'S2';
      var f = /الفرض (الأول|الثاني|الثالث|الرابع)/.exec(l);
      if (f && !meta.controle) meta.controle = f[0];
      if (/الأنشطة/.test(l) && !meta.controle) meta.controle = 'الأنشطة المندمجة';
      if (/باكالوريا|الجذع المشترك|السنة (الأولى|الثانية|الثالثة)/.test(l) && !meta.niveau) meta.niveau = l.replace(/[:|]/g, '').trim();
      if (/^\s*(اللغة|التربية|الرياضيات|الفلسفة|التاريخ|الاجتماعيات|الفيزياء|علوم|المعلوميات|الترجمة|الإعلاميات)/.test(l) && !meta.matiere) meta.matiere = l.replace(/[:|]/g, '').trim();
    });
    var students = [];
    lines.forEach(function (l) {
      var clean = l.replace(/[|]/g, ' ').replace(MASSAR_HEAD, ' ');
      var found = clean.match(MASSAR_CODE) || [];
      MASSAR_CODE.lastIndex = 0;
      // une ligne = un élève (le nom peut être avant ou après le code, selon le sens du PDF)
      var parts = found.length === 1 ? [clean] : clean.split(MASSAR_CODE).slice(0, found.length);
      MASSAR_CODE.lastIndex = 0;
      found.forEach(function (code, k) {
        var seg = parts[k].replace(code, ' '), note = '';
        var nm = /(^|\s)(\d{1,2}(?:[.,]\d{1,2})?)(\s|$)/.exec(seg);
        if (nm && Number(nm[2].replace(',', '.')) <= 20) { note = nm[2].replace(',', '.'); seg = seg.replace(nm[2], ' '); }
        var name = seg.replace(/[\u200e\u200f_]/g, ' ').replace(/[^\u0600-\u06FFA-Za-z\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
        students.push({ massar: code, ar: name, note: note });
      });
    });
    var seen = {};
    students = students.filter(function (st) { if (seen[st.massar]) return false; seen[st.massar] = true; return true; });
    students.forEach(function (st, i) { st.n = i + 1; });
    meta.students = students;
    return meta;
  }

  /** Feuille Massar → feuille « standard » (N°, Code Massar, Nom) pour l'import des listes. */
  function massarAsSheet(f, name) {
    return { name: f.classe || name, massar: f, rows: [['Classe : ' + (f.classe || '')], ['N°', 'Code Massar', 'Nom et prénom']].concat(
      f.students.map(function (st) { return [st.n, st.massar, st.ar || ('Élève ' + st.massar)]; })) };
  }

  function readTableFile(file, kind) {
    return file.arrayBuffer().then(function (buf) {
      var u = new Uint8Array(buf);
      if (/^image\//.test(file.type)) throw new Error('C\'est une photo : utilisez « ✏️ Saisir à la main » ci-dessous, la photo s\'affiche à côté de la grille.');
      if (kind === 'edt' && u[0] === 0x25 && u[1] === 0x50 && u[2] === 0x44 && u[3] === 0x46) {
        return readPdfTables(buf, file.name.replace(/\.[^.]+$/, ''));
      }
      if (u[0] === 0x25 && u[1] === 0x50 && u[2] === 0x44 && u[3] === 0x46) {
        return readPdfLines(buf).then(function (lines) {
          var f = massarFeuille(lines);
          if (!f) throw new Error('PDF sans liste d\'élèves reconnue (il faut les Codes Massar). Utilisez le PDF ou l\'Excel exporté de Massar.');
          return [massarAsSheet(f, file.name.replace(/\.[^.]+$/, ''))];
        });
      }
      if (u[0] === 0x50 && u[1] === 0x4B) return HodorXLSX.read(buf);
      if (u[0] === 0xD0 && u[1] === 0xCF) {
        throw new Error('Ancien format Excel (.xls) : ouvrez le fichier et enregistrez-le en .xlsx, ou copiez-collez les cellules.');
      }
      var text = new TextDecoder('utf-8').decode(u);
      if (text.indexOf('\uFFFD') >= 0) text = new TextDecoder('windows-1256').decode(u);
      return [{ name: file.name.replace(/\.[^.]+$/, ''), rows: parseDelimited(text) }];
    });
  }

  function normHead(s) {
    return String(s == null ? '' : s).toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f\u064b-\u065f\u0640]/g, '').replace(/[\u0622\u0623\u0625]/g, '\u0627').replace(/[:：*]/g, '').replace(/\s+/g, ' ').trim();
  }

  function colLabel(rows, head, i) {
    var h = head >= 0 && rows[head] ? rows[head][i] : '';
    return 'Col. ' + HodorXLSX.colName(i) + (h ? ' : \u2068' + String(h).slice(0, 18) + '\u2069' : '');
  }

  /* ---------- Élèves ---------- */

  var EL_FIELDS = [
    { k: 'n', label: 'N°' }, { k: 'nom', label: 'Nom (ou nom et prénom)' },
    { k: 'prenom', label: 'Prénom' }, { k: 'massar', label: 'Code Massar' },
    { k: 'sexe', label: 'Sexe (facultatif)' }, { k: 'naissance', label: 'Date de naissance (facult.)' }, { k: 'lieu', label: 'Lieu de naissance (facult.)' }
  ];

  function elHeadKey(h) {
    h = normHead(h);
    if (!h) return '';
    if (/massar|\bcne\b|مسار|الرمز|رمز التلميذ/.test(h) || h === 'code' || h === 'code eleve') return 'massar';
    if (/^(nom et prenom|nom complet|nom & prenom|nom prenom|prenom et nom|eleve|nom de l'eleve|الاسم الكامل|الاسم والنسب|النسب والاسم|اسم التلميذ|التلميذ)$/.test(h)) return 'full';
    if (/^(n|n°|nº|no|no\.|n\.|num|numero|n° d'ordre|rang|ordre|ر\.?ت|ر ت|رت|ت|الرقم|الرقم الترتيبي|رقم الترتيب)$/.test(h)) return 'n';
    if (/^(nom|nom de famille|النسب|الاسم العائلي|العائلي)$/.test(h)) return 'nom';
    if (/^(prenom|الاسم|الاسم الشخصي|الشخصي)$/.test(h)) return 'prenom';
    if (/^(classe|groupe|القسم|الفصل)$/.test(h)) return 'classe';
    if (/^(sexe|genre|النوع|الجنس)$/.test(h)) return 'sexe';
    if (/(date de naissance|^ne le|^nee? le|تاريخ الازدياد|تاريخ الولادة|تاريخ الميلاد)/.test(h)) return 'naissance';
    if (/(lieu de naissance|مكان الازدياد|مكان الولادة|مكان الميلاد)/.test(h)) return 'lieu';
    return '';
  }

  /** « 2006-11-20 », « 20/11/2006 », nombre de jours Excel → AAAA-MM-JJ. */
  function normNaissance(v) {
    var t = String(v == null ? '' : v).trim(), m;
    if (/^\d{5}(\.\d+)?$/.test(t)) { var d = new Date(Date.UTC(1899, 11, 30) + Math.round(Number(t)) * 864e5); return d.toISOString().slice(0, 10); }
    if ((m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/.exec(t))) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    if ((m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/.exec(t))) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    return t.slice(0, 20);
  }

  function guessClasse(rows, upto, sheetName) {
    for (var r = 0; r < Math.min(upto, rows.length); r++) {
      var row = rows[r] || [];
      for (var c = 0; c < row.length; c++) {
        var cell = String(row[c] || ''), m = /(classe|القسم|الفصل)\s*[:：]?\s*(.*)$/i.exec(cell);
        if (!m) continue;
        var v = m[2].trim();
        if (!v) for (var k = c + 1; k < row.length; k++) if (String(row[k] || '').trim()) { v = String(row[k]).trim(); break; }
        v = v.replace(/\s+/g, '');
        if (/^[A-Za-z0-9._-]{2,20}$/.test(v)) return v.toUpperCase();
      }
    }
    var s = String(sheetName || '').replace(/\s+/g, '');
    return /^(sheet|feuil|feuille|hoja|page|tableau|data)\d*$/i.test(s) || !/^[A-Za-z0-9._-]{2,20}$/.test(s) ? '' : s.toUpperCase();
  }

  /** Une feuille → un ou plusieurs blocs (un par classe). */
  function elBlocks(sheet) {
    var rows = sheet.rows.filter(function (r) { return r; }), head = -1,
      map = { n: -1, nom: -1, prenom: -1, massar: -1, classe: -1, sexe: -1, naissance: -1, lieu: -1, names: [] };
    for (var r = 0; r < Math.min(25, rows.length) && head < 0; r++) {
      var keys = (rows[r] || []).map(elHeadKey);
      var found = keys.filter(Boolean).length;
      if (found >= 2 || keys.indexOf('massar') >= 0) {
        head = r;
        keys.forEach(function (k, i) {
          if (k === 'full' || k === 'nom' || k === 'prenom') map.names.push({ i: i, k: k });
          if (k === 'full') k = 'nom';
          if (k && map[k] < 0) map[k] = i;
        });
        if (keys.indexOf('full') >= 0) map.prenom = -1;
      }
    }
    var body = rows.slice(head + 1);
    if (map.massar < 0) {
      var width = body.reduce(function (m, x) { return Math.max(m, x.length); }, 0);
      for (var c = 0; c < width && map.massar < 0; c++) {
        var hits = body.filter(function (x) { return /^[A-Z]\d{6,12}$/i.test(String(x[c] || '').trim()); }).length;
        if (hits && hits >= body.length / 2) map.massar = c;
      }
    }
    if (head < 0 && map.nom < 0) {
      // pas d'en-tête : première colonne de texte = nom, une colonne de petits nombres = N°
      var first = body.filter(function (x) { return x.length; })[0] || [];
      first.forEach(function (v, i) {
        v = String(v || '').trim();
        if (i === map.massar || !v) return;
        if (map.n < 0 && /^\d{1,3}$/.test(v)) map.n = i;
        else if (map.nom < 0 && !/^\d+$/.test(v)) map.nom = i;
        else if (map.prenom < 0 && map.nom >= 0 && !/^\d+$/.test(v)) map.prenom = i;
      });
    }
    var base = { sheet: sheet.name, rows: rows, head: head, map: map, include: true };
    if (map.classe >= 0) {
      var groups = {}, order = [];
      body.forEach(function (x) {
        var c = String(x[map.classe] || '').replace(/\s+/g, '').toUpperCase();
        if (!c) return;
        if (!groups[c]) { groups[c] = []; order.push(c); }
        groups[c].push(x);
      });
      if (order.length) {
        return order.map(function (c) {
          return { sheet: sheet.name, rows: (head >= 0 ? [rows[head]] : []).concat(groups[c]), head: head >= 0 ? 0 : -1,
                   map: map, include: true, classe: c };
        });
      }
    }
    base.classe = guessClasse(rows, head >= 0 ? head + 1 : 10, sheet.name);
    return [base];
  }

  var AR_RE = /[\u0600-\u06FF]/;

  /**
   * Colonnes de noms : les listes Massar ont souvent le nom en arabe ET en français.
   * Chaque colonne de nom est classée selon l'écriture de son contenu : latin → nom principal, arabe → nom en arabe.
   */
  function elNameCols(b) {
    var m = b.map, body = b.rows.slice(b.head + 1);
    var cols = (m.names || []).slice();
    [['nom', m.nom], ['prenom', m.prenom]].forEach(function (x) {
      if (x[1] >= 0 && !cols.some(function (c) { return c.i === x[1]; })) cols.push({ i: x[1], k: x[0] });
    });
    var rank = { full: 0, nom: 0, prenom: 1 };
    cols.sort(function (a, b2) { return rank[a.k] - rank[b2.k] || a.i - b2.i; });
    var lat = [], ar = [];
    cols.forEach(function (c) {
      var vals = body.map(function (x) { return String(x[c.i] == null ? '' : x[c.i]).trim(); }).filter(Boolean);
      if (!vals.length) return;
      var nAr = vals.filter(function (v) { return AR_RE.test(v); }).length;
      (nAr > vals.length / 2 ? ar : lat).push(c.i);
    });
    // en-tête complet (nom et prénom) d'une écriture : on ne garde que lui pour cette écriture
    function only(list) {
      var full = cols.filter(function (c) { return c.k === 'full' && list.indexOf(c.i) >= 0; })[0];
      return full ? [full.i] : list.slice(0, 2);
    }
    return { lat: only(lat), ar: only(ar) };
  }

  function elStudents(b) {
    var out = [], m = b.map, seq = 0, nc = elNameCols(b);
    b.rows.slice(b.head + 1).forEach(function (x) {
      var get = function (i) { return i >= 0 ? String(x[i] == null ? '' : x[i]).trim() : ''; };
      var join = function (l) { return l.map(get).filter(Boolean).join(' ').replace(/\s+/g, ' '); };
      var lat = join(nc.lat), ar = join(nc.ar);
      var name = lat || ar;
      if (!nc.lat.length && !nc.ar.length) name = [get(m.nom), get(m.prenom)].filter(Boolean).join(' ').replace(/\s+/g, ' ');
      if (!name) return;
      var n;
      if (m.n >= 0) {
        n = Number(get(m.n).replace(/[^\d]/g, ''));
        if (!get(m.n) || !(n > 0)) return; // ligne de titre ou de total
      } else n = ++seq;
      var st = { n: n, name: name, massar: get(m.massar).toUpperCase() };
      if (lat && ar) st.ar = ar;
      // Nom et Prénom en deux colonnes : on garde le prénom pour distinguer le nom de famille
      if (nc.lat.length > 1 && nc.lat.indexOf(m.prenom) >= 0 && get(m.prenom) && !AR_RE.test(get(m.prenom))) st.prenom = get(m.prenom);
      // liste en arabe avec النسب et الإسم séparés : on garde le prénom pour réimprimer les deux colonnes
      var pc = nc.ar.filter(function (i) { return i === m.prenom; })[0];
      if (pc != null && nc.ar.length > 1 && get(pc)) st.prenomAr = get(pc);
      if (m.sexe >= 0) st.sexe = get(m.sexe);
      if (m.naissance >= 0) st.naissance = normNaissance(get(m.naissance));
      if (m.lieu >= 0) st.lieu = get(m.lieu);
      out.push(st);
    });
    return out;
  }

  /**
   * Liste en arabe seulement (feuille Massar) pour une classe déjà connue : on garde le nom français
   * des élèves reconnus par leur Code Massar, et le nom arabe devient leur second nom (recherche).
   */
  function elMerge(classe, list) {
    var old = ((state.profile && state.profile.classes) || []).filter(function (c) { return c.name === classe; })[0];
    if (!old) return list;
    var by = {};
    old.students.forEach(function (st) { if (st.massar) by[String(st.massar).toUpperCase()] = st; });
    return list.map(function (st) {
      var o = by[st.massar];
      if (!o || st.ar || !AR_RE.test(st.name) || AR_RE.test(o.name)) return st;
      return Object.assign({}, st, { name: o.name, ar: /^Élève /.test(st.name) ? (o.ar || '') : st.name });
    });
  }

  function elCheck(b, st) {
    var err = [];
    if (!/^[A-Za-z0-9ÀÉÈ._-]{2,20}$/.test(b.classe || '')) err.push('Indiquez le nom de la classe (ex. TCS-1, lettres latines).');
    if (!st.length) err.push('Aucun élève reconnu : vérifiez les colonnes.');
    var seen = {};
    st.forEach(function (s) { if (seen[s.n]) err.push('Le N° ' + s.n + ' apparaît deux fois.'); seen[s.n] = true; });
    if (b.map.massar < 0) err.push('Colonne « Code Massar » non trouvée (facultative, mais conseillée).');
    return err;
  }

  function renderImpEleves() {
    var box = $('impElOut'), blocks = state.impEl || [];
    if (!blocks.length) { box.innerHTML = ''; return; }
    var known = {};
    ((state.profile && state.profile.classes) || []).forEach(function (c) { known[c.name] = c.students.length; });
    var nbC = 0, nbE = 0, bad = 0, names = {};
    var html = blocks.map(function (b, i) {
      var st = elStudents(b), err = elCheck(b, st);
      if (b.include && names[b.classe]) err.unshift('Classe « ' + b.classe + ' » en double.');
      if (b.include) names[b.classe] = true;
      var blocking = err.filter(function (e) { return e.indexOf('facultative') < 0; }).length;
      if (b.include) { nbC++; nbE += st.length; if (blocking) bad++; }
      var width = b.rows.reduce(function (m, x) { return Math.max(m, x.length); }, 0);
      var opts = function (sel) {
        var o = '<option value="-1">—</option>';
        for (var c = 0; c < width; c++) o += '<option value="' + c + '"' + (c === sel ? ' selected' : '') + '>' + esc(colLabel(b.rows, b.head, c)) + '</option>';
        return o;
      };
      var prev = st.length > 5 ? st.slice(0, 4).concat([null, st[st.length - 1]]) : st;
      return '<div class="imp-block' + (b.include ? '' : ' off') + '" data-b="' + i + '">' +
        '<div class="imp-head"><label><input type="checkbox" data-inc' + (b.include ? ' checked' : '') + '> ' + esc(b.sheet) + '</label>' +
        '<span>Classe</span><input type="text" data-cl value="' + esc(b.classe || '') + '" placeholder="TCS-1" autocapitalize="characters">' +
        '<b>' + st.length + ' élèves</b>' +
        (known[b.classe] != null ? ' <span class="muted small">remplace la liste actuelle (' + known[b.classe] + ')</span>' :
          (b.classe ? ' <span class="muted small">nouvelle classe</span>' : '')) + '</div>' +
        '<div class="imp-map">' + EL_FIELDS.map(function (f) {
          return '<label>' + esc(f.label) + '<select data-map="' + f.k + '">' + opts(b.map[f.k]) + '</select></label>';
        }).join('') + '</div>' +
        err.map(function (e) { return '<p class="imp-err">⚠ ' + esc(e) + '</p>'; }).join('') +
        (st.length ? '<table class="imp-prev"><tr><th>N°</th><th>Nom et prénom</th><th>Code Massar</th></tr>' + prev.map(function (s) {
          return s ? '<tr><td>' + s.n + '</td><td>' + esc(s.name) + (s.ar ? '<br><span dir="rtl">' + esc(s.ar) + '</span>' : '') + '</td><td>' + esc(s.massar) + '</td></tr>' : '<tr><td colspan="3" class="muted">…</td></tr>';
        }).join('') + '</table>' : '') + '</div>';
    }).join('');
    html += '<p class="imp-sum">' + nbC + ' classe(s) · ' + nbE + ' élèves' + (bad ? ' — <span class="imp-err">' + bad + ' à corriger</span>' : '') + '</p>' +
      '<button id="impElGo" type="button" class="btn-primary btn-fill"' + (nbC && !bad ? '' : ' disabled') + '>Importer ' + nbC + ' classe(s)</button>';
    box.innerHTML = '<button type="button" class="btn-red btn-block imp-clear" data-imp-clear="el">🗑 Retirer ce fichier (erreur)</button>' + html;
  }

  function loadImpEleves(sheets) {
    var blocks = [];
    sheets = sheets.map(function (s) {
      // feuille de notes Massar (« مطبوع نقط المراقبة المستمرة ») en Excel ou collée : liste en arabe + codes
      if (s.massar) return s;
      var lines = s.rows.map(function (r) { return (r || []).map(function (c) { return c == null ? '' : String(c); }).join(' '); });
      if (!/اسم التلميذ|مطبوع نقط/.test(lines.join(' '))) return s;
      var f = massarFeuille(lines);
      return f && f.students.length ? massarAsSheet(f, s.name) : s;
    });
    sheets.forEach(function (s) { if (s.rows.some(function (r) { return r && r.join('').trim(); })) blocks = blocks.concat(elBlocks(s)); });
    if (!blocks.length) throw new Error('Le fichier est vide.');
    state.impEl = blocks;
    renderImpEleves();
  }

  function onImpElClick(ev) {
    if (ev.target.id !== 'impElGo') return;
    var blocks = (state.impEl || []).filter(function (b) { return b.include; });
    var classes = blocks.map(function (b) { return { classe: b.classe, students: elMerge(b.classe, elStudents(b)) }; });
    var total = classes.reduce(function (s, c) { return s + c.students.length; }, 0);
    if (!confirm('Importer ' + classes.length + ' classe(s), ' + total + ' élèves ?\nLa liste actuelle de ces classes sera remplacée.')) return;
    ev.target.disabled = true;
    api('importEleves', { classes: classes }).then(function (res) {
      toast(res.eleves + ' élèves importés ✓', 'ok', 3500);
      $('impElOut').innerHTML = '<p class="imp-ok">✓ ' + res.eleves + ' élèves, ' + res.classes + ' classe(s) importés.' +
        (res.nouvelles.length ? ' Nouvelles classes : ' + esc(res.nouvelles.join(', ')) + '.' : '') + '</p>' +
        '<p class="muted small">Étape suivante : ② les professeurs, puis ③ l\'emploi du temps.</p>';
      state.impEl = null;
      refreshProfile(false).then(impStatus, impStatus);
    }).catch(function (err) {
      ev.target.disabled = false;
      toast(err.network ? 'Connexion nécessaire.' : err.message, 'err', 5000);
    });
  }

  function onImpElChange(ev) {
    var blk = ev.target.closest('[data-b]');
    if (!blk || !state.impEl) return;
    var b = state.impEl[Number(blk.getAttribute('data-b'))];
    if (ev.target.hasAttribute('data-inc')) b.include = ev.target.checked;
    if (ev.target.hasAttribute('data-cl')) b.classe = ev.target.value.replace(/\s+/g, '').toUpperCase();
    var k = ev.target.getAttribute('data-map');
    if (k) { b.map[k] = Number(ev.target.value); if (k === 'nom' || k === 'prenom') b.map.names = []; }
    renderImpEleves();
  }

  function onImpElModel() {
    var H = function (v) { return { v: v, s: 2 }; }, C = function (v) { return { v: v, s: 3 }; };
    var rows = [[H('N°'), H('Nom'), H('Prénom'), H('Code Massar')]];
    [[1, 'NOM', 'Prénom', 'A000000001'], [2, 'NOM', 'Prénom', 'A000000002']].forEach(function (r) { rows.push(r.map(C)); });
    var aide = [[{ v: 'Modèle Hodor — listes d\'élèves', s: 1 }], [],
      [C('Une feuille par classe : le nom de la feuille = le nom de la classe (ex. TCS-1, 1BACSE-2).')],
      [C('Colonnes : N°, Nom, Prénom, Code Massar (ou une seule colonne « Nom et prénom »).')],
      [C('Vous pouvez aussi utiliser une seule feuille avec une colonne « Classe ».')],
      [C('Les fichiers exportés de Massar (.xlsx) sont reconnus directement.')]];
    downloadBlob('Modele_listes_eleves.xlsx', HodorXLSX.build([
      { name: 'TCS-1', rows: rows, widths: [6, 22, 22, 16], freeze: { row: 1, col: 0 } },
      { name: 'Aide', rows: aide, widths: [90] }
    ]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  /**
   * Niveau, filière et option déduits du nom de la classe :
   * TCS-1, TCL-2, 1BACSEXP-3, 1BACL-1, 2BACPC-2, 2BACSVT-1, 2BACSM-1, 2BACL-1, 2BACSH-2…
   * Option française (BIOF) si le code contient BIOF, FR ou un F collé à la filière (ex. 2BACPCF-1, TCSF-2).
   */
  var LSH = 'Lettres et Sciences Humaines – ';
  var FILIERES = [
    [/^(TCS)/, 'Tronc commun Sciences'], [/^(TCL)/, 'Tronc commun Lettres et Sciences Humaines'], [/^(TCT)/, 'Tronc commun Technologique'],
    [/^\dBAC(SVT)/, 'Sciences de la Vie et de la Terre (SVT)'], [/^\dBAC(PC)/, 'Sciences Physiques (PC)'],
    [/^\dBAC(SM-?A)/, 'Sciences Mathématiques A (SM-A)'], [/^\dBAC(SM-?B)/, 'Sciences Mathématiques B (SM-B)'], [/^\dBAC(SM)/, 'Sciences Mathématiques'],
    [/^\dBAC(SEXP|SX|SE(?=X))/, 'Sciences Expérimentales'], [/^\dBAC(SE|SG|ECO)/, 'Sciences Économiques et Gestion'],
    [/^\dBAC(SH)/, LSH + 'Option Sciences Humaines'], [/^\dBAC(L)/, LSH + 'Option Lettres'], [/^\dBAC(S)/, 'Sciences Expérimentales'],
    [/^\dBAC(ST\w*)/, 'Technologique']
  ];
  function classeInfo(c) {
    var u = String(c || '').toUpperCase().replace(/\s+/g, ''), base = u.replace(/-(\d{1,2})$/, '');
    var niveau = /^TC/.test(u) ? 'Tronc commun' : /^1BAC/.test(u) ? '1re année Bac' : /^2BAC/.test(u) ? '2e année Bac' : 'Autre';
    var f = FILIERES.filter(function (x) { return x[0].test(base); })[0];
    var filiere = f ? f[1] : 'Autre', rest = f ? base.slice(f[0].exec(base)[0].length) : '';
    var option = /BIOF|FR|^-?F/.test(rest) || /BIOF|-F$|-FR/.test(u) ? 'Option française' : 'Option arabe';
    if (/Lettres et Sciences Humaines/.test(filiere)) option = 'Sans option de langue';   // pas d'option de langue en lettres
    return { niveau: niveau, filiere: filiere, option: option };
  }
  var NIV_ORDRE = ['Tronc commun', '1re année Bac', '2e année Bac', 'Autre'];

  /** Remplit les 4 listes (niveau, filière, option, classe) : chacune ne propose que ce qui reste possible. */
  function fillExpFiltres() {
    var cls = ((state.profile && state.profile.classes) || []).map(function (c) { return c.name; });
    var v = { niveau: $('expNiv').value, filiere: $('expFil').value, option: $('expOpt').value };
    var ok = function (c, skip) {
      var i = classeInfo(c);
      return ['niveau', 'filiere', 'option'].every(function (k) { return k === skip || !v[k] || i[k] === v[k]; });
    };
    var fill = function (id, key, tous, order) {
      var vals = [];
      cls.filter(function (c) { return ok(c, key); }).forEach(function (c) { var x = classeInfo(c)[key]; if (vals.indexOf(x) < 0) vals.push(x); });
      vals.sort(function (a, b) { return order ? order.indexOf(a) - order.indexOf(b) : a.localeCompare(b); });
      if (v[key] && vals.indexOf(v[key]) < 0) v[key] = '';
      $(id).innerHTML = '<option value="">' + tous + '</option>' + vals.map(function (x) { return '<option' + (x === v[key] ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('');
    };
    fill('expNiv', 'niveau', 'Tous les niveaux', NIV_ORDRE);
    fill('expFil', 'filiere', 'Toutes les filières');
    fill('expOpt', 'option', 'Les deux options');
    var cur = $('expElClasse').value, list = byNiveau(cls.filter(function (c) { return ok(c); })).reduce(function (a, g) { return a.concat(g.classes); }, []);
    $('expElClasse').innerHTML = '<option value="">Toutes ces classes (' + list.length + ')</option>' +
      list.map(function (c) { return '<option' + (c === cur ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    $('expElCount').textContent = list.length ? '' : 'Aucune classe ne correspond.';
  }

  /** Classes choisies par les filtres de la carte Exporter. */
  function expClassesChoisies() {
    var one = $('expElClasse').value;
    if (one) return [one];
    var v = { niveau: $('expNiv').value, filiere: $('expFil').value, option: $('expOpt').value };
    return ((state.profile && state.profile.classes) || []).map(function (c) { return c.name; }).filter(function (c) {
      var i = classeInfo(c);
      return (!v.niveau || i.niveau === v.niveau) && (!v.filiere || i.filiere === v.filiere) && (!v.option || i.option === v.option);
    });
  }

  /** Listes complètes (avec sexe et naissance) : direction et surveillants seulement. */
  function listesCompletes() {
    return api('listesEleves', {}).catch(function () {
      return { classes: (state.profile && state.profile.classes) || [], annee: CFG.YEAR || '' };
    }).then(function (res) {
      var order = byNiveau(res.classes.map(function (c) { return c.name; })).reduce(function (a, g) { return a.concat(g.classes); }, []);
      res.classes = order.map(function (n) { return res.classes.filter(function (c) { return c.name === n; })[0]; });
      res.annee = String(res.annee || CFG.YEAR || '').replace('-', '/');
      return res;
    });
  }

  /** Nom et prénom d'un élève : la liste Massar sépare النسب (nom) et الإسم (prénom). */
  function nomPrenomAr(st) {
    var full = String(st.ar || (AR_RE.test(st.name) ? st.name : '') || st.name).trim().replace(/\s+/g, ' ');
    var p = String(st.prenomAr || '').trim().replace(/\s+/g, ' ');
    if (p && full.length > p.length && full.slice(-p.length) === p) return { nom: full.slice(0, -p.length).trim(), prenom: p };
    var t = full.split(' ');
    return { nom: t[0] || '', prenom: t.slice(1).join(' ') };
  }

  var LST_COLS = ['ر.ت', 'الرمز', 'النسب', 'الإسم', 'النوع', 'تاريخ الإزدياد', 'مكان الازدياد'];

  /** Excel « لائحة التلاميذ » identique à Massar : une feuille par classe, de droite à gauche. */
  function onExpEleves() {
    var btn = $('expElBtn');
    btn.disabled = true;
    var choix = expClassesChoisies();
    listesCompletes().then(function (res) {
      btn.disabled = false;
      res.classes = res.classes.filter(function (c) { return c && choix.indexOf(c.name) >= 0; });
      if (!res.classes.length) { toast('Aucune classe choisie.', 'warn'); return; }
      var H = function (v) { return { v: v, s: 2 }; }, C = function (v) { return { v: v, s: 3 }; }, B = function (v) { return { v: v, s: 1 }; };
      var sheets = res.classes.map(function (c) {
        var rows = [[], ['', H('لائحة التلاميذ'), H(''), H(''), H(''), H('')], [],
          [B('الأكاديمية:'), CFG.ACADEMIE_AR || '', '', '', B('الجماعة:'), CFG.COMMUNE_AR || ''],
          [B('المديرية الإقليمية :'), CFG.DIRECTION_AR || '', '', '', B('المؤسسة:'), CFG.ETAB_AR || ''],
          [B('المستوى :'), niveauAr(c.name), '', '', B('السنة الدراسية:'), res.annee],
          [B('القسم :'), c.name], [],
          LST_COLS.map(H)];
        c.students.forEach(function (st) {
          var np = nomPrenomAr(st);
          rows.push([C(st.n), C(st.massar || ''), C(np.nom), C(np.prenom), C(st.sexe || ''), C(st.naissance || ''), C(st.lieu || '')]);
        });
        return { name: c.name.slice(0, 31), rows: rows, widths: [6, 14, 16, 16, 8, 14, 32], rtl: true, merges: ['B2:F2', 'B4:D4', 'B5:D5', 'B6:D6'],
                 freeze: { row: 9, col: 0 } };
      });
      var nom = choix.length === 1 ? choix[0] : [$('expNiv').value, $('expFil').value, $('expOpt').value].filter(Boolean).join('_').replace(/[^\wÀ-ÿ-]+/g, '-') || 'toutes';
      downloadBlob('Listes_eleves_' + nom + '_' + today() + '.xlsx', HodorXLSX.build(sheets), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }).catch(function (err) { btn.disabled = false; toast(err.message || err, 'err'); });
  }

  /** Impression des listes au format Massar (une page par classe). */
  function printListes() {
    var choix = expClassesChoisies();
    listesCompletes().then(function (res) {
      var list = res.classes.filter(function (c) { return c && choix.indexOf(c.name) >= 0; });
      if (!list.length) { toast('Aucune classe.', 'warn'); return; }
      var kv = function (k, v) { return '<td class="k">' + k + '</td><td class="v">' + esc(v) + '</td>'; };
      $('printArea').innerHTML = list.map(function (c) {
        return '<div class="lst" dir="rtl"><div class="lst-top"><div>المملكة المغربية<br>وزارة التربية الوطنية والتعليم الأولي والرياضة</div>' +
          '<div class="lst-t">لائحة التلاميذ</div></div>' +
          '<table class="lst-info"><tr>' + kv('الأكاديمية:', CFG.ACADEMIE_AR || '') + kv('الجماعة:', CFG.COMMUNE_AR || '') + '</tr>' +
          '<tr>' + kv('المديرية الإقليمية :', CFG.DIRECTION_AR || '') + kv('المؤسسة:', CFG.ETAB_AR || '') + '</tr>' +
          '<tr>' + kv('المستوى :', niveauAr(c.name)) + kv('السنة الدراسية:', res.annee) + '</tr>' +
          '<tr>' + kv('القسم :', c.name) + '<td></td><td></td></tr></table>' +
          '<table class="lst-tab"><thead><tr>' + LST_COLS.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
          c.students.map(function (st) {
            var np = nomPrenomAr(st);
            return '<tr><td>' + st.n + '</td><td dir="ltr">' + esc(st.massar || '') + '</td><td>' + esc(np.nom) + '</td><td>' + esc(np.prenom) + '</td><td>' +
              esc(st.sexe || '') + '</td><td dir="ltr">' + esc(st.naissance || '') + '</td><td>' + esc(st.lieu || '') + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }).join('');
      setTimeout(function () { window.print(); }, 50);
    }).catch(function (err) { toast(err.message || err, 'err'); });
  }

  /* ---------- Emploi du temps ---------- */

  var EDT_FIELDS = [
    { k: 'jour', label: 'Jour' }, { k: 'seance', label: 'Séance / heure' }, { k: 'classe', label: 'Classe' },
    { k: 'prof', label: 'Professeur' }, { k: 'salle', label: 'Salle' }
  ];
  var JOUR_MAP = {
    lundi: 'Lundi', mardi: 'Mardi', mercredi: 'Mercredi', jeudi: 'Jeudi', vendredi: 'Vendredi', samedi: 'Samedi',
    lun: 'Lundi', mar: 'Mardi', mer: 'Mercredi', jeu: 'Jeudi', ven: 'Vendredi', sam: 'Samedi',
    'الاثنين': 'Lundi', 'الثلاثاء': 'Mardi', 'الاربعاء': 'Mercredi', 'الخميس': 'Jeudi', 'الجمعة': 'Vendredi', 'السبت': 'Samedi'
  };

  function edtHeadKey(h) {
    h = normHead(h);
    if (/^(jour|jours|day|اليوم|يوم|الايام)$/.test(h)) return 'jour';
    if (/^(seance|seances|heure|heures|horaire|creneau|plage|الحصة|الحصص|الساعة|التوقيت|الوقت)/.test(h)) return 'seance';
    if (/^(classe|classes|groupe|القسم|الاقسام|الفوج|الفصل)/.test(h)) return 'classe';
    if (/^(prof|professeur|enseignant|الاستاذ|الاستاذة|المدرس|الاسم)/.test(h)) return 'prof';
    if (/^(salle|local|القاعة|قاعة)/.test(h)) return 'salle';
    return '';
  }

  function normJour(v) {
    var h = normHead(v).replace(/[^a-z\u0600-\u06ff]/g, '');
    return JOUR_MAP[h] || JOUR_MAP['ال' + h] || String(v || '').trim();
  }

  /** « 8-9 », « 8h-9h », « 08h00 - 09h00 », « 14:00-15:00 » → « HH:MM-HH:MM ». */
  function normSeance(v) {
    var s = String(v || '').trim();
    var m = /(\d{1,2})\s*(?:[h:.]\s*(\d{2})?)?\s*(?:-|–|—|à|a|>|\/|الى|إلى)\s*(\d{1,2})\s*(?:[h:.]\s*(\d{2})?)?/i.exec(s);
    var p = function (x) { return (x < 10 ? '0' : '') + x; };
    var fix = function (x) { x = Number(x); return x < 7 ? x + 12 : x; };
    if (m) return p(fix(m[1])) + ':' + (m[2] || '00') + '-' + p(fix(m[3])) + ':' + (m[4] || '00');
    m = /^(\d{1,2})\s*(?:[h:.]\s*(\d{2})?)?$/i.exec(s);
    if (m) { var a = fix(m[1]); return p(a) + ':' + (m[2] || '00') + '-' + p(a + 1) + ':' + (m[2] || '00'); }
    return s;
  }

  var JOURS_FR = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  function isJour(v) { return JOURS_FR.indexOf(normJour(v)) >= 0; }
  function isSeanceTxt(v) { return /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(normSeance(v)); }
  function cellTxt(v) { return String(v == null ? '' : v).trim(); }

  /**
   * Emploi du temps en grille, comme sur papier : une feuille par professeur,
   * jours × séances (dans un sens ou dans l'autre), case = « classe salle » (ex. « TCS-1 Salle 3 »).
   * Le professeur est le nom de la feuille, ou une case « Professeur : … » en haut.
   */
  function edtGrid(sheet, rows) {
    var prof = '', hr = -1, hc = -1, daysInRow = true;
    for (var r = 0; r < Math.min(12, rows.length); r++) {
      var row = rows[r] || [];
      row.forEach(function (v) {
        var m = /^(?:prof(?:esseur)?|enseignant|الأستاذ|الاستاذ|الأستاذة)\s*[:：]\s*(.+)$/i.exec(cellTxt(v));
        if (m && !prof) prof = m[1].trim();
      });
      if (hr < 0 && row.filter(isJour).length >= 3) { hr = r; daysInRow = true; }
      if (hr < 0 && row.filter(isSeanceTxt).length >= 3) { hr = r; daysInRow = false; }
    }
    if (hr < 0) return null;
    var head = rows[hr], out = [];
    for (var i = hr + 1; i < rows.length; i++) {
      var x = rows[i] || [], lab = -1;
      for (var c = 0; c < x.length && lab < 0; c++) if (daysInRow ? isSeanceTxt(x[c]) : isJour(x[c])) lab = c;
      if (lab < 0) continue;
      head.forEach(function (h, c) {
        if (c === lab || !(daysInRow ? isJour(h) : isSeanceTxt(h))) return;
        var t = cellTxt(x[c]).replace(/\s*[\n\/|]\s*/, ' / ').replace(/[,;]/g, ' ').replace(/[ \t]+/g, ' ').trim();
        if (!t || /^[-—–x.]+$/i.test(t)) return;
        var cs = cellClasse(t);
        out.push({ jour: normJour(daysInRow ? h : x[lab]), seance: normSeance(daysInRow ? x[lab] : h), classe: cs.classe,
                   salle: cs.salle, where: sheet.name + ', ligne ' + (i + 1) });
      });
    }
    return { sheet: sheet.name, rows: rows, grid: true, prof: prof || sheet.name.trim(), cours: out, head: hr, map: {}, include: true };
  }

  /** « TCS-1 Salle 3 », « Français 1BAC-2 S4 », « tcs 1 labo » → classe connue + salle. */
  function cellClasse(t) {
    var known = ((state.profile && state.profile.classes) || []).map(function (c) { return c.name; });
    var squash = function (v) { return String(v).toUpperCase().replace(/[\s_]+/g, '').replace(/–|—/g, '-'); };
    var sep = /^\s*([^\/|\n]+?)\s*[\/|\n]\s*(.*)$/.exec(t);   // « 2BL-1 / 12 » : avant = classe, après = salle
    if (sep && sep[2]) { var a0 = cellClasse(sep[1]); return { classe: a0.classe, salle: (a0.salle ? a0.salle + ' ' : '') + sep[2].replace(/\s+/g, ' ').trim() }; }
    var tok = t.split(' ');
    for (var n = 1; n <= 2; n++) {               // une classe peut être écrite en 1 ou 2 morceaux (« TCS 1 »)
      for (var i = 0; i + n <= tok.length; i++) {
        var cand = squash(tok.slice(i, i + n).join(''));
        var hit = known.filter(function (k) { return squash(k) === cand || squash(k).replace(/-/g, '') === cand.replace(/-/g, ''); })[0];
        if (hit) return { classe: hit, salle: tok.slice(i + n).join(' ').trim() };
      }
    }
    for (var j = 0; j < tok.length; j++) {
      if (/^\d?[A-Z]{2,}[A-Z0-9]*-?\d{1,2}$/i.test(tok[j])) return { classe: tok[j].toUpperCase(), salle: tok.slice(j + 1).join(' ').trim() };
    }
    return { classe: squash(tok[0]), salle: tok.slice(1).join(' ').trim() };
  }

  function edtBlock(sheet) {
    var g0 = edtGrid(sheet, sheet.rows.filter(function (r) { return r; }));
    if (g0) return g0;
    var rows = sheet.rows.filter(function (r) { return r; }), head = -1, map = { jour: -1, seance: -1, classe: -1, prof: -1, salle: -1 };
    for (var r = 0; r < Math.min(25, rows.length) && head < 0; r++) {
      var keys = (rows[r] || []).map(edtHeadKey);
      if (keys.filter(Boolean).length >= 3) {
        head = r;
        keys.forEach(function (k, i) { if (k && map[k] < 0) map[k] = i; });
      }
    }
    if (head < 0) { head = -1; map = { jour: 0, seance: 1, classe: 2, prof: 3, salle: 4 }; }
    return { sheet: sheet.name, rows: rows, head: head, map: map, include: true };
  }

  function edtRows(b) {
    if (b.grid) return b.cours.map(function (c) { return Object.assign({}, c, { prof: b.prof }); });
    var m = b.map, out = [];
    b.rows.slice(b.head + 1).forEach(function (x, i) {
      var get = function (k) { return m[k] >= 0 ? String(x[m[k]] == null ? '' : x[m[k]]).trim() : ''; };
      if (!get('jour') && !get('classe') && !get('prof')) return;
      out.push({ jour: normJour(get('jour')), seance: normSeance(get('seance')), classe: get('classe').replace(/\s+/g, '').toUpperCase(),
                 prof: get('prof'), salle: get('salle'), where: b.sheet + ', ligne ' + (b.head + 2 + i) });
    });
    return out;
  }

  function allEdtRows() {
    var rows = [];
    (state.impEdt || []).forEach(function (b) { if (b.include) rows = rows.concat(edtRows(b)); });
    return rows;
  }

  function renderImpEdt() {
    var box = $('impEdtOut'), blocks = state.impEdt || [];
    if (!blocks.length) { box.innerHTML = ''; return; }
    var total = 0;
    var html = blocks.map(function (b, i) {
      var rows = edtRows(b);
      if (b.include) total += rows.length;
      var width = b.rows.reduce(function (m, x) { return Math.max(m, x.length); }, 0);
      var opts = function (sel) {
        var o = '<option value="-1">—</option>';
        for (var c = 0; c < width; c++) o += '<option value="' + c + '"' + (c === sel ? ' selected' : '') + '>' + esc(colLabel(b.rows, b.head, c)) + '</option>';
        return o;
      };
      return '<div class="imp-block' + (b.include ? '' : ' off') + '" data-b="' + i + '">' +
        '<div class="imp-head"><label><input type="checkbox" data-inc' + (b.include ? ' checked' : '') + '> ' + esc(b.sheet) + '</label>' +
        '<b>' + rows.length + ' cours</b></div>' +
        (b.grid ? '<label class="field"><span>Professeur de cette grille</span><select data-gprof>' + profOptions(b.prof) + '</select></label>' :
        '<div class="imp-map">' + EDT_FIELDS.map(function (f) {
          return '<label>' + esc(f.label) + '<select data-map="' + f.k + '">' + opts(b.map[f.k]) + '</select></label>';
        }).join('') + '</div>') +
        (rows.length ? '<table class="imp-prev"><tr><th>Jour</th><th>Séance</th><th>Classe</th><th>Professeur</th><th>Salle</th></tr>' +
          rows.slice(0, 4).map(function (r) {
            return '<tr><td>' + esc(r.jour) + '</td><td>' + esc(r.seance) + '</td><td>' + esc(r.classe) + '</td><td>' + esc(r.prof) + '</td><td>' + esc(r.salle) + '</td></tr>';
          }).join('') + '</table>' : '<p class="imp-err">⚠ Aucun cours reconnu : vérifiez les colonnes.</p>') + '</div>';
    }).join('');
    html += '<p class="imp-sum">' + total + ' cours à importer</p>' +
      '<label class="field"><span>Mode</span><select id="impEdtMode">' +
      '<option value="profs">Remplacer seulement les professeurs de ce fichier (conseillé)</option>' +
      '<option value="ajouter">Ajouter à l\'emploi du temps actuel</option><option value="remplacer">Tout effacer puis importer</option></select></label>' +
      '<div class="export-row"><button id="impEdtCheck" type="button" class="btn-outline"' + (total ? '' : ' disabled') + '>1. Vérifier</button>' +
      '<button id="impEdtGo" type="button" class="btn-primary" disabled>2. Importer</button></div><div id="impEdtRes"></div>';
    box.innerHTML = '<button type="button" class="btn-red btn-block imp-clear" data-imp-clear="edt">🗑 Retirer ce fichier (erreur)</button>' + html;
    if (state.impEdtMode) $('impEdtMode').value = state.impEdtMode;
  }

  /** Liste des professeurs connus ; le nom lu dans le fichier est rapproché du bon professeur. */
  function profOptions(sel) {
    var list = (state.edtProfs || []).slice().sort(function (a, b) { return a.localeCompare(b); });
    var k = looseKey(sel), hit = list.filter(function (n) { return n === sel; })[0] ||
      list.filter(function (n) { return looseKey(n) === k; })[0] ||
      list.filter(function (n) { var a = looseKey(n); return k && a && (a.indexOf(k) >= 0 || k.indexOf(a) >= 0); })[0];
    return (hit ? '' : '<option value="' + esc(sel) + '" selected>⚠ « ' + esc(sel) + ' » : choisissez le professeur</option>') +
      list.map(function (n) { return '<option value="' + esc(n) + '"' + (n === hit ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('');
  }
  function looseKey(n) {
    return normHead(n).replace(/^(m|mr|mme|mlle|monsieur|madame|prof|الاستاذ|الاستاذة)\.?\s+/, '').replace(/[^a-z\u0600-\u06ff]/g, '');
  }
  function loadEdtProfs() {
    return api('edt', {}).then(function (res) {
      var pr = (res.profs || []).filter(function (p) { return !p.role || p.role === 'prof'; });
      state.edtProfs = pr.map(function (p) { return p.name; });
      state.edtHor = {};
      pr.forEach(function (p) { if (p.horaire) state.edtHor[p.name] = p.horaire; });
      state.edtList = res.edt || [];
      return res;
    });
  }

  function loadImpEdt(sheets) {
    if (!state.edtProfs) return loadEdtProfs().then(function () { loadImpEdt(sheets); }, function () { state.edtProfs = []; loadImpEdt(sheets); });
    var blocks = sheets.filter(function (s) { return s.rows.some(function (r) { return r && r.join('').trim(); }); }).map(edtBlock);
    if (!blocks.length) throw new Error('Le fichier est vide.');
    // feuilles sans en-tête reconnu (ex. « Aide ») : décochées
    if (blocks.some(function (b) { return b.head >= 0; })) blocks.forEach(function (b) { b.include = b.head >= 0 && (!b.grid || b.cours.length > 0); });
    blocks.forEach(function (b) {
      if (!b.grid) return;
      var m = /value="([^"]*)" selected/.exec(profOptions(b.prof));
      if (m && m[1].indexOf('⚠') < 0) b.prof = m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    });
    state.impEdt = blocks;
    renderImpEdt();
    autoCheckEdt();
  }

  /* ---------- Saisie à la main d'un emploi du temps (depuis une photo, un papier…) ---------- */

  function openSaisieEdt() {
    loadEdtProfs().then(function () {
      var cur = $('msProf').value;
      $('msProf').innerHTML = '<option value="">— Choisir le professeur —</option>' + state.edtProfs.slice().sort(function (a, b) { return a.localeCompare(b); })
        .map(function (n) { return '<option value="' + esc(n) + '"' + (n === cur ? ' selected' : '') + '>' + ((state.edtHor || {})[n] ? '📎 ' : '') + esc(n) + '</option>'; }).join('');
      var cl = ((state.profile && state.profile.classes) || []).map(function (c) { return '<option value="' + esc(c.name) + '">'; }).join('');
      $('msClasses').innerHTML = cl;
      renderSaisieEdt();
    }).catch(function (err) { toast(err.message || err, 'err'); });
  }

  function seancesList() {
    var l = Array.prototype.map.call($('selSeance').options, function (o) { return o.value; }).filter(isSeanceTxt);
    return l.length ? l : ['08:00-09:00', '09:00-10:00', '10:00-11:00', '11:00-12:00', '14:00-15:00', '15:00-16:00', '16:00-17:00', '17:00-18:00'];
  }

  function msClasseOpts(sel) {
    var cls = ((state.profile && state.profile.classes) || []).map(function (c) { return c.name; });
    if (sel && cls.indexOf(sel) < 0) cls.unshift(sel);
    return '<option value="">—</option>' + cls.map(function (c) { return '<option' + (c === sel ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
  }

  function renderSaisieEdt() {
    var p = $('msProf').value, box = $('msGrid');
    if (!p) { box.innerHTML = ''; $('msSave').disabled = true; return; }
    var mine = (state.edtList || []).filter(function (e) { return e.prof === p; });
    var day = state.msDay || 'Lundi';
    var count = function (j) { return mine.filter(function (e) { return e.jour === j; }).length; };
    box.innerHTML = '<div class="chips ms-days">' + JOURS_FR.map(function (j) {
        return '<button type="button" class="chip-btn' + (j === day ? ' sel' : '') + '" data-msday="' + j + '">' + j.slice(0, 3) + '<small data-msn="' + j + '">' + (count(j) || '') + '</small></button>';
      }).join('') + '</div>' +
      JOURS_FR.map(function (j) {
        return '<div class="ms-day' + (j === day ? '' : ' hidden') + '" data-msd="' + j + '"><p class="niv-title">' + j + '</p>' + seancesList().map(function (se) {
          var c = mine.filter(function (e) { return e.jour === j && e.seance === se; })[0];
          return '<div class="ms-row"><span>' + se.replace('-', '<br>') + '</span>' +
            '<select data-j="' + j + '" data-s="' + se + '" aria-label="Classe">' + msClasseOpts(c ? c.classe : '') + '</select>' +
            '<input type="text" class="ms-salle" data-salle placeholder="Salle" aria-label="Salle" value="' + esc(c ? c.salle : '') + '"></div>';
        }).join('') + '</div>';
      }).join('');
    $('msSave').disabled = false;
  }

  function onSaisieSave() {
    var p = $('msProf').value;
    if (!p) return;
    var rows = [];
    Array.prototype.forEach.call(document.querySelectorAll('#msGrid select[data-j]'), function (i) {
      var salle = i.parentNode.querySelector('[data-salle]');
      if (!i.value) { if (salle.value.trim()) salle.classList.add('bad'); return; }
      rows.push({ jour: i.getAttribute('data-j'), seance: i.getAttribute('data-s'), classe: i.value, salle: salle.value.trim().slice(0, 40), prof: p, line: rows.length + 1, el: i });
    });
    document.querySelectorAll('#msGrid .bad').forEach(function (i) { if (!(i.hasAttribute('data-salle') && !i.parentNode.querySelector('select').value)) i.classList.remove('bad'); });
    $('msSave').disabled = true;
    var body = rows.map(function (r) { return { jour: r.jour, seance: r.seance, classe: r.classe, salle: r.salle, prof: r.prof, line: r.line }; });
    if (!body.length) {
      if (!confirm('Grille vide : effacer l\'emploi du temps de ' + p + ' ?')) { $('msSave').disabled = false; return; }
    }
    var send = body.length ? body : [{ jour: '-', seance: '-', classe: '-', prof: p, line: 1 }];
    api('importEdt', { rows: send, mode: 'profs', check: true }).then(function (chk) {
      if (body.length && chk.nbErrors) {
        chk.errors.forEach(function (e) { var r = rows[e.line - 1]; if (r) { r.el.classList.add('bad'); r.el.title = e.message; } });
        var first = rows[chk.errors[0].line - 1];
        if (first) document.querySelector('#msGrid [data-msday="' + first.jour + '"]').click();
        $('msRes').innerHTML = '<p class="imp-err">⚠ ' + chk.nbErrors + ' case(s) en rouge à corriger :</p>' + chk.errors.map(function (e) {
          var r = rows[e.line - 1];
          return '<p class="imp-err small">' + esc(r ? r.jour + ' ' + r.seance : '') + ' — ' + esc(e.message) + '</p>';
        }).join('');
        $('msSave').disabled = false;
        return null;
      }
      return api('importEdt', { rows: send, mode: 'profs', check: false, vider: !body.length }).then(function (res) {
        $('msRes').innerHTML = '<p class="imp-ok">✓ Emploi du temps de ' + esc(p) + ' enregistré : ' + (body.length ? res.imported : 0) + ' cours.</p>';
        toast('✓ ' + p + ' : emploi du temps enregistré', 'ok');
        state.edtAdmin = null; state.edtAll = null;
        return loadEdtProfs().then(function () { $('msSave').disabled = false; impStatus(); refreshProfile(false); });
      });
    }).catch(function (err) { $('msSave').disabled = false; toast(err.network ? 'Connexion nécessaire.' : err.message, 'err', 5000); });
  }

  /* ---------- Le professeur envoie son emploi du temps ---------- */

  function initMyHoraire() {
    var show = role() === 'prof';
    $('myHorCard').classList.toggle('hidden', !show);
    if (!show) return;
    $('myHorStat').textContent = '';
    api('horaireFichier', {}).then(function (res) {
      $('myHorStat').innerHTML = res.none ? '<span class="warn-text">Pas encore envoyé.</span>' : '✅ Envoyé le ' + esc(fmtStamp(res.le)) + ' — <a href="#" id="myHorVoir">voir</a>';
      state.myHor = res.none ? null : res;
    }).catch(function () { /* hors ligne */ });
  }

  function onMyHoraire() {
    var f = this.files && this.files[0], input = this;
    if (!f) return;
    $('myHorStat').textContent = 'Envoi…';
    readCertFile(f).then(function (x) {
      return api('deposerHoraire', { fichier: { type: x.type, name: x.name, data: x.data } });
    }).then(function () {
      toast('✅ Emploi du temps envoyé à la direction', 'ok');
      initMyHoraire();
    }).catch(function (err) {
      $('myHorStat').innerHTML = '<span class="imp-err">' + esc(err.network ? 'Connexion nécessaire.' : err.message) + '</span>';
    }).then(function () { input.value = ''; });
  }

  /** Affiche un fichier (base64) dans la zone fixe au-dessus de la grille de saisie. */
  function showMsFile(type, b64, label) {
    if (state.msPhotoUrl) URL.revokeObjectURL(state.msPhotoUrl);
    var bin = atob(b64), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    state.msPhotoUrl = URL.createObjectURL(new Blob([u], { type: type }));
    $('msPhotoBox').innerHTML = (label ? '<p class="ms-ph-l">' + label + '</p>' : '') + (/pdf/.test(type)
      ? '<iframe src="' + state.msPhotoUrl + '" title="Emploi du temps"></iframe>'
      : '<img src="' + state.msPhotoUrl + '" alt="Emploi du temps">');
  }

  function loadMsHoraire() {
    var p = $('msProf').value;
    $('msPhotoBox').innerHTML = '';
    if (!p) return;
    api('horaireFichier', { prof: p }).then(function (res) {
      if ($('msProf').value !== p) return;
      if (res.none) { $('msPhotoBox').innerHTML = '<p class="muted small">Ce professeur n\'a pas envoyé son emploi du temps.</p>'; return; }
      showMsFile(res.type, res.data, '📎 Envoyé par ' + esc(p) + ' le ' + esc(fmtStamp(res.le)));
    }).catch(function () { /* hors ligne */ });
  }

  function onSaisiePhoto() {
    var f = this.files && this.files[0];
    if (!f) return;
    if (state.msPhotoUrl) URL.revokeObjectURL(state.msPhotoUrl);
    state.msPhotoUrl = URL.createObjectURL(f);
    $('msPhotoBox').innerHTML = /pdf/.test(f.type) ? '<iframe src="' + state.msPhotoUrl + '" title="Emploi du temps"></iframe>'
      : '<img src="' + state.msPhotoUrl + '" alt="Emploi du temps">';
    this.value = '';
  }

  /** La vérification se lance toute seule : il ne reste qu'à appuyer sur « Importer ». */
  function autoCheckEdt() {
    var b = $('impEdtCheck');
    if (b && !b.disabled) b.click();
  }

  function onImpEdtChange(ev) {
    if (ev.target.id === 'impEdtMode') { state.impEdtMode = ev.target.value; $('impEdtGo').disabled = true; $('impEdtRes').innerHTML = ''; return; }
    var blk = ev.target.closest('[data-b]');
    if (!blk || !state.impEdt) return;
    var b = state.impEdt[Number(blk.getAttribute('data-b'))];
    if (ev.target.hasAttribute('data-inc')) b.include = ev.target.checked;
    if (ev.target.hasAttribute('data-gprof')) b.prof = ev.target.value.trim();
    var k = ev.target.getAttribute('data-map');
    if (k) b.map[k] = Number(ev.target.value);
    renderImpEdt();
    autoCheckEdt();
  }

  function onImpEdtClick(ev) {
    var id = ev.target.id;
    if (id !== 'impEdtCheck' && id !== 'impEdtGo') return;
    var rows = allEdtRows(), mode = $('impEdtMode').value, check = id === 'impEdtCheck';
    if (!check && !confirm(mode === 'remplacer' ? 'Effacer TOUT l\'emploi du temps actuel puis importer ?' : mode === 'ajouter' ? 'Ajouter ces cours à l\'emploi du temps ?'
      : 'Importer ? Les autres professeurs ne changent pas.')) return;
    ev.target.disabled = true;
    var payload = rows.map(function (r, i) { return { jour: r.jour, seance: r.seance, classe: r.classe, prof: r.prof, salle: r.salle, line: i + 1 }; });
    api('importEdt', { rows: payload, mode: mode, check: check }).then(function (res) {
      ev.target.disabled = false;
      var out = $('impEdtRes');
      if (check) {
        out.innerHTML = '<p class="' + (res.nbErrors ? 'imp-err' : 'imp-ok') + '">' + (res.nbErrors ? '⚠ ' : '✓ ') + res.valid + ' cours valides' +
          (res.nbErrors ? ', ' + res.nbErrors + ' ligne(s) ignorée(s) :' : '.') + '</p>' +
          res.errors.map(function (e) {
            var r = rows[e.line - 1];
            return '<p class="imp-err">' + esc(r ? r.where : 'ligne ' + e.line) + ' — ' + esc(e.message) + '</p>';
          }).join('');
        $('impEdtGo').disabled = !res.valid;
      } else {
        out.innerHTML = '<p class="imp-ok">✓ ' + res.imported + ' cours importés' + (res.skipped ? ' (' + res.skipped + ' ligne(s) ignorée(s))' : '') + '.</p>';
        $('impEdtGo').disabled = true;
        toast('Emploi du temps importé ✓', 'ok');
        setTimeout(impStatus, 800);
        state.edtAdmin = null; state.edtAll = null;
        refreshProfile(false);
      }
    }).catch(function (err) {
      ev.target.disabled = false;
      toast(err.network ? 'Connexion nécessaire.' : err.message, 'err', 5000);
    });
  }

  /** Modèle en grille : une feuille par professeur (déjà nommée), jours × séances, case = « classe salle ». */
  function onImpEdtModel() {
    var H = function (v) { return { v: v, s: 2 }; }, C = function (v) { return { v: v, s: 3 }; };
    var go = api('edt', {}).catch(function () { return { profs: [], edt: [] }; });
    go.then(function (res) {
      var classes = ((state.profile && state.profile.classes) || []).map(function (c) { return c.name; });
      var seances = Array.prototype.map.call($('selSeance').options, function (o) { return o.value; }).filter(isSeanceTxt);
      if (!seances.length) seances = ['08:00-09:00', '09:00-10:00', '10:00-11:00', '11:00-12:00', '14:00-15:00', '15:00-16:00', '16:00-17:00', '17:00-18:00'];
      var profs = (res.profs || []).filter(function (p) { return !p.role || p.role === 'prof'; });
      var used = {}, sheets = [];
      var sheetName = function (n) {
        var b = String(n).replace(/[\\\/?*\[\]:]/g, ' ').trim().slice(0, 31) || 'Prof', k = b, i = 2;
        while (used[k.toLowerCase()]) k = b.slice(0, 28) + ' ' + i++;
        used[k.toLowerCase()] = true;
        return k;
      };
      var grid = function (name, matiere, fill) {
        var rows = [[H('Professeur : ' + name)], [C((matiere ? 'Matière : ' + matiere + ' — ' : '') + 'Dans chaque case : classe / salle (ex. 2BL-1 / 12)')], [],
          [H('Séance')].concat(JOURS_FR.map(H))];
        seances.forEach(function (se) {
          rows.push([H(se)].concat(JOURS_FR.map(function (j) { return C(fill ? fill(j, se) : ''); })));
        });
        return rows;
      };
      var edt = res.edt || [];
      profs.forEach(function (p) {
        sheets.push({ name: sheetName(p.name), rows: grid(p.name, p.matiere, function (j, se) {
          var c = edt.filter(function (e) { return e.prof === p.name && e.jour === j && e.seance === se; })[0];
          return c ? c.classe + (c.salle ? ' / ' + c.salle : '') : '';
        }), widths: [14, 16, 16, 16, 16, 16, 16], freeze: { row: 4, col: 1 } });
      });
      if (!sheets.length) sheets.push({ name: 'Nom du professeur', rows: grid('Nom du professeur', '', function (j, se) {
        return j === 'Lundi' && se === seances[0] ? (classes[0] || 'TCS-1') + ' / 1' : '';
      }), widths: [14, 16, 16, 16, 16, 16, 16], freeze: { row: 4, col: 1 } });
      sheets.push({ name: 'Aide', rows: [[H('Classes')]].concat(classes.map(function (c) { return [C(c)]; })).concat([[],
        [C('Une feuille = un professeur. Case = classe / salle, ex. « 2BL-1 / 12 » (la barre sépare la classe de la salle). Case vide = pas de cours.')]]), widths: [70] });
      downloadBlob('Modele_emploi_du_temps.xlsx', HodorXLSX.build(sheets), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    });
  }

  function onExpEdt() {
    var btn = $('expEdtBtn');
    btn.disabled = true;
    api('edt', {}).then(function (res) {
      btn.disabled = false;
      var J = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
      var list = (res.edt || []).slice().sort(function (a, b) {
        return a.classe.localeCompare(b.classe) || J.indexOf(a.jour) - J.indexOf(b.jour) || a.seance.localeCompare(b.seance);
      });
      var H = function (v) { return { v: v, s: 2 }; }, C = function (v) { return { v: v == null ? '' : v, s: 3 }; };
      var rows = [['Jour', 'Séance', 'Classe', 'Professeur', 'Salle', 'Matière'].map(H)];
      list.forEach(function (e) { rows.push([C(e.jour), C(e.seance), C(e.classe), C(e.prof), C(e.salle), C(e.matiere)]); });
      downloadBlob('Emploi_du_temps_' + today() + '.xlsx', HodorXLSX.build([
        { name: 'Emploi du temps', rows: rows, widths: [12, 14, 12, 28, 12, 18], freeze: { row: 1, col: 0 } }
      ]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }).catch(function (err) {
      btn.disabled = false;
      toast(err.network ? 'Connexion nécessaire.' : err.message, 'err');
    });
  }

  /* ---------- Liste des professeurs (directeur) ---------- */

  function prHeadKey(h) {
    h = normHead(h);
    if (!h) return '';
    if (/^(nom et prenom|nom complet|nom & prenom|الاسم الكامل)/.test(h)) return 'full';
    if (/^(prenom|الاسم)/.test(h)) return 'prenom';
    if (/^(nom|النسب|name)/.test(h)) return 'nom';
    if (/^(matiere|discipline|المادة)/.test(h)) return 'matiere';
    if (/^(classe|niveau|الأقسام|القسم)/.test(h)) return 'classes';
    if (/^(role|fonction|المهمة)/.test(h)) return 'role';
    if (/^(tel|portable|gsm|mobile|whats|الهاتف|رقم الهاتف)/.test(h)) return 'tel';
    if (/^(e-?mail|courriel|البريد)/.test(h)) return 'email';
    return '';
  }

  function loadImpPr(sheets) {
    var out = [];
    sheets.forEach(function (sh) {
      var rows = sh.rows || [], head = -1, map = {};
      for (var i = 0; i < Math.min(rows.length, 15) && head < 0; i++) {
        var m = {};
        (rows[i] || []).forEach(function (c, j) { var k = prHeadKey(c); if (k && !(k in m)) m[k] = j; });
        if ('nom' in m || 'full' in m) { head = i; map = m; }
      }
      if (head < 0) return;
      rows.slice(head + 1).forEach(function (r) {
        var g = function (k) { return k in map ? String(r[map[k]] == null ? '' : r[map[k]]).trim() : ''; };
        var nom = g('nom'), prenom = g('prenom');
        if (!nom && g('full')) { var w = g('full').split(/\s+/); prenom = w.length > 1 ? w[0] : ''; nom = w.length > 1 ? w.slice(1).join(' ') : w[0]; }
        if (!nom) return;
        out.push({ nom: nom, prenom: prenom, matiere: g('matiere'), classes: g('classes'), role: g('role'), tel: g('tel'), email: g('email') });
      });
    });
    if (!out.length) throw new Error('Aucune ligne reconnue : il faut au moins une colonne « Nom » (voir le modèle Excel).');
    state.impPr = out;
    $('impPrOut').innerHTML = '<button type="button" class="btn-red btn-block imp-clear" data-imp-clear="pr">🗑 Retirer ce fichier (erreur)</button>' + '<p><b>' + out.length + ' personne' + (out.length > 1 ? 's' : '') + '</b> à ajouter :</p>' +
      '<div class="tbl-wrap"><table class="pr-tbl"><thead><tr><th>Nom</th><th>Matière</th><th>Classes</th><th>Rôle</th></tr></thead><tbody>' +
      out.slice(0, 80).map(function (x) {
        return '<tr><td>' + esc((x.prenom ? x.prenom + ' ' : '') + x.nom) + '</td><td>' + esc(x.matiere) + '</td><td>' + esc(x.classes) +
          '</td><td>' + esc(x.role || 'Professeur') + '</td></tr>';
      }).join('') + '</tbody></table></div>' + (out.length > 80 ? '<p class="muted small">… et ' + (out.length - 80) + ' autres.</p>' : '') +
      '<button id="impPrGo" type="button" class="btn-primary btn-block">Créer les ' + out.length + ' comptes</button><div id="impPrRes"></div>';
  }

  function onImpPrClick(ev) {
    var id = ev.target.id;
    if (id === 'impPrPrint') { printPrFiches(); return; }
    if (id === 'impPrXlsx') { prXlsx(); return; }
    if (id !== 'impPrGo' || !state.impPr) return;
    if (!confirm('Créer ' + state.impPr.length + ' comptes avec un code provisoire ?')) return;
    ev.target.disabled = true;
    api('importProfs', { profs: state.impPr }).then(function (res) {
      state.impPrRes = res.ajoutes;
      state.profsData = null;
      $('impPrRes').innerHTML = '<p class="imp-ok">✓ ' + res.ajoutes.length + ' compte(s) créé(s).' +
        (res.ignores.length ? ' Déjà présents (ignorés) : ' + esc(res.ignores.join(', ')) + '.' : '') + '</p>' +
        (res.alertes.length ? '<p class="imp-err">⚠ ' + res.alertes.map(esc).join('<br>⚠ ') + '</p>' : '') +
        (res.ajoutes.length ? '<div class="tbl-wrap"><table class="pr-tbl"><thead><tr><th>Nom</th><th>Code provisoire</th></tr></thead><tbody>' +
          res.ajoutes.map(function (x) { return '<tr><td>' + esc(x.name) + '</td><td><code>' + esc(x.code) + '</code></td></tr>'; }).join('') +
          '</tbody></table></div><div class="export-row"><button id="impPrPrint" type="button" class="btn-primary">🖨 Fiches à découper</button>' +
          '<button id="impPrXlsx" type="button" class="btn-outline">⬇ Excel des codes</button></div>' +
          '<p class="muted small">Donnez à chacun sa fiche en main propre. Ne publiez pas cette liste.</p>' : '');
    }).catch(function (err) {
      ev.target.disabled = false;
      toast(err.network ? 'Connexion nécessaire.' : err.message, 'err', 5000);
    });
  }

  function printPrFiches() {
    var url = location.origin + location.pathname.replace(/[^/]*$/, '');
    $('printArea').innerHTML = '<div class="pr-fiches">' + (state.impPrRes || []).map(function (x) {
      return '<div class="pr-fiche"><p class="pf-h">Hodor · حضور — ثانوية البارودي</p><p class="pf-n">' + esc(x.name) + '</p>' +
        '<p>Code provisoire · الرمز المؤقت : <b class="pf-c">' + esc(x.code) + '</b></p>' +
        '<p class="pf-u">' + esc(url) + '</p><ol><li>Ouvrez le lien dans Chrome · افتح الرابط</li>' +
        '<li>Menu ⋮ → « Ajouter à l\'écran d\'accueil » · أضف التطبيق إلى الشاشة</li>' +
        '<li>Entrez le code, puis choisissez votre code personnel · أدخل الرمز ثم اختر رمزك الشخصي</li></ol></div>';
    }).join('') + '</div>';
    setTimeout(function () { window.print(); }, 50);
  }

  function prXlsx() {
    var H = function (v) { return { v: v, s: 2 }; }, C = function (v) { return { v: v, s: 3 }; };
    var rows = [[H('Nom'), H('Matière'), H('Rôle'), H('Classes'), H('Code provisoire')]].concat((state.impPrRes || []).map(function (x) {
      return [C(x.name), C(x.matiere || ''), C(ROLE_LABEL[x.role] || x.role), C(x.classes.join(', ')), C(x.code)];
    }));
    downloadBlob('Codes_provisoires_' + today() + '.xlsx', HodorXLSX.build([{ name: 'Codes', rows: rows, widths: [28, 18, 18, 26, 18] }]),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  function onImpPrModel() {
    var H = function (v) { return { v: v, s: 2 }; }, C = function (v) { return { v: v, s: 3 }; };
    var rows = [[H('Nom'), H('Prénom'), H('Matière'), H('Classes'), H('Rôle'), H('Téléphone')],
      [C('Benali'), C('Mohamed'), C('Mathématiques'), C('TCS-1, 1BAC-2'), C(''), C('06 00 00 00 01')],
      [C('El Idrissi'), C('Salma'), C('Français'), C('2BAC-1'), C(''), C('')],
      [C('Amrani'), C('Karim'), C(''), C('TCS-1, TCS-2'), C('Surveillant général'), C('')]];
    downloadBlob('Modele_professeurs.xlsx', HodorXLSX.build([{ name: 'Professeurs', rows: rows, widths: [20, 16, 20, 26, 20, 18], freeze: { row: 1, col: 0 } }]),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  function onImpFile(input, loader, out, kind) {
    var f = input.files && input.files[0];
    if (!f) return;
    $(out).innerHTML = '<p class="muted">Lecture de « ' + esc(f.name) + ' »…</p>';
    readTableFile(f, kind).then(loader).catch(function (err) {
      $(out).innerHTML = '<p class="imp-err">⚠ ' + esc(err.message) + '</p>';
    }).then(function () { input.value = ''; });
  }

  function onImpPaste(textId, loader, out, classeId) {
    var t = $(textId).value;
    if (!t.trim()) { toast('Collez d\'abord les cellules.', 'warn'); return; }
    try {
      var name = classeId ? ($(classeId).value.trim() || 'Collé') : 'Collé';
      loader([{ name: name, rows: parseDelimited(t) }]);
    } catch (err) {
      $(out).innerHTML = '<p class="imp-err">⚠ ' + esc(err.message) + '</p>';
    }
  }

  function openImport() {
    $('impElCard').classList.toggle('hidden', role() !== 'directeur');
    $('archCard').classList.toggle('hidden', role() !== 'directeur');
    $('copCard').classList.toggle('hidden', role() !== 'directeur');
    $('sauvCard').classList.toggle('hidden', role() !== 'directeur');
    loadSauv();
    fillEffEl();
    if (!$('copDu').value) { $('copSem').value = defaultSemestre(); copDates(); }
    if (!$('archDate').value) $('archDate').value = schoolYearStart();
    $('archDate').max = today();
    impStatus();
  }

  /** Où en est-on ? une ligne verte (fait) ou orange (à faire) sous chaque étape. */
  /** Bouton rouge : retire le fichier chargé par erreur (rien n'a encore été importé). */
  var IMP_CLR = { el: ['impEl', 'impElOut', 'impElFile', 'impElPaste'], edt: ['impEdt', 'impEdtOut', 'impEdtFile', 'impEdtPaste'],
    pr: ['impPr', 'impPrOut', 'impPrFile', 'impPrPaste'] };
  function onImpClear(ev) {
    var b = ev.target.closest('[data-imp-clear]');
    if (!b) return;
    var k = IMP_CLR[b.getAttribute('data-imp-clear')];
    state[k[0]] = null;
    $(k[1]).innerHTML = '';
    $(k[2]).value = '';
    if ($(k[3])) $(k[3]).value = '';
    toast('Fichier retiré. Rien n\'a été importé : choisissez le bon fichier.', 'ok', 3500);
  }

  /** Directeur : vide entièrement l'emploi du temps (après un mauvais import). */
  function onEdtVider() {
    var t = prompt('Effacer TOUT l\'emploi du temps (tous les professeurs) ?\nLes appels déjà faits restent.\n\nÉcrivez EFFACER pour confirmer :');
    if (t === null) return;
    if (t.trim().toUpperCase() !== 'EFFACER') { toast('Rien n\'a été effacé (il fallait écrire EFFACER).', 'err'); return; }
    $('edtVider').disabled = true;
    api('viderEdt', { confirm: 'EFFACER' }).then(function (res) {
      toast('Emploi du temps effacé ✓ (' + res.cours + ' cours)', 'ok', 4000);
      state.edtAdmin = null; state.edtAll = null; state.edtData = null;
      impStatus();
      refreshProfile(false);
    }).catch(function (err) { toast(err.network ? 'Connexion nécessaire.' : err.message, 'err', 5000); })
      .finally(function () { $('edtVider').disabled = false; });
  }

  function impStatus() {
    var set = function (id, n, txt, vide) {
      $(id).className = 'imp-stat ' + (n ? 'done' : 'todo');
      $(id).textContent = n ? '✓ ' + txt : '○ ' + vide;
    };
    var cls = (state.profile && state.profile.classes) || [];
    fillExpFiltres();
    var nbE = cls.reduce(function (t, c) { return t + (c.students || []).length; }, 0);
    set('impElStat', nbE, cls.length + ' classe(s) · ' + nbE + ' élèves dans Hodor', 'À faire : aucune liste d\'élèves');
    api('edt', {}).then(function (res) {
      var np = (res.profs || []).filter(function (p) { return !p.role || p.role === 'prof'; }).length, nc = (res.edt || []).length;
      set('impPrStat', np, np + ' professeur(s) dans Hodor', 'À faire : aucun professeur');
      set('impEdtStat', nc, nc + ' cours dans l\'emploi du temps', 'À faire : emploi du temps vide');
    }).catch(function () { /* hors ligne : pas d'état */ });
  }

  /* ---------- Sauvegarde automatique ---------- */

  function renderSauv(r) {
    $('sauvStat').innerHTML = (r.actif ? '<span class="imp-stat done">✅ Activée : chaque dimanche vers 20 h</span>'
      : '<span class="imp-stat todo">⚠ Pas encore activée</span>') +
      '<br>Dernière copie : <b>' + (r.derniere ? esc(fmtStamp(r.derniere)) : 'aucune') + '</b>' +
      (r.dossier ? ' · <a href="' + esc(r.dossier) + '" target="_blank" rel="noopener">ouvrir le dossier</a>' : '');
    $('sauvActiver').classList.toggle('hidden', !!r.actif);
  }

  function loadSauv(opts) {
    if (role() !== 'directeur') return;
    var b = opts ? (opts.activer ? $('sauvActiver') : $('sauvMaint')) : null;
    if (b) { b.disabled = true; $('sauvStat').innerHTML = '<span class="muted">Copie en cours…</span>'; }
    api('sauvegarde', opts || {}).then(function (r) {
      renderSauv(r);
      if (r.faite) toast('💾 Sauvegarde faite', 'ok');
    }).catch(function (err) {
      $('sauvStat').innerHTML = '<span class="imp-err">' + esc(err.network ? 'Connexion nécessaire.' : err.message) + '</span>' +
        (/autoris|permission/i.test(err.message) ? '<br><span class="small">Dans l\'éditeur Apps Script, choisissez la fonction <b>activerSauvegarde</b> puis ▶ Exécuter, et acceptez.</span>' : '');
    }).then(function () { if (b) b.disabled = false; });
  }

  /* ---------- Effacer la liste d'une classe ---------- */

  function fillEffEl() {
    var sel = $('effElClasse'), cur = sel.value;
    sel.innerHTML = '<option value="">—</option>' + ((state.profile && state.profile.classes) || []).map(function (c) {
      return '<option value="' + esc(c.name) + '"' + (c.name === cur ? ' selected' : '') + '>' + esc(c.name) + ' (' + c.students.length + ')</option>';
    }).join('');
  }

  function onEffacerClasse() {
    var c = $('effElClasse').value;
    if (!c) { toast('Choisissez la classe.', 'warn'); return; }
    if ($('effElConfirm').value.trim().toUpperCase() !== c.toUpperCase()) { toast('Retapez exactement le nom de la classe : ' + c, 'warn'); return; }
    if (!confirm('Effacer la liste des élèves de ' + c + ' ?')) return;
    api('effacerClasse', { classe: c, confirm: c }).then(function (res) {
      $('effElConfirm').value = '';
      toast('Liste ' + c + ' effacée (' + res.eleves + ' élèves)', 'ok');
      return refreshProfile();
    }).then(function () { fillEffEl(); impStatus(); })
      .catch(function (err) { toast(err.network ? 'Pas de connexion.' : err.message, 'err'); });
  }

  /* ---------- Copie du semestre (sans effacer) ---------- */

  /** S1 : 1er septembre → 31 janvier ; S2 : 1er février → 30 juin (dates modifiables). */
  function copDates() {
    var y = Number(schoolYearStart().slice(0, 4)), s2 = $('copSem').value === 'S2';
    var du = s2 ? (y + 1) + '-02-01' : y + '-09-01', au = s2 ? (y + 1) + '-06-30' : (y + 1) + '-01-31';
    $('copDu').value = du;
    $('copAu').value = au > today() ? today() : au;
  }

  function onCopieSemestre() {
    var out = $('copOut'), btn = $('copBtn'), sem = $('copSem').value;
    if (!$('copDu').value || !$('copAu').value) { toast('Choisissez les dates.', 'warn'); return; }
    btn.disabled = true;
    out.innerHTML = '<p class="muted">Copie en cours…</p>';
    api('copieSemestre', { semestre: sem, du: $('copDu').value, au: $('copAu').value }).then(function (res) {
      out.innerHTML = '<p class="imp-ok">✓ Copie faite : ' + res.total + ' lignes (rien n\'a été effacé).</p><table class="imp-prev">' +
        Object.keys(res.counts).map(function (k) { return '<tr><td>' + esc(k) + '</td><td>' + res.counts[k] + '</td></tr>'; }).join('') +
        '</table><p><a href="' + esc(res.url) + '" target="_blank" rel="noopener">Ouvrir « ' + esc(res.name) + ' »</a></p>';
      toast('Copie du semestre faite ✓', 'ok');
    }).catch(function (err) {
      out.innerHTML = '<p class="imp-err">⚠ ' + esc(err.network ? 'Connexion nécessaire.' : err.message) + '</p>';
    }).then(function () { btn.disabled = false; });
  }

  /* ---------- Archive ---------- */

  function onArchiver() {
    var avant = $('archDate').value, out = $('archOut');
    if (!avant) { toast('Choisissez la date.', 'warn'); return; }
    if ($('archConfirm').value.trim().toUpperCase() !== 'ARCHIVER') { toast('Tapez ARCHIVER pour confirmer.', 'warn'); return; }
    if (!confirm('Déplacer toutes les données d\'avant le ' + fmtDate(avant) + ' dans un fichier d\'archive ?')) return;
    var btn = $('archBtn');
    btn.disabled = true;
    out.innerHTML = '<p class="muted">Archivage en cours…</p>';
    api('archiver', { avant: avant, confirm: 'ARCHIVER' }).then(function (res) {
      btn.disabled = false;
      $('archConfirm').value = '';
      if (!res.total) { out.innerHTML = '<p class="muted">Rien à archiver avant le ' + esc(fmtDate(avant)) + '.</p>'; return; }
      out.innerHTML = '<p class="imp-ok">✓ ' + res.total + ' lignes archivées.</p><table class="imp-prev">' +
        Object.keys(res.counts).map(function (k) { return '<tr><td>' + esc(k) + '</td><td>' + res.counts[k] + '</td></tr>'; }).join('') +
        '</table><p><a href="' + esc(res.url) + '" target="_blank" rel="noopener">Ouvrir « ' + esc(res.name) + ' »</a></p>';
      toast('Année archivée ✓', 'ok');
    }).catch(function (err) {
      btn.disabled = false;
      out.innerHTML = '<p class="imp-err">⚠ ' + esc(err.network ? 'Connexion nécessaire.' : err.message) + '</p>';
    });
  }

  /* ================================================================ */
  /* Notes des contrôles continus (CC1, CC2)                          */
  /* ================================================================ */

  function defaultSemestre() {
    var m = Number(today().slice(5, 7));
    return m >= 2 && m < 9 ? 'S2' : 'S1';
  }

  function noteOk(v) {
    if (v === '') return true;
    var x = Number(String(v).replace(',', '.'));
    return x >= 0 && x <= 20;
  }

  function openNotes() {
    classOptions($('nClasse'));
    if (!state.notesInit) { $('nSem').value = defaultSemestre(); state.notesInit = true; }
    var mine = state.profile && state.profile.matiere;
    $('nMatWrap').classList.toggle('hidden', !!mine);
    if (!mine && !$('nMatiere').options.length) {
      $('nMatiere').innerHTML = '<option value="">— Matière —</option>' + matiereNames().map(function (m) {
        return '<option>' + esc(m) + '</option>';
      }).join('');
    }
    loadNotes();
  }

  function notesMatiere() { return (state.profile && state.profile.matiere) || $('nMatiere').value; }

  function loadNotes() {
    var classe = $('nClasse').value, out = $('nOut');
    if (!classe) { out.innerHTML = '<p class="muted">Aucune classe.</p>'; return; }
    if (state.notesDirty && state.notes && !confirm('Les notes saisies ne sont pas enregistrées. Continuer sans enregistrer ?')) {
      $('nClasse').value = state.notes.classe; $('nSem').value = state.notes.semestre;
      return;
    }
    var mat = notesMatiere();
    $('nInfo').textContent = '';
    if (!mat) { out.innerHTML = '<p class="muted">Choisissez la matière.</p>'; return; }
    out.innerHTML = '<p class="muted">Chargement…</p>';
    api('notesClasse', { classe: classe, semestre: $('nSem').value, matiere: mat }).then(function (res) {
      state.notes = res;
      state.notesDirty = false;
      var by = {}, saved = '';
      res.notes.filter(function (x) { return x.matiere === mat; }).forEach(function (x) { by[x.n] = x; if (x.savedAt > saved) saved = x.savedAt; });
      $('nInfo').textContent = mat + ' · ' + res.annee + ' · ' + (saved ? 'remises le ' + saved : 'pas encore remises');
      out.innerHTML = '<div class="table-wrap"><table class="table nt-table"><tr><th>N°</th><th>Élève</th><th>CC1</th><th>CC2</th></tr>' +
        res.students.map(function (s) {
          var x = by[s.n] || {};
          return '<tr><td class="n">' + s.n + '</td><td>' + esc(s.name) + '</td>' +
            '<td><input inputmode="decimal" data-n="' + s.n + '" data-cc="cc1" value="' + esc(x.cc1 || '') + '" aria-label="CC1 ' + esc(s.name) + '"></td>' +
            '<td><input inputmode="decimal" data-n="' + s.n + '" data-cc="cc2" value="' + esc(x.cc2 || '') + '" aria-label="CC2 ' + esc(s.name) + '"></td></tr>';
        }).join('') + '</table></div>';
    }).catch(function (err) { dirError(out, err); });
  }

  function onNoteInput(ev) {
    var i = ev.target;
    if (!i.hasAttribute('data-cc')) return;
    state.notesDirty = true;
    i.classList.toggle('bad', !noteOk(i.value.trim()));
  }

  function collectNotes() {
    var by = {}, bad = 0;
    document.querySelectorAll('#nOut input[data-cc]').forEach(function (i) {
      var v = i.value.trim().replace(',', '.'), n = i.getAttribute('data-n');
      if (!noteOk(v)) bad++;
      (by[n] = by[n] || { n: Number(n), cc1: '', cc2: '' })[i.getAttribute('data-cc')] = v;
    });
    return { notes: Object.keys(by).map(function (k) { return by[k]; }), bad: bad };
  }

  function onNotesSave() {
    var c = collectNotes();
    if (c.bad) { toast(c.bad + ' note(s) invalide(s) : entre 0 et 20.', 'err'); return; }
    var btn = $('nSave');
    btn.disabled = true;
    api('saveNotes', { classe: $('nClasse').value, semestre: $('nSem').value, matiere: notesMatiere(), notes: c.notes }).then(function (res) {
      btn.disabled = false;
      state.notesDirty = false;
      $('nInfo').textContent = res.matiere + ' · remises le ' + res.savedAt;
      toast(res.saved + ' élève(s) : notes remises ✓', 'ok');
    }).catch(function (err) {
      btn.disabled = false;
      toast(err.network ? 'Connexion nécessaire pour remettre les notes.' : err.message, 'err', 4000);
    });
  }

  function onNotesExcel() {
    var c = collectNotes(), res = state.notes;
    if (!res) return;
    var by = {};
    c.notes.forEach(function (x) { by[x.n] = x; });
    var H = function (v) { return { v: v, s: 2 }; };
    var rows = [[{ v: (CFG.SCHOOL_FR || 'Lycée Al Baroudi') + ' — Notes ' + res.classe, s: 1 }],
      [{ v: notesMatiere() + ' · ' + (res.semestre === 'S1' ? 'Semestre 1' : 'Semestre 2') + ' · ' + res.annee + ' · ' + (state.profile.name || ''), s: 8 }], [],
      [H('N°'), H('Nom et prénom'), H('Code Massar'), H('CC1'), H('CC2')]];
    res.students.forEach(function (s) {
      var x = by[s.n] || {};
      rows.push([{ v: s.n, s: 6 }, { v: s.name, s: 3 }, { v: s.massar || '', s: 3 }, { v: numOr(x.cc1), s: 6 }, { v: numOr(x.cc2), s: 6 }]);
    });
    downloadBlob('Notes_' + res.classe + '_' + res.semestre + '.xlsx', HodorXLSX.build([
      { name: res.classe.slice(0, 31), rows: rows, widths: [6, 32, 16, 8, 8], merges: ['A1:E1', 'A2:E2'], freeze: { row: 4, col: 0 } }
    ]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  function numOr(v) { return v === '' || v == null ? '' : (isNaN(Number(v)) ? v : Number(v)); }

  /* ---------- Suivi des notes (personnel) ---------- */

  function ntStatus(m, eff) {
    if (!m.cc1 && !m.cc2) return 'no';
    return m.cc1 >= eff && m.cc2 >= eff ? 'ok' : 'part';
  }

  function openNotesSuivi() {
    classOptions($('ntClasse'), true);
    if (!state.ntInit) { $('ntSem').value = defaultSemestre(); state.ntInit = true; }
    loadNotesSuivi();
  }

  function loadNotesSuivi() {
    var out = $('ntOut');
    $('ntDetail').innerHTML = '';
    out.innerHTML = '<p class="muted">Chargement…</p>';
    api('notesSuivi', { semestre: $('ntSem').value, classe: $('ntClasse').value }).then(function (res) {
      state.ntSuivi = res;
      if (!res.classes.length) { out.innerHTML = '<p class="muted">Aucune classe.</p>'; return; }
      out.innerHTML = res.classes.map(function (c) {
        var ok = c.matieres.filter(function (m) { return ntStatus(m, c.effectif) === 'ok'; }).length;
        return '<div class="nt-class" data-cl="' + esc(c.classe) + '"><h4>' + esc(c.classe) +
          ' <small>' + c.effectif + ' élèves · ' + ok + '/' + c.matieres.length + ' complètes</small></h4>' +
          (c.matieres.length ? c.matieres.map(function (m) {
            return '<span class="nt-chip ' + ntStatus(m, c.effectif) + '">' + esc(m.matiere) +
              ' <small>' + (m.prof ? '· ' + esc(m.prof) + ' ' : '') + '· CC1 ' + m.cc1 + '/' + c.effectif + ' · CC2 ' + m.cc2 + '/' + c.effectif + '</small></span>';
          }).join('') : '<span class="muted small">Aucune matière (emploi du temps vide).</span>') + '</div>';
      }).join('');
    }).catch(function (err) { dirError(out, err); });
  }

  function onNtClick(ev) {
    var card = ev.target.closest('.nt-class');
    if (!card) return;
    var classe = card.getAttribute('data-cl'), box = $('ntDetail');
    document.querySelectorAll('.nt-class').forEach(function (x) { x.classList.toggle('sel', x === card); });
    box.innerHTML = '<p class="muted">Chargement…</p>';
    api('notesClasse', { classe: classe, semestre: $('ntSem').value }).then(function (res) {
      state.ntClasse = res;
      var mats = notesMatieres(res.notes, classe);
      var by = notesIndex(res.notes);
      box.innerHTML = '<h3>' + esc(classe) + ' · ' + (res.semestre === 'S1' ? 'Semestre 1' : 'Semestre 2') + '</h3>' +
        '<div class="export-row"><button id="ntClassXlsx" type="button" class="btn-outline">Excel · ' + esc(classe) + '</button>' +
        '<button id="ntClassPrint" type="button" class="btn-primary">🖨 Imprimer pour signature</button></div>' +
        (mats.length ? '<div class="nt-grid table-wrap"><table class="table"><tr><th class="l" rowspan="2">N°</th><th class="l" rowspan="2">Élève</th>' +
          mats.map(function (m) { return '<th colspan="2">' + esc(m) + '</th>'; }).join('') + '</tr><tr>' +
          mats.map(function () { return '<th>CC1</th><th>CC2</th>'; }).join('') + '</tr>' +
          res.students.map(function (s) {
            return '<tr><td class="l">' + s.n + '</td><td class="l">' + esc(s.name) + '</td>' + mats.map(function (m) {
              var x = by[m + '|' + s.n] || {};
              return '<td>' + esc(x.cc1 || '') + '</td><td>' + esc(x.cc2 || '') + '</td>';
            }).join('') + '</tr>';
          }).join('') + '</table></div>' : '<p class="muted">Aucune note remise pour cette classe.</p>');
      box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }).catch(function (err) { dirError(box, err); });
  }

  function notesMatieres(notes, classe) {
    var seen = {}, out = [];
    var c = state.ntSuivi && state.ntSuivi.classes.filter(function (x) { return x.classe === classe; })[0];
    (c ? c.matieres.map(function (m) { return m.matiere; }) : []).concat(notes.map(function (x) { return x.matiere; }))
      .forEach(function (m) { if (m && !seen[m]) { seen[m] = true; out.push(m); } });
    return out.sort();
  }

  function notesIndex(notes) {
    var by = {};
    notes.forEach(function (x) { by[x.matiere + '|' + x.n] = x; });
    return by;
  }

  function fmtStamp(t) { return /^\d{4}-\d{2}-\d{2}/.test(t || '') ? fmtDate(t.slice(0, 10)) + ' ' + t.slice(11, 16) : (t || ''); }

  /** Par matière : professeur et date de remise (d'après les notes enregistrées). */
  function notesRemise(notes) {
    var r = {};
    notes.forEach(function (x) {
      var m = r[x.matiere] = r[x.matiere] || { prof: x.prof, savedAt: '' };
      if (x.savedAt > m.savedAt) { m.savedAt = x.savedAt; m.prof = x.prof; }
    });
    return r;
  }

  /** Relevé imprimable (A4 paysage) : notes de la classe et, par matière, professeur, date de remise et case de signature. */
  /* ---------- Feuille au modèle Massar ---------- */

  var NIVEAUX_AR = [
    [/^TCS/, 'الجذع المشترك العلمي'], [/^TCL/, 'الجذع المشترك للآداب والعلوم الإنسانية'], [/^TCT/, 'الجذع المشترك التكنولوجي'],
    [/^TC/, 'الجذع المشترك'],
    [/^1BACSE/, 'الأولى باكالوريا علوم اقتصادية وتدبير'], [/^1BACSH/, 'الأولى باكالوريا آداب وعلوم إنسانية - علوم إنسانية'],
    [/^1BACL/, 'الأولى باكالوريا آداب وعلوم إنسانية - آداب'], [/^1BACSM/, 'الأولى باكالوريا علوم رياضية'],
    [/^1BACSEXP|^1BACSX|^1BACS\b/, 'الأولى باكالوريا علوم تجريبية'], [/^1BAC/, 'الأولى باكالوريا'],
    [/^2BACSH/, 'الثانية باكالوريا علوم إنسانية'], [/^2BACL/, 'الثانية باكالوريا آداب'], [/^2BACPC/, 'الثانية باكالوريا علوم فيزيائية'],
    [/^2BACSVT/, 'الثانية باكالوريا علوم الحياة والأرض'], [/^2BACSM/, 'الثانية باكالوريا علوم رياضية'],
    [/^2BACSE|^2BACSG/, 'الثانية باكالوريا علوم اقتصادية وتدبير'], [/^2BAC/, 'الثانية باكالوريا']
  ];
  var MATIERES_AR = [
    [/espagnol/i, 'اللغة الإسبانية'], [/fran/i, 'اللغة الفرنسية'], [/anglais/i, 'اللغة الإنجليزية'], [/allemand/i, 'اللغة الألمانية'],
    [/italien/i, 'اللغة الإيطالية'], [/arabe/i, 'اللغة العربية'], [/islam/i, 'التربية الإسلامية'], [/philo/i, 'الفلسفة'],
    [/hist|g[ée]o/i, 'الاجتماعيات'], [/math/i, 'الرياضيات'], [/physi|chimi/i, 'الفيزياء والكيمياء'], [/svt|vie et de la terre|biolog/i, 'علوم الحياة والأرض'],
    [/sport|eps|physique et sport/i, 'التربية البدنية'], [/informat/i, 'المعلوميات'], [/[ée]conom/i, 'الاقتصاد العام والإحصاء'], [/traduc/i, 'الترجمة']
  ];
  function niveauAr(c) { var u = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); var m = NIVEAUX_AR.filter(function (x) { return x[0].test(u); })[0]; return m ? m[1] : ''; }
  function matiereAr(m) { if (AR_RE.test(m || '')) return m; var x = MATIERES_AR.filter(function (k) { return k[0].test(m || ''); })[0]; return x ? x[1] : (m || ''); }
  var CTL_AR = { cc1: 'الفرض الأول', cc2: 'الفرض الثاني', '': '' };

  /** Données de la feuille Massar pour la classe affichée dans l'onglet Notes. */
  function massarData() {
    var res = state.notes;
    if (!res) return null;
    var mat = notesMatiere(), ctl = $('nCtl').value, by = {};
    // notes saisies à l'écran (même non encore remises)
    document.querySelectorAll('#nOut input[data-cc]').forEach(function (i) {
      if (i.getAttribute('data-cc') === ctl) by[i.getAttribute('data-n')] = i.value.trim().replace('.', ',');
    });
    var y = String(res.annee || CFG.YEAR || '').replace('-', '/');
    return {
      annee: y, classe: res.classe, niveau: niveauAr(res.classe), sem: res.semestre === 'S2' ? 'الدورة الثانية' : 'الدورة الأولى',
      matiere: matiereAr(mat), controle: CTL_AR[ctl] || '', prof: (state.profile && state.profile.name) || '',
      rows: res.students.map(function (st) { return { code: st.massar || '', nom: st.ar || st.name, note: ctl ? (by[st.n] || '') : '' }; })
    };
  }

  function printMassar() {
    var d = massarData();
    if (!d) { toast('Choisissez d\'abord la classe.', 'warn'); return; }
    var kv = function (k, v) { return '<p><span>' + k + ' :</span> <b>' + esc(v) + '</b></p>'; };
    $('printArea').innerHTML = '<div class="msr" dir="rtl">' +
      '<div class="msr-head"><div>' + kv('الأكاديمية', CFG.ACADEMIE_AR || '') + kv('المديرية', CFG.DIRECTION_AR || '') + kv('المؤسسة', CFG.ETAB_AR || CFG.SCHOOL_AR || '') + '</div>' +
      '<div class="msr-t"><h1>مطبوع نقط المراقبة المستمرة</h1>' + kv('السنة الدراسية', d.annee) + '</div>' +
      '<div>' + kv('المستوى', d.niveau) + kv('القسم', d.classe) + kv('الدورة', d.sem) + kv('المادة', d.matiere) + kv('المراقبة المستمرة', d.controle) + '</div></div>' +
      '<table class="msr-tab"><thead><tr><th>رقم التلميذ</th><th>اسم التلميذ</th><th>النقطة</th></tr></thead><tbody>' +
      d.rows.map(function (r) { return '<tr><td class="c">' + esc(r.code) + '</td><td>' + esc(r.nom) + '</td><td class="nt">' + esc(r.note) + '</td></tr>'; }).join('') +
      '</tbody></table><div class="msr-sig"><p>اسم الأستاذ : <b>' + esc(d.prof) + '</b></p><p>التوقيع :</p></div></div>';
    setTimeout(function () { window.print(); }, 50);
  }

  function massarXlsx() {
    var d = massarData();
    if (!d) { toast('Choisissez d\'abord la classe.', 'warn'); return; }
    var H = function (v) { return { v: v, s: 2 }; }, C = function (v) { return { v: v, s: 3 }; };
    var rows = [
      ['الأكاديمية : ' + (CFG.ACADEMIE_AR || ''), '', 'المستوى : ' + d.niveau],
      ['المديرية : ' + (CFG.DIRECTION_AR || ''), 'مطبوع نقط المراقبة المستمرة', 'القسم : ' + d.classe],
      ['المؤسسة : ' + (CFG.ETAB_AR || ''), 'السنة الدراسية : ' + d.annee, 'الدورة : ' + d.sem],
      ['', '', 'المادة : ' + d.matiere], ['', '', 'المراقبة المستمرة : ' + d.controle], [],
      [H('رقم التلميذ'), H('اسم التلميذ'), H('النقطة')]
    ].concat(d.rows.map(function (r) {
      var n = Number(String(r.note).replace(',', '.'));
      return [C(r.code), C(r.nom), C(r.note === '' || isNaN(n) ? r.note : n)];
    })).concat([[], ['اسم الأستاذ : ' + d.prof, '', 'التوقيع :']]);
    downloadBlob('FeuilleSaisieNotes_' + d.classe + '_' + ($('nCtl').value || 'vide').toUpperCase() + '.xlsx',
      HodorXLSX.build([{ name: d.classe, rows: rows, widths: [34, 40, 30], rtl: true, freeze: { row: 7, col: 0 } }]),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  function printNotes() {
    var res = state.ntClasse;
    if (!res) return;
    var mats = notesMatieres(res.notes, res.classe), by = notesIndex(res.notes), rem = notesRemise(res.notes);
    var sem = res.semestre === 'S1' ? 'Semestre 1' : 'Semestre 2';
    var html = '<div class="rel"><div class="rel-head"><div><b>' + esc(CFG.SCHOOL_FR || 'Lycée Al Baroudi') + '</b><br>Relevé des notes des contrôles continus</div>' +
      '<div class="rel-t">Classe ' + esc(res.classe) + '<br><span>' + sem + ' · ' + esc(res.annee) + '</span></div></div>' +
      '<table class="rel-tab"><thead><tr><th rowspan="2">N°</th><th rowspan="2" class="l">Nom et prénom</th><th rowspan="2">Code Massar</th>' +
      mats.map(function (m) { return '<th colspan="2">' + esc(m) + '</th>'; }).join('') + '</tr><tr>' +
      mats.map(function () { return '<th>CC1</th><th>CC2</th>'; }).join('') + '</tr></thead><tbody>' +
      res.students.map(function (st) {
        return '<tr><td>' + st.n + '</td><td class="l">' + esc(st.name) + '</td><td>' + esc(st.massar || '') + '</td>' + mats.map(function (m) {
          var x = by[m + '|' + st.n] || {};
          return '<td>' + esc(x.cc1 || '') + '</td><td>' + esc(x.cc2 || '') + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table>' +
      '<table class="rel-sig"><tr><th>Matière</th><th>Professeur</th><th>Remis dans Hodor le</th><th>Signature du professeur</th></tr>' +
      mats.map(function (m) {
        var r = rem[m] || {};
        return '<tr><td>' + esc(m) + '</td><td>' + esc(r.prof || '') + '</td><td>' + esc(r.savedAt ? fmtStamp(r.savedAt) : 'non remis') + '</td><td class="sig"></td></tr>';
      }).join('') + '</table>' +
      '<p class="rel-foot">Visa de la surveillance générale : ____________________ &nbsp;&nbsp; Le directeur : ____________________ &nbsp;&nbsp; Imprimé le ' + esc(fmtDate(today())) + '</p></div>';
    $('printArea').innerHTML = html;
    setTimeout(function () { window.print(); }, 50);
  }

  /* ---------- Professeur : dicter les notes au micro (reconnaissance vocale du téléphone) ---------- */

  var NB_FR = { 'zéro': 0, zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11,
    douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, 'dix-sept': 17, 'dix-huit': 18, 'dix-neuf': 19, vingt: 20 };
  var NB_AR = { 'صفر': 0, 'واحد': 1, 'اثنان': 2, 'اثنين': 2, 'جوج': 2, 'ثلاثة': 3, 'ثلاث': 3, 'أربعة': 4, 'اربعة': 4, 'خمسة': 5, 'ستة': 6, 'سبعة': 7,
    'ثمانية': 8, 'تسعة': 9, 'عشرة': 10, 'أحد عشر': 11, 'اثنا عشر': 12, 'ثلاثة عشر': 13, 'أربعة عشر': 14, 'خمسة عشر': 15, 'ستة عشر': 16,
    'سبعة عشر': 17, 'ثمانية عشر': 18, 'تسعة عشر': 19, 'عشرين': 20, 'عشرون': 20 };

  /** « quatorze et demi » → « 14,5 » ; « 12 virgule 25 » → « 12,25 » ; renvoie '' si aucune note. */
  function noteDite(t) {
    t = ' ' + String(t || '').toLowerCase().replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); }) + ' ';
    Object.keys(NB_AR).sort(function (a, b) { return b.length - a.length; }).forEach(function (w) { t = t.split(w).join(' ' + NB_AR[w] + ' '); });
    t = t.replace(/dix[ -](sept|huit|neuf)/g, function (x) { return ' ' + NB_FR[x.replace(' ', '-')] + ' '; });
    // « vingt-cinq », « vingt et un » : plus de 20, ce n'est pas une note
    t = t.replace(/vingt[ -](et[ -])?(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf)\b/g, function (x, e, u) { return ' ' + (20 + NB_FR[u]) + ' '; });
    if (/\b(trente|quarante|cinquante|soixante|cent)\b/.test(t)) return '';
    t = t.replace(/[a-zéè]+/g, function (w) { return w in NB_FR ? String(NB_FR[w]) : w; });
    t = t.replace(/\s*(et demi|و نص|ونص|و نصف|ونصف)/g, ',5').replace(/\s*(et quart|و ربع|وربع)/g, ',25')
      .replace(/\s*(virgule|point|فاصلة)\s*/g, ',');
    var m = /(\d{1,2})(?:\s*[,.]\s*(\d{1,2}))?/.exec(t);
    if (!m) return '';
    var v = m[1] + (m[2] ? ',' + m[2] : '');
    return noteOk(v) ? v : '';
  }

  function micInputs() {
    return Array.prototype.slice.call(document.querySelectorAll('#nOut input[data-cc="' + $('nMicCc').value + '"]'));
  }

  function micShow(msg) {
    var l = micInputs(), i = l[state.mic.i];
    document.querySelectorAll('#nOut tr.nt-cur').forEach(function (tr) { tr.classList.remove('nt-cur'); });
    if (!i) { stopMic('✅ Fin de la liste. Vérifiez puis « Enregistrer et remettre ».'); return; }
    var tr = i.closest('tr');
    tr.classList.add('nt-cur');
    if (tr.scrollIntoView) tr.scrollIntoView({ block: 'center', behavior: 'smooth' });
    $('nMicBox').innerHTML = '<div class="nt-mic-on"><span class="nt-dot"></span> ' + $('nMicCc').value.toUpperCase() + ' · N° ' + esc(i.getAttribute('data-n')) +
      ' · <b>' + esc(tr.children[1].textContent) + '</b></div>' + (msg ? '<div class="small">' + msg + '</div>' : '<div class="small muted">Dites la note…</div>');
  }

  function onMicResult(text) {
    var t = String(text || '').toLowerCase().trim(), l = micInputs();
    if (!t) return;
    if (/\b(stop|arr[eê]te|termin[ée]|fin)\b|توقف|انتهى/.test(t)) { stopMic('⏹ Dictée arrêtée.'); return; }
    if (/\b(suivant|passe|absent)\b|التالي|غائب/.test(t)) { state.mic.i++; micShow('⏭ ' + esc(text)); return; }
    if (/\b(pr[ée]c[ée]dent|retour|arri[eè]re)\b|السابق|رجوع/.test(t)) { state.mic.i = Math.max(0, state.mic.i - 1); micShow('⏮'); return; }
    var j = /(?:num[ée]ro|n°|élève|eleve|رقم)\s*(\d{1,3})/.exec(t.replace(/[a-zéè]+/g, function (w) { return w in NB_FR ? String(NB_FR[w]) : w; }));
    if (j) {
      var k = l.map(function (x) { return x.getAttribute('data-n'); }).indexOf(j[1]);
      if (k >= 0) { state.mic.i = k; micShow('➡ N° ' + j[1]); } else micShow('N° ' + esc(j[1]) + ' introuvable.');
      return;
    }
    var v = noteDite(t), inp = l[state.mic.i];
    if (!v || !inp) { micShow('❓ « ' + esc(text) + ' » : je n\'ai pas compris la note. Répétez.'); return; }
    inp.value = v;
    inp.classList.remove('bad');
    inp.classList.add('nt-new');
    state.notesDirty = true;
    if (navigator.vibrate) navigator.vibrate(20);
    state.mic.i++;
    micShow('✔ ' + esc(v) + ' écrit.');
  }

  function startMic() {
    var SR = self.SpeechRecognition || self.webkitSpeechRecognition;
    if (!SR) { toast('Ce téléphone ou ce navigateur ne permet pas la dictée : utilisez Chrome sur Android.', 'err', 6000); return; }
    if (!state.notes || !micInputs().length) { toast('Choisissez d\'abord la classe.', 'err'); return; }
    var l = micInputs(), first = l.map(function (x) { return x.value.trim(); }).indexOf('');
    state.mic = { i: first >= 0 ? first : 0, on: true };
    var rec = new SR();
    rec.lang = $('nMicLang').value;
    rec.continuous = true;
    rec.interimResults = false;
    rec.maxAlternatives = 3;
    rec.onresult = function (e) {
      for (var r = e.resultIndex; r < e.results.length; r++) {
        if (!e.results[r].isFinal) continue;
        // la première alternative qui contient une note ou un mot connu
        var alts = Array.prototype.slice.call(e.results[r]).map(function (a) { return a.transcript; });
        onMicResult(alts.filter(function (a) { return noteDite(a) || /suivant|stop|num|التالي|رقم/i.test(a); })[0] || alts[0]);
      }
    };
    rec.onerror = function (e) {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') stopMic('🎤 Micro refusé : autorisez le micro pour Hodor dans le navigateur.');
    };
    // Chrome coupe l'écoute après un silence : on relance tant que la dictée est active
    rec.onend = function () { if (state.mic && state.mic.on) { try { rec.start(); } catch (e) { /* déjà relancée */ } } };
    state.micRec = rec;
    try { rec.start(); } catch (e) { toast(e.message, 'err'); return; }
    $('nMic').textContent = '⏹ Arrêter la dictée';
    $('nMic').classList.add('on');
    $('nMicBox').classList.remove('hidden');
    micShow('');
  }

  function stopMic(msg) {
    if (state.mic) state.mic.on = false;
    if (state.micRec) { try { state.micRec.stop(); } catch (e) { /* déjà arrêtée */ } }
    state.micRec = null;
    document.querySelectorAll('#nOut tr.nt-cur').forEach(function (tr) { tr.classList.remove('nt-cur'); });
    $('nMic').textContent = '🎤 Dicter les notes';
    $('nMic').classList.remove('on');
    $('nMicBox').innerHTML = msg ? '<div class="small">' + msg + '</div>' : '';
    $('nMicBox').classList.toggle('hidden', !msg);
  }

  /* ---------- Professeur : importer ses notes depuis un fichier Excel ---------- */

  function ccKey(h) {
    h = normHead(h).replace(/[\s°º.]/g, '');
    if (/^(cc1|controle1|controlecontinu1|devoir1|ds1|فرض1|الفرض1|المراقبة1|ف1)$/.test(h)) return 'cc1';
    if (/^(cc2|controle2|controlecontinu2|devoir2|ds2|فرض2|الفرض2|المراقبة2|ف2)$/.test(h)) return 'cc2';
    return '';
  }

  /** Une ligne de PDF → l'élève (Code Massar, nom ou N° en début de ligne) et ses notes (nombres de 0 à 20). */
  function pdfNoteLine(line, students, byM) {
    var st = null, rest = line;
    var m = /[A-Z]\d{9}/i.exec(line);
    if (m && byM[m[0].toUpperCase()]) { st = byM[m[0].toUpperCase()]; rest = line.replace(m[0], ' '); }
    if (!st) {
      var nl = norm(line);
      st = students.filter(function (x) { return x.name && nl.indexOf(norm(x.name)) >= 0; })[0] ||
        students.filter(function (x) { return x.ar && nl.indexOf(norm(x.ar)) >= 0; })[0] || null;
      if (st) rest = norm(line).replace(norm(st.name), ' ').replace(norm(st.ar || '¤'), ' ');
    }
    var nums = (rest.match(/\d{1,2}(?:[.,]\d{1,2})?/g) || []).map(function (x) { return x.replace('.', ','); });
    if (!st) {
      // « 7  ...  12,5  14 » : N° en tête de ligne
      var n0 = /^\s*(\d{1,3})\b/.exec(line);
      if (!n0) return null;
      st = students.filter(function (x) { return x.n === Number(n0[1]); })[0];
      if (!st) return null;
      nums.shift();
    } else if (nums.length > 2 && Number(nums[0]) === st.n) {
      nums.shift();
    }
    nums = nums.filter(function (x) { return noteOk(x); });
    return nums.length ? { st: st, notes: nums.slice(0, 2) } : null;
  }

  function onNotesPdf(f, input) {
    var students = state.notes.students, byM = {}, done = 0, lignes = 0;
    students.forEach(function (st) { if (st.massar) byM[String(st.massar).toUpperCase()] = st; });
    return f.arrayBuffer().then(readPdfLines).then(function (lines) {
      lines.forEach(function (l) {
        var r = pdfNoteLine(l, students, byM);
        if (!r) return;
        lignes++;
        ['cc1', 'cc2'].forEach(function (k, i) {
          if (r.notes[i] == null) return;
          var inp = document.querySelector('#nOut input[data-n="' + r.st.n + '"][data-cc="' + k + '"]');
          if (inp) { inp.value = r.notes[i]; inp.classList.toggle('bad', !noteOk(r.notes[i])); inp.classList.add('nt-new'); done++; }
        });
      });
      input.value = '';
      if (!lignes) { toast('Aucune note reconnue dans ce PDF (il faut le N°, le Code Massar ou le nom, puis les notes).', 'err', 6000); return; }
      state.notesDirty = true;
      toast(done + ' note(s) lue(s) dans le PDF (' + lignes + ' élèves). Vérifiez les cases en jaune puis « Enregistrer et remettre ».', 'ok', 6000);
    });
  }

  function onNotesImport() {
    var input = $('nFile'), f = input.files && input.files[0];
    if (!f || !state.notes) return;
    if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
      onNotesPdf(f, input).catch(function (err) { input.value = ''; toast(err.message, 'err', 5000); });
      return;
    }
    readTableFile(f).then(function (sheets) {
      var students = state.notes.students, byN = {}, byM = {}, done = 0, unknown = 0;
      students.forEach(function (st) { byN[st.n] = st; if (st.massar) byM[String(st.massar).toUpperCase()] = st; });
      var found = false;
      sheets.forEach(function (sh) {
        var rows = sh.rows, head = -1, col = { n: -1, massar: -1, cc1: -1, cc2: -1 };
        for (var r = 0; r < Math.min(25, rows.length) && head < 0; r++) {
          var cells = rows[r] || [];
          var keys = cells.map(function (c) { return ccKey(c) || elHeadKey(c); });
          if (keys.indexOf('cc1') >= 0 || keys.indexOf('cc2') >= 0) {
            head = r;
            keys.forEach(function (k, i) { if (k in col && col[k] < 0) col[k] = i; });
          }
        }
        if (head < 0 || (col.n < 0 && col.massar < 0)) return;
        found = true;
        rows.slice(head + 1).forEach(function (x) {
          var m = col.massar >= 0 ? String(x[col.massar] || '').trim().toUpperCase() : '';
          var st = (m && byM[m]) || (col.n >= 0 ? byN[Number(String(x[col.n] || '').replace(/[^\d]/g, ''))] : null);
          if (!st) { if (m || (col.n >= 0 && x[col.n])) unknown++; return; }
          ['cc1', 'cc2'].forEach(function (k) {
            if (col[k] < 0) return;
            var v = String(x[col[k]] == null ? '' : x[col[k]]).trim();
            if (v === '') return;
            var inp = document.querySelector('#nOut input[data-n="' + st.n + '"][data-cc="' + k + '"]');
            if (inp) { inp.value = v.replace('.', ','); inp.classList.toggle('bad', !noteOk(v)); done++; }
          });
        });
      });
      input.value = '';
      if (!found) { toast('Colonnes non trouvées : il faut N° (ou Code Massar) et CC1 / CC2.', 'err', 5000); return; }
      state.notesDirty = true;
      toast(done + ' note(s) importée(s)' + (unknown ? ', ' + unknown + ' élève(s) inconnu(s)' : '') + '. Vérifiez puis « Enregistrer et remettre ».', 'ok', 5000);
    }).catch(function (err) { input.value = ''; toast(err.message, 'err', 5000); });
  }

  /** Feuille Excel d'une classe : N°, élève, Massar, puis CC1 / CC2 par matière. */
  function notesSheet(classe, students, notes, mats, semestre, annee) {
    var H = function (v) { return { v: v, s: 2 }; }, by = notesIndex(notes);
    var w = 3 + mats.length * 2, last = HodorXLSX.colName(w - 1);
    var r1 = [H('N°'), H('Nom et prénom'), H('Code Massar')], r2 = [H(''), H(''), H('')], merges = ['A1:' + last, 'A2:' + last];
    mats.forEach(function (m, i) {
      var c = 3 + i * 2;
      r1.push(H(m), H('')); r2.push(H('CC1'), H('CC2'));
      merges.push(HodorXLSX.colName(c) + '4:' + HodorXLSX.colName(c + 1) + '4');
    });
    var rows = [[{ v: (CFG.SCHOOL_FR || 'Lycée Al Baroudi') + ' — Notes ' + classe, s: 1 }],
      [{ v: (semestre === 'S1' ? 'Semestre 1' : 'Semestre 2') + ' · ' + annee, s: 8 }], [], r1, r2];
    students.forEach(function (s) {
      var row = [{ v: s.n, s: 6 }, { v: s.name, s: 3 }, { v: s.massar || '', s: 3 }];
      mats.forEach(function (m) {
        var x = by[m + '|' + s.n] || {};
        row.push({ v: numOr(x.cc1), s: 6 }, { v: numOr(x.cc2), s: 6 });
      });
      rows.push(row);
    });
    var rem = notesRemise(notes), base = rows.length + 2;
    rows.push([], [H('Professeur'), H(''), H('')].concat(mats.reduce(function (a, m) { return a.concat([{ v: (rem[m] || {}).prof || '', s: 3 }, { v: '', s: 3 }]); }, [])),
      [H('Remis le'), H(''), H('')].concat(mats.reduce(function (a, m) { return a.concat([{ v: (rem[m] || {}).savedAt ? fmtStamp(rem[m].savedAt) : 'non remis', s: 6 }, { v: '', s: 6 }]); }, [])),
      [H('Signature'), H(''), H('')].concat(mats.reduce(function (a) { return a.concat([{ v: '', s: 3 }, { v: '', s: 3 }]); }, [])));
    [0, 1, 2].forEach(function (k) {
      var r = base + k;
      merges.push('A' + r + ':C' + r);
      mats.forEach(function (m, i) { var c = 3 + i * 2; merges.push(HodorXLSX.colName(c) + r + ':' + HodorXLSX.colName(c + 1) + r); });
    });
    return { name: classe.slice(0, 31), rows: rows, merges: merges, freeze: { row: 5, col: 2 },
             widths: [6, 30, 14].concat(mats.map(function () { return 7; }).reduce(function (a, x) { return a.concat([x, x]); }, [])) };
  }

  function onNtClassExcel() {
    var res = state.ntClasse;
    if (!res) return;
    var mats = notesMatieres(res.notes, res.classe);
    downloadBlob('Notes_' + res.classe + '_' + res.semestre + '.xlsx',
      HodorXLSX.build([notesSheet(res.classe, res.students, res.notes, mats, res.semestre, res.annee)]),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  function onNtExcel() {
    var btn = $('ntXlsxBtn'), sem = $('ntSem').value;
    btn.disabled = true;
    api('notesSuivi', { semestre: sem, withNotes: true }).then(function (res) {
      btn.disabled = false;
      state.ntSuivi = state.ntSuivi || res;
      var H = function (v) { return { v: v, s: 2 }; }, C = function (v) { return { v: v, s: 3 }; };
      var LAB = { ok: 'Complet', part: 'Incomplet', no: 'Non remis' };
      var suivi = [[{ v: 'Remise des notes — ' + (sem === 'S1' ? 'Semestre 1' : 'Semestre 2') + ' · ' + res.annee, s: 1 }], [],
        [H('Classe'), H('Matière'), H('Professeur'), H('CC1'), H('CC2'), H('Effectif'), H('État'), H('Remis le')]];
      res.classes.forEach(function (c) {
        c.matieres.forEach(function (m) {
          suivi.push([C(c.classe), C(m.matiere), C(m.prof), { v: m.cc1, s: 6 }, { v: m.cc2, s: 6 }, { v: c.effectif, s: 6 },
                      C(LAB[ntStatus(m, c.effectif)]), C(m.savedAt)]);
        });
      });
      var sheets = [{ name: 'Suivi', rows: suivi, widths: [12, 18, 24, 7, 7, 9, 12, 18], merges: ['A1:H1'], freeze: { row: 3, col: 0 } }];
      var studentsOf = {};
      ((state.profile && state.profile.classes) || []).forEach(function (c) { studentsOf[c.name] = c.students; });
      res.classes.forEach(function (c) {
        var notes = (res.notes || []).filter(function (x) { return x.classe === c.classe; });
        var seen = {}, mats = [];
        c.matieres.map(function (m) { return m.matiere; }).concat(notes.map(function (x) { return x.matiere; }))
          .forEach(function (m) { if (m && !seen[m]) { seen[m] = true; mats.push(m); } });
        sheets.push(notesSheet(c.classe, studentsOf[c.classe] || [], notes, mats.sort(), sem, res.annee));
      });
      downloadBlob('Notes_' + sem + '_' + res.annee + '.xlsx', HodorXLSX.build(sheets),
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }).catch(function (err) {
      btn.disabled = false;
      toast(err.network ? 'Connexion nécessaire.' : err.message, 'err');
    });
  }

  function bindImportNotes() {
    $('impElFile').addEventListener('change', function () { onImpFile(this, loadImpEleves, 'impElOut'); });
    $('impEdtFile').addEventListener('change', function () { onImpFile(this, loadImpEdt, 'impEdtOut', 'edt'); });
    $('impPrFile').addEventListener('change', function () { onImpFile(this, loadImpPr, 'impPrOut'); });
    $('impPrPasteBtn').addEventListener('click', function () { onImpPaste('impPrPaste', loadImpPr, 'impPrOut'); });
    $('impPrModel').addEventListener('click', onImpPrModel);
    $('impPrOut').addEventListener('click', onImpPrClick);
    $('impElPasteBtn').addEventListener('click', function () { onImpPaste('impElPaste', loadImpEleves, 'impElOut', 'impElPasteClasse'); });
    $('impEdtPasteBtn').addEventListener('click', function () { onImpPaste('impEdtPaste', loadImpEdt, 'impEdtOut'); });
    $('impElOut').addEventListener('change', onImpElChange);
    $('impElOut').addEventListener('click', onImpElClick);
    $('impEdtOut').addEventListener('change', onImpEdtChange);
    $('impEdtOut').addEventListener('click', onImpEdtClick);
    ['impElOut', 'impEdtOut', 'impPrOut'].forEach(function (id) { $(id).addEventListener('click', onImpClear); });
    $('edtVider').addEventListener('click', onEdtVider);
    $('impElModel').addEventListener('click', onImpElModel);
    $('impEdtModel').addEventListener('click', onImpEdtModel);
    $('msOpen').addEventListener('toggle', function () { if (this.open) openSaisieEdt(); });
    $('msProf').addEventListener('change', function () { renderSaisieEdt(); loadMsHoraire(); });
    $('myHorFile').addEventListener('change', onMyHoraire);
    $('myHorStat').addEventListener('click', function (ev) {
      if (ev.target.id !== 'myHorVoir' || !state.myHor) return;
      ev.preventDefault();
      showDoc('Mon emploi du temps', 'horaireFichier', '');
    });
    $('msGrid').addEventListener('click', function (ev) {
      var d = ev.target.closest && ev.target.closest('[data-msday]');
      if (!d) return;
      state.msDay = d.getAttribute('data-msday');
      Array.prototype.forEach.call(document.querySelectorAll('#msGrid [data-msday]'), function (x) { x.classList.toggle('sel', x === d); });
      Array.prototype.forEach.call(document.querySelectorAll('#msGrid [data-msd]'), function (x) { x.classList.toggle('hidden', x.getAttribute('data-msd') !== state.msDay); });
    });
    $('msGrid').addEventListener('change', function (ev) {
      var j = ev.target.getAttribute && ev.target.getAttribute('data-j');
      if (!j) return;
      ev.target.classList.toggle('on', !!ev.target.value);
      var n = Array.prototype.filter.call(document.querySelectorAll('#msGrid select[data-j="' + j + '"]'), function (i) { return i.value; }).length;
      document.querySelector('#msGrid [data-msn="' + j + '"]').textContent = n || '';
    });
    $('msSave').addEventListener('click', onSaisieSave);
    $('msPhoto').addEventListener('change', onSaisiePhoto);
    $('expElBtn').addEventListener('click', onExpEleves);
    $('expElPrint').addEventListener('click', printListes);
    ['expNiv', 'expFil', 'expOpt'].forEach(function (id) { $(id).addEventListener('change', fillExpFiltres); });
    $('expEdtBtn').addEventListener('click', onExpEdt);
    $('archBtn').addEventListener('click', onArchiver);
    $('copBtn').addEventListener('click', onCopieSemestre);
    $('effElBtn').addEventListener('click', onEffacerClasse);
    $('sauvActiver').addEventListener('click', function () { loadSauv({ activer: true }); });
    $('sauvMaint').addEventListener('click', function () { loadSauv({ faire: true }); });
    $('copSem').addEventListener('change', copDates);
    $('nClasse').addEventListener('change', loadNotes);
    $('nSem').addEventListener('change', loadNotes);
    $('nMatiere').addEventListener('change', loadNotes);
    $('nOut').addEventListener('input', onNoteInput);
    $('nSave').addEventListener('click', onNotesSave);
    $('nXlsx').addEventListener('click', onNotesExcel);
    $('nMassarPrint').addEventListener('click', printMassar);
    $('nMassarXlsx').addEventListener('click', massarXlsx);
    $('ntBtn').addEventListener('click', loadNotesSuivi);
    $('ntSem').addEventListener('change', loadNotesSuivi);
    $('ntClasse').addEventListener('change', loadNotesSuivi);
    $('ntOut').addEventListener('click', onNtClick);
    $('ntDetail').addEventListener('click', function (ev) {
      if (ev.target.id === 'ntClassXlsx') onNtClassExcel();
      if (ev.target.id === 'ntClassPrint') printNotes();
    });
    $('nImport').addEventListener('click', function () { $('nFile').click(); });
    $('nFile').addEventListener('change', onNotesImport);
    $('nMic').addEventListener('click', function () { if (state.mic && state.mic.on) stopMic('⏹ Dictée arrêtée.'); else startMic(); });
    $('nMicCc').addEventListener('change', function () { if (state.mic && state.mic.on) { state.mic.i = 0; micShow(''); } });
    $('ntXlsxBtn').addEventListener('click', onNtExcel);
  }

  /* ================================================================ */
  /* Navigation                                                       */
  /* ================================================================ */

  function showScreen(name) {
    if ((name === 'Appel' || name === 'Notes' || name === 'Jour') && isStaff()) name = 'Direction';
    if (name === 'Suivi' && state.profile && !canSuivi()) name = isStaff() ? 'Direction' : 'Jour';
    if (name === 'Rapports' && state.profile && role() === 'censeur') name = 'Direction';
    ['Login', 'Code', 'Jour', 'Appel', 'Suivi', 'Rapports', 'Notes', 'Direction', 'Compte'].forEach(function (s) {
      $('screen' + s).classList.toggle('hidden', s !== name);
    });
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('active', t.getAttribute('data-tab') === name);
    });
    if (name === 'Jour' && state.tab !== 'Jour') { state.avisOpen = false; state.mjAt = 0; }
    if (name !== 'Login' && name !== 'Code') state.tab = name;
    if (name === 'Login' || name === 'Code') $('avisBox').classList.add('hidden'); else renderAvis();
    if (name === 'Direction' && isStaff()) setDirPane(state.dirPane && canPane(state.dirPane) ? state.dirPane : 'Jour');
    if (name === 'Rapports') openRapports();
    if (name === 'Notes') openNotes();
    if (name === 'Jour') renderJour();
    if (name === 'Compte') initMyHoraire();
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
    // l'appel est fait par les professeurs ; le personnel suit les appels dans « Aujourd'hui »
    if (isStaff()) showScreen('Direction');
    else { showScreen('Jour'); loadSession(); }
  }

  /* ================================================================ */
  /* Ma journée (accueil du professeur)                               */
  /* ================================================================ */

  var JOURS_LONG = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  var MOIS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

  function longDate(d) {
    var p = d.split('-'), dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    return JOURS_LONG[dt.getUTCDay()] + ' ' + (+p[2]) + ' ' + MOIS_LONG[+p[1] - 1] + ' ' + p[0];
  }

  /** Cours du professeur aujourd'hui, avec l'état de l'appel (fait, en attente, à faire, à venir). */
  function mySlotsToday(pending) {
    var t = today(), jour = jourOf(t), m = nowMinutes(), sent = sentCache();
    if (!jour || vacanceOf(t)) return [];
    var seen = {};
    return ((state.profile && state.profile.edt) || []).filter(function (e) {
      var k = e.seance + '|' + e.classe;
      if (e.jour !== jour || !hasClass(e.classe) || seen[k]) return false;
      return (seen[k] = true);
    }).sort(function (a, b) { return a.seance < b.seance ? -1 : 1; }).map(function (e) {
      var key = t + '|' + e.seance + '|' + e.classe, p = e.seance.split('-');
      var start = toMin(p[0]), end = toMin(p[1]), st;
      if (pending[key]) st = 'pending';
      else if (sent[key] || (state.mjDone && state.mjDone[key])) st = 'done';
      else if (m >= end) st = 'late';
      else if (m >= start) st = 'now';
      else st = 'next';
      return { seance: e.seance, classe: e.classe, salle: e.salle || '', start: start, end: end, st: st, n: currentStudentsOf(e.classe).length };
    });
  }

  function currentStudentsOf(classe) {
    var c = ((state.profile && state.profile.classes) || []).filter(function (x) { return x.name === classe; })[0];
    return c ? c.students : [];
  }

  function salleLabel(x) { return /^\d/.test(x) ? 'Salle ' + x : x; }

  var MJ_LABEL = { done: '✓ Appel fait', pending: '⏳ En attente d\'envoi', late: '⚠ Appel à faire', now: '● Maintenant', next: 'À venir' };

  function renderJour() {
    if (!state.profile || isStaff()) return;
    var t = today(), name = state.profile.name || '';
    $('mjHello').textContent = 'Bonjour ' + name;
    $('mjDate').textContent = longDate(t);
    if (!state.ceStatLoaded && navigator.onLine) { state.ceStatLoaded = true; loadMesCertifs(); }
    $('mjMat').textContent = state.profile.matiere || '';
    $('mjMat').classList.toggle('hidden', !state.profile.matiere);
    var draw = function () {
      return Q.all().catch(function () { return []; }).then(function (items) {
        var pending = {};
        items.forEach(function (i) { pending[i.date + '|' + i.seance + '|' + i.classe] = true; });
        drawJour(mySlotsToday(pending));
      });
    };
    draw();
    // appels déjà enregistrés aujourd'hui (même depuis un autre téléphone)
    if (navigator.onLine && (state.profile.edt || []).length && !(state.mjAt > Date.now() - 180000)) {
      state.mjAt = Date.now();
      api('report', { from: t, to: t }).then(function (res) {
        var done = {};
        (res.rows || []).forEach(function (r) { done[r.date + '|' + r.seance + '|' + r.classe] = true; });
        state.mjDone = done;
        if (state.tab === 'Jour') draw();
      }).catch(function () {});
    }
  }

  function drawJour(slots) {
    var t = today(), m = nowMinutes(), vac = vacanceOf(t), box = $('mjNow');
    // cours principal : celui en cours (ou dans les 20 min qui suivent sa fin), sinon le prochain
    var open = function (s) { return s.st !== 'done' && s.st !== 'pending'; };
    var cur = slots.filter(function (s) { return m >= s.start && m < s.end && open(s); })[0] ||
      slots.filter(function (s) { return m >= s.end && m < s.end + 20 && open(s); })[0] ||
      slots.filter(function (s) { return s.start > m; })[0] || null;
    var late = slots.filter(function (s) { return s.st === 'late' && s !== cur; });
    var html;
    if (cur) {
      var isNow = m >= cur.start;
      html = '<div class="mj-now' + (isNow ? '' : ' next') + '"><small>' + (isNow ? 'MAINTENANT' : 'PROCHAIN COURS · ' + cur.seance.split('-')[0]) + '</small>' +
        '<h2>' + esc(cur.classe) + '</h2><p>' + esc(cur.seance.replace('-', ' – ')) + (cur.salle ? ' · ' + esc(salleLabel(cur.salle)) : '') +
        ' · ' + cur.n + ' élèves</p>' +
        '<button type="button" class="mj-go" data-mj="' + esc(cur.seance + '|' + cur.classe) + '">Faire l\'appel</button></div>';
    } else if (slots.length) {
      var left = slots.filter(function (s) { return s.st === 'late'; }).length;
      html = '<div class="mj-now ' + (left ? 'warn' : 'over') + '"><small>AUJOURD\'HUI</small><h2>' +
        (left ? left + ' appel' + (left > 1 ? 's' : '') + ' à faire' : 'Journée terminée ✓') + '</h2><p>' +
        (left ? 'Touchez un cours ci-dessous pour faire l\'appel.' : 'Tous vos appels sont faits. Merci !') + '</p></div>';
    } else {
      html = '<div class="mj-now over"><small>AUJOURD\'HUI</small><h2>' + (vac ? '🏖 ' + esc(vac) : jourOf(t) ? 'Pas de cours prévu' : 'Dimanche') +
        '</h2><p>' + ((state.profile.edt || []).length ? 'Aucun cours dans votre emploi du temps aujourd\'hui.' :
          'Votre emploi du temps n\'est pas encore importé : choisissez la classe vous-même.') + '</p>' +
        '<button type="button" class="mj-go" data-mj="other">Faire un appel</button></div>';
    }
    if (late.length && cur) {
      html += '<div class="notice mj-late">⚠ ' + late.length + ' appel' + (late.length > 1 ? 's' : '') + ' de ce jour pas encore fait' +
        (late.length > 1 ? 's' : '') + ' : ' + late.map(function (s) { return esc(s.classe) + ' (' + s.seance.split('-')[0] + ')'; }).join(', ') + '</div>';
    }
    box.innerHTML = html;
    var done = slots.filter(function (s) { return s.st === 'done' || s.st === 'pending'; }).length;
    $('mjCount').textContent = slots.length ? '· ' + done + '/' + slots.length + ' appels' : '';
    $('mjList').innerHTML = slots.length ? slots.map(function (s) {
      return '<li class="mj-item ' + s.st + (s === cur ? ' cur' : '') + '" data-mj="' + esc(s.seance + '|' + s.classe) + '">' +
        '<span class="mj-h">' + s.seance.split('-')[0] + '<small>' + s.seance.split('-')[1] + '</small></span>' +
        '<span class="mj-c"><b>' + esc(s.classe) + '</b><small>' + (s.salle ? esc(salleLabel(s.salle)) + ' · ' : '') + '👥 ' + s.n + '</small></span>' +
        '<span class="mj-st">' + MJ_LABEL[s.st] + '</span></li>';
    }).join('') : '<li class="muted mj-empty">Aucun cours aujourd\'hui.</li>';
  }

  /** Ouvre l'appel d'un cours d'aujourd'hui (date, séance et classe déjà choisies). */
  function openSlot(seance, classe) {
    var k = currentKey();
    if (state.dirty && !(k.date === today() && k.seance === seance && k.classe === classe) &&
        !confirm('L\'appel en cours n\'a pas été envoyé. Changer quand même ?')) { showScreen('Appel'); return; }
    $('selDate').value = today();
    $('selSeance').value = seance;
    if (hasClass(classe)) $('selClasse').value = classe;
    applyEdt();
    if (hasClass(classe)) $('selClasse').value = classe;
    showScreen('Appel');
    if (!(state.dirty && k.date === today() && k.seance === seance && k.classe === classe)) loadSession();
  }

  function onJourClick(ev) {
    var el = ev.target.closest && ev.target.closest('[data-mj]');
    if (!el) return;
    var v = el.getAttribute('data-mj');
    if (v === 'other') { showScreen('Appel'); return; }
    var i = v.indexOf('|');
    openSlot(v.slice(0, i), v.slice(i + 1));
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
    var sect = secteur();
    niv.innerHTML = (sect.length ? '<option value="__sect">Mon secteur</option>' : '') + '<option value="">Tous</option>' +
      groups.map(function (g) { return '<option value="' + esc(g.niveau) + '">' + esc(g.niveau) + '</option>'; }).join('');
    if (ncur && (ncur === '__sect' ? sect.length : groups.some(function (g) { return g.niveau === ncur; }))) niv.value = ncur;
    else if (sect.length) niv.value = '__sect';
    fillRepClasses();
  }

  function fillRepClasses() {
    var names = ((state.profile && state.profile.classes) || []).map(function (c) { return c.name; });
    var niv = $('repNiveau').value, sect = secteur();
    if (niv === '__sect') names = names.filter(function (c) { return sect.indexOf(c) >= 0; });
    else if (niv) names = names.filter(function (c) { return niveauOf(c) === niv; });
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
    state.avant = {};
    setMarks([]);
    setInfo('');
    $('cahierInput').value = '';
    showCahierVisa(null);
    showBillets([], k);
    renderStudents();

    var local = sentCache()[k.date + '|' + k.seance + '|' + k.classe];

    Q.findByKey(k.date, k.seance, k.classe).then(function (pending) {
      if (token !== state.loadToken) return;
      if (pending) {
        setMarks(pending.records);
        $('cahierInput').value = pending.cahier || '';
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
        if (token !== state.loadToken) return;
        state.avant = res.avant || {};
        if (state.dirty) { renderStudents(); return; }
        setMarks(res.records);
        $('cahierInput').value = res.cahier || '';
        showCahierVisa(res.cahierVisa);
        showBillets(res.billets || [], k);
        var ent = res.entree || [];
        if (!res.exists && ent.length) {
          // élèves notés en retard à l'entrée par la surveillance : pré-cochés
          ent.forEach(function (n) { state.marks[String(n)] = 'Retard'; });
          state.dirty = true;
        }
        renderStudents();
        if (res.exists) {
          rememberSent(k, res.records, res.info);
          setInfo(infoText(res.info));
        } else {
          setInfo(ent.length ? '🚪 ' + ent.length + ' élève(s) noté(s) en retard à l\'entrée par la surveillance : déjà cochés « Retard ».' : '');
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
    // dispenses / autorisations en cours, accordées par la surveillance
    var aut = {}, cl = $('selClasse').value;
    ((state.profile && state.profile.autorisations) || []).forEach(function (a) {
      if (a.classe === cl) (aut[a.n] = aut[a.n] || []).push(a);
    });
    var avant = state.avant || {};
    ul.innerHTML = list.map(function (s) {
      var st = state.marks[String(s.n)] || '';
      var cls = st === 'Absent' ? ' absent' : st === 'Retard' ? ' retard' : '';
      var av = avant[s.n] && !st ? '<span class="st-avant" title="Absent plus tôt aujourd\'hui">absent ' + avant[s.n].join(' ') + '</span>' : '';
      var au = (aut[s.n] || []).map(function (a) {
        return '<span class="st-autor" title="' + esc(a.type) + ' jusqu\'au ' + fmtDate(a.au) + '">' + auIcon(a.type) + ' ' + esc(auCourt(a.type)) + '</span>';
      }).join('');
      return '<li><button type="button" class="student' + cls + (avant[s.n] ? ' avant' : '') + '" data-n="' + s.n + '">' +
        '<span class="num">' + s.n + '</span>' +
        '<span class="name">' + esc(s.name) + au + av + '</span>' +
        '<span class="badge">' + (st || 'Présent') + '</span></button></li>';
    }).join('');
    $('emptyList').classList.toggle('hidden', list.length > 0);
    renderAvant();
    updateCounters();
  }

  /* ---------- Appel : absents de l'heure précédente proposés ---------- */

  function renderAvant() {
    var av = state.avant || {}, ks = Object.keys(av).filter(function (k) { return !state.marks[k]; });
    var box = $('avantBox');
    box.classList.toggle('hidden', !ks.length);
    if (!ks.length) { box.innerHTML = ''; return; }
    ks.sort(function (a, b) { return a - b; });
    box.innerHTML = '<span>↺ Absents plus tôt aujourd\'hui : <b>' + ks.join(', ') + '</b></span>' +
      '<button type="button" id="avantBtn" class="btn-outline btn-small-x">Les marquer absents</button>';
  }

  function onAvant(ev) {
    if (!ev.target.closest('#avantBtn')) return;
    Object.keys(state.avant || {}).forEach(function (k) { if (!state.marks[k]) state.marks[k] = 'Absent'; });
    state.dirty = true;
    renderStudents();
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
    var tag = btn.querySelector('.st-avant');
    if (tag) tag.classList.toggle('hidden', !!next);
    if (navigator.vibrate) navigator.vibrate(12);
    renderAvant();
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
  /** Libellé des vacances / jour férié pour une date (calendrier reçu à la connexion). */
  function vacanceOf(date, list) {
    list = list || (state.profile && state.profile.vacances) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].du <= date && date <= list[i].au) return list[i].label || 'Vacances';
    }
    return '';
  }

  function applyEdt() {
    var vac = vacanceOf($('selDate').value);
    $('vacHint').innerHTML = vac ? '🏖 <b>' + esc(vac) + '</b> — pas de cours prévus ce jour.' : '';
    $('vacHint').classList.toggle('hidden', !vac);
    var hint = $('edtHint');
    var edt = (state.profile && state.profile.edt) || [];
    var jour = jourOf($('selDate').value), seance = $('selSeance').value;
    var slot = edt.filter(function (e) { return e.jour === jour && e.seance === seance && hasClass(e.classe); })[0];
    if (slot) {
      $('selClasse').value = slot.classe;
      hint.innerHTML = '🗓 Emploi du temps : <b>' + esc(slot.classe) + '</b> — ' + esc(jour) + ' ' + esc(seance) +
        (slot.salle ? ' · ' + esc(slot.salle) : '');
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
      date: k.date, seance: k.seance, classe: k.classe, records: records,
      cahier: $('cahierInput').value.trim()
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
      var sect = secteur();
      var rows = niv && !classe ? res.rows.filter(function (r) {
        return niv === '__sect' ? sect.indexOf(r.classe) >= 0 : niveauOf(r.classe) === niv;
      }) : res.rows;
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
      if (!totals[tk]) totals[tk] = { classe: r.classe, n: r.n, name: r.name, massar: r.massar, abs: 0, ret: 0, just: 0 };
      if (r.statut === 'Absent') totals[tk].abs++; else totals[tk].ret++;
      if (r.statut === 'Absent' && r.justif) totals[tk].just++;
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
        '<td>' + esc(t.classe) + '</td><td class="num abs">' + t.abs +
        (t.just ? '<span class="sub just">dont ' + t.just + ' J</span>' : '') + '</td><td class="num ret">' + t.ret + '</td></tr>';
    }).join('');
    $('totTable').parentNode.classList.toggle('hidden', R.totals.length === 0);
    $('totEmpty').classList.toggle('hidden', R.totals.length > 0);
    $('sessList').innerHTML = R.sessions.length ? R.sessions.map(function (s) {
      var chips = s.items.length ? s.items.map(function (r) {
        return '<span class="chip ' + (r.statut === 'Absent' ? 'absent' : 'retard') + '">' +
          r.n + '. ' + esc(r.name) + (r.statut === 'Retard' ? ' (R)' : '') + (r.justif ? ' ✓J' : '') + '</span>';
      }).join('') : '<span class="chip ok">Tous présents</span>';
      return '<div class="sess"><div class="sess-head"><span>' + fmtDate(s.date) + ' · ' + esc(s.seance) + '</span><span>' +
        esc(s.classe) + '</span></div><div class="sess-meta">' + esc(s.prof) + (s.matiere ? ' · ' + esc(s.matiere) : '') + '</div><div class="chips">' + chips + '</div></div>';
    }).join('') : '<p class="muted center">Aucune séance enregistrée sur la période.</p>';
    renderStats();
    renderPeriods();
  }

  /* ---------- Bilans hebdomadaire et mensuel ---------- */

  function shiftDay(d, n) {
    var p = d.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
  }

  function periodRange(per) {
    var t = today(), m = monthStart();
    if (per === 'sem') return [weekStart(t), t];
    if (per === 'sem-1') { var w = shiftDay(weekStart(t), -7); return [w, shiftDay(w, 6)]; }
    if (per === 'mois') return [m, t];
    if (per === 'mois-1') { var end = shiftDay(m, -1); return [end.slice(0, 8) + '01', end]; }
    return [schoolYearStart(), t];
  }

  var MOIS_FR = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];

  /** Absences / justifiées / retards / élèves concernés, regroupés par semaine (lundi) et par mois. */
  function computePeriods(rows) {
    var mk = function () { return { abs: 0, just: 0, ret: 0, eleves: {}, seances: {} }; };
    var weeks = {}, months = {};
    rows.forEach(function (r) {
      var keys = [[weeks, weekStart(r.date)], [months, r.date.slice(0, 7)]];
      keys.forEach(function (x) {
        var g = x[0][x[1]] = x[0][x[1]] || mk();
        g.seances[r.date + '|' + r.seance + '|' + r.classe] = true;
        if (r.statut === 'Absent') { g.abs++; if (r.justif) g.just++; g.eleves[r.classe + '|' + r.n] = true; }
        else if (r.statut === 'Retard') g.ret++;
      });
    });
    var out = function (o, label) {
      return Object.keys(o).sort().map(function (k) {
        var g = o[k];
        return { key: k, label: label(k), abs: g.abs, just: g.just, nj: g.abs - g.just, ret: g.ret,
                 eleves: Object.keys(g.eleves).length, seances: Object.keys(g.seances).length };
      });
    };
    return {
      weeks: out(weeks, function (k) { return 'Sem. ' + fmtDate(k).slice(0, 5) + ' → ' + fmtDate(shiftDay(k, 6)).slice(0, 5); }),
      months: out(months, function (k) { return MOIS_FR[Number(k.slice(5, 7)) - 1] + ' ' + k.slice(0, 4); })
    };
  }

  function periodTable(list) {
    var max = Math.max.apply(null, list.map(function (x) { return x.abs + x.ret; }).concat([1]));
    return '<div class="table-wrap"><table class="table per-table"><thead><tr><th>Période</th>' +
      '<th class="num">Abs.</th><th class="num" title="Non justifiées">NJ</th><th class="num">Ret.</th><th class="num" title="Élèves absents">Élèves</th></tr></thead><tbody>' +
      list.map(function (x) {
        return '<tr><td>' + esc(x.label) + '<span class="per-bar"><i class="a" style="width:' + (x.abs / max * 100).toFixed(1) + '%"></i>' +
          '<i class="r" style="width:' + (x.ret / max * 100).toFixed(1) + '%"></i></span><span class="sub">' + x.seances + ' séances</span></td><td class="num abs">' + x.abs + '</td><td class="num">' + x.nj + '</td><td class="num ret">' + x.ret +
          '</td><td class="num">' + x.eleves + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  function renderPeriods() {
    var P = computePeriods(state.report.rows);
    state.report.periods = P;
    $('periodOut').innerHTML = (P.weeks.length || P.months.length) ?
      '<p class="muted small"><span class="per-key a"></span> absences &nbsp; <span class="per-key r"></span> retards &nbsp;· NJ = non justifiées · Élèves = élèves absents</p>' +
      '<h4 class="hist-t">📅 Par semaine</h4>' + periodTable(P.weeks.slice().reverse()) +
      '<h4 class="hist-t">🗓 Par mois</h4>' + periodTable(P.months.slice().reverse()) :
      '<p class="muted small">Aucune donnée sur la période.</p>';
  }

  function onExportStats() {
    var R = state.report;
    if (!R || !R.periods) return;
    var H = function (v) { return { v: v, s: 2 }; };
    var head = [H('Période'), H('Séances'), H('Absences'), H('Dont justifiées'), H('Non justifiées'), H('Retards'), H('Élèves absents')];
    var titre = (CFG.SCHOOL_FR || 'Lycée Al Baroudi') + ' — ' + (R.classe || R.niveau || 'Toutes les classes') +
      ' — du ' + fmtDate(R.from) + ' au ' + fmtDate(R.to);
    var sheet = function (name, list) {
      var rows = [[{ v: titre, s: 1 }], [{ v: name, s: 8 }], [], head];
      list.forEach(function (x) {
        rows.push([{ v: x.label, s: 3 }, { v: x.seances, s: 6 }, { v: x.abs, s: 6 }, { v: x.just, s: 6 }, { v: x.nj, s: 6 }, { v: x.ret, s: 6 }, { v: x.eleves, s: 6 }]);
      });
      return { name: name, rows: rows, widths: [30, 10, 11, 14, 14, 10, 14], freeze: { row: 4, col: 0 } };
    };
    var C = computeReport(R.rows).totals;
    var byClass = {};
    C.forEach(function (t) {
      var c = byClass[t.classe] = byClass[t.classe] || { abs: 0, just: 0, ret: 0, eleves: 0 };
      c.abs += t.abs; c.just += t.just; c.ret += t.ret; if (t.abs) c.eleves++;
    });
    var cls = [[{ v: titre, s: 1 }], [{ v: 'Par classe', s: 8 }], [], [H('Classe'), H('Absences'), H('Dont justifiées'), H('Retards'), H('Élèves absents')]];
    Object.keys(byClass).sort().forEach(function (k) {
      var c = byClass[k];
      cls.push([{ v: k, s: 3 }, { v: c.abs, s: 6 }, { v: c.just, s: 6 }, { v: c.ret, s: 6 }, { v: c.eleves, s: 6 }]);
    });
    var bytes = HodorXLSX.build([sheet('Par semaine', R.periods.weeks), sheet('Par mois', R.periods.months),
      { name: 'Par classe', rows: cls, widths: [16, 11, 14, 10, 14], freeze: { row: 4, col: 0 } }]);
    downloadBlob('Statistiques_' + R.from + '_' + R.to + '.xlsx', bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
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
    $('hFiche').innerHTML = '';
    $('hFicheBtn').disabled = true;
    $('hConvBtn').disabled = true;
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
    var just = items.filter(function (r) { return r.statut === 'Absent' && r.justif; }).length;
    var jours = {};
    items.forEach(function (r) { if (r.statut === 'Absent') jours[r.date] = true; });
    return { items: items, matieres: mats, abs: abs, ret: items.length - abs, just: just,
             jours: Object.keys(jours).length, seances: Object.keys(seances).length };
  }

  function renderHist(rows) {
    var classe = $('hClasse').value, n = $('hEleve').value;
    var c = ((state.profile && state.profile.classes) || []).filter(function (x) { return x.name === classe; })[0];
    var st = c && c.students.filter(function (x) { return String(x.n) === String(n); })[0];
    var H = computeHist(rows, classe, n);
    state.hist = { classe: classe, n: n, student: st || { n: n, name: '', massar: '' }, from: $('hFrom').value, to: $('hTo').value, H: H, rows: rows };
    $('hXlsxBtn').disabled = false;
    var byDay = {};
    H.items.forEach(function (r) { (byDay[r.date] = byDay[r.date] || []).push(r); });
    var days = Object.keys(byDay).sort().reverse();
    $('hOut').innerHTML =
      '<div class="hist-head"><b>' + esc(st ? st.name : 'N° ' + n) + '</b><span class="muted small">' + esc(classe) + ' · N° ' + esc(n) +
        (st && st.massar ? ' · Massar ' + esc(st.massar) : '') + ' · du ' + fmtDate(state.hist.from) + ' au ' + fmtDate(state.hist.to) + '</span></div>' +
      (can('justif') && H.items.length ? '<div class="just-bar" id="justBar"><b>Justifier des absences</b>' +
        '<div class="selectors"><label class="field"><span>Du</span><input id="jFrom" type="date" value="' + esc(state.hist.from) + '"></label>' +
        '<label class="field"><span>Au</span><input id="jTo" type="date" value="' + esc(state.hist.to) + '"></label>' +
        '<label class="field field-wide"><span>Motif</span><select id="jMotif">' +
        '<option value="">— Choisir un motif —</option>' +
        motifList().map(function (m) { return '<option value="' + esc(m) + '">' + esc(m) + '</option>'; }).join('') +
        '<option value="' + MOTIF_AUTRE + '">Autre… (écrire)</option>' +
        '<option value="' + MOTIF_RETIRER + '">— Retirer la justification —</option></select></label>' +
        '<label class="field field-wide hidden" id="jAutreWrap"><span>Motif (texte libre)</span>' +
        '<input id="jAutre" type="text" maxlength="80" placeholder="Ex. : Mariage d\'un proche"></label>' +
        (H.ret ? '<label class="field"><span>Heure d\'arrivée (retard)</span><input id="jHeure" type="time"></label>' : '') + '</div>' +
        '<div class="hist-actions"><button type="button" id="jBtn" class="btn-outline">Justifier</button>' +
        '<button type="button" id="jPrint" class="btn-outline">🖨 Ajouter un billet</button>' +
        '<button type="button" id="jDigital" class="btn-primary">📲 Billet digital au prof</button></div></div>' : '') +
      '<div class="summary">' +
        '<div class="counter c-absent"><b>' + H.abs + '</b><span>Absences' + (H.just ? ' (' + H.just + ' J)' : '') + '</span></div>' +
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
              '<small>' + esc(r.prof || '') + (r.justif ? ' · <span class="t-just">Justifiée : ' + esc(r.justif) + '</span>' : '') +
              '</small></span><span class="chip ' + (r.justif ? 'ok' : r.statut === 'Absent' ? 'absent' : 'retard') + '">' +
              esc(r.statut) + (r.justif ? ' ✓' : '') + '</span></div>';
          }).join('') + (can('justif') ? '<div class="hist-actions"><button type="button" class="btn-link" data-jday="' + d + '">Justifier ce jour</button>' +
            '<button type="button" class="btn-link" data-bday="' + d + '">🖨 Billet</button></div>' : '') + '</div>';
      }).join('') : '<p class="muted center">Aucune absence ni retard sur cette période. 👍</p>');
    loadFiche();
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
      [Hd('Date'), Hd('Jour'), Hd('Séance'), Hd('Matière'), Hd('Professeur'), Hd('Statut'), Hd('Justification')]
    ];
    h.H.items.slice().reverse().forEach(function (r) {
      rows.push([{ v: fmtDate(r.date), s: 6 }, { v: jourOf(r.date), s: 3 }, { v: r.seance, s: 6 }, { v: r.matiere || '', s: 3 },
        { v: r.prof || '', s: 3 }, { v: r.statut, s: r.justif ? 10 : r.statut === 'Absent' ? 4 : 5 }, { v: r.justif || '', s: 3 }]);
    });
    if (!h.H.items.length) rows.push([{ v: 'Aucune absence ni retard sur cette période.', s: 8 }]);
    rows.push([]);
    rows.push([Hd('Matière'), Hd('Absences'), Hd('Retards'), Hd('Séances')]);
    h.H.matieres.forEach(function (m) {
      rows.push([{ v: m.matiere, s: 3 }, { v: m.abs || '', s: m.abs ? 4 : 6 }, { v: m.ret || '', s: m.ret ? 5 : 6 }, { v: m.seances, s: 6 }]);
    });
    var bytes = HodorXLSX.build([{ name: 'Historique', rows: rows, widths: [12, 11, 14, 24, 22, 10, 22], merges: ['A1:G1', 'A2:G2', 'A3:G3'], freeze: { row: 5, col: 0 } }]);
    var safe = String(h.student.name || ('N' + h.n)).replace(/[\\\/:*?"<>|]+/g, '').replace(/\s+/g, '_');
    downloadBlob('Historique_' + h.classe + '_' + h.n + '_' + safe + '.xlsx', bytes,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  /* ---------- Billet d'excuse (imprimé par la direction, bilingue) ---------- */


  /** Prépare le contenu d'un billet pour les absences/retards de l'élève entre from et to (inclus). */
  function billetData(h, from, to) {
    var items = h.H.items.filter(function (r) { return r.date >= from && r.date <= to; })
      .sort(function (a, b) { return a.date.localeCompare(b.date) || a.seance.localeCompare(b.seance); });
    if (!items.length) return null;
    var byDay = {}, motifs = {};
    items.forEach(function (r) {
      (byDay[r.date] = byDay[r.date] || []).push(r);
      if (r.justif) motifs[r.justif] = true;
    });
    var abs = items.filter(function (r) { return r.statut === 'Absent'; }).length;
    return {
      items: items, abs: abs, ret: items.length - abs,
      first: items[0].date, last: items[items.length - 1].date,
      days: Object.keys(byDay).sort().map(function (d) { return { date: d, rows: byDay[d] }; }),
      motif: Object.keys(motifs).join(' ; ')
    };
  }

  var MOTIF_AUTRE = '__autre', MOTIF_RETIRER = '__retirer';
  var MOTIFS_DEFAUT = ['Certificat médical', 'Maladie (sans certificat)', 'Raison familiale', 'Décès dans la famille',
    'Convocation officielle', 'Rendez-vous médical', 'Problème de transport', 'Intempéries',
    'Autorisation de la direction', 'Retard justifié par les parents'];

  /** Motifs de la colonne « Motif » de l'onglet Motifs (envoyés au login), sinon la liste par défaut. */
  function motifList() {
    var m = state.profile && state.profile.motifs;
    return m && m.length ? m : MOTIFS_DEFAUT;
  }

  /** Motif choisi dans la barre de justification : texte, '' (retirer) ou null (rien de choisi / texte libre vide). */
  function chosenMotif() {
    var sel = $('jMotif');
    if (!sel) return null;
    if (sel.value === MOTIF_RETIRER) return '';
    if (sel.value === MOTIF_AUTRE) return $('jAutre').value.trim() || null;
    return sel.value || null;
  }

  /** Petit billet (1/8 de feuille A4, 105 × 74 mm). */
  function billetHtml(b) {
    var school = CFG.SCHOOL_FR || 'Lycée Al Baroudi', schoolAr = CFG.SCHOOL_AR || 'ثانوية البارودي';
    var periode = b.first === b.last ? (b.jour ? b.jour + ' ' : '') + fmtDate(b.first) :
      'du ' + fmtDate(b.first) + ' au ' + fmtDate(b.last);
    var heures = [b.abs ? b.abs + ' h d\'absence' : '', b.ret ? b.ret + ' retard' + (b.ret > 1 ? 's' : '') : ''].filter(Boolean).join(' · ');
    var box = function (on) { return on ? '☒' : '☐'; };
    return '<div class="billet">' +
      '<div class="b-head"><span>' + esc(school) + '</span><span dir="rtl">' + esc(schoolAr) + '</span></div>' +
      (b.abs ? '<div class="b-title">Billet d\'excuse · <span dir="rtl">ورقة تبرير الغياب</span></div>' :
        '<div class="b-title">Billet d\'entrée · <span dir="rtl">ورقة الدخول</span></div>') +
      '<div class="b-name">' + esc(b.name) + '</div>' +
      '<div class="b-line">' + esc(b.classe) + ' · N° ' + esc(b.n) + (b.massar ? ' · Massar ' + esc(b.massar) : '') + '</div>' +
      '<div class="b-line b-type">' + box(b.abs) + ' Absence <span dir="rtl">غياب</span> &nbsp; ' + box(b.ret) + ' Retard <span dir="rtl">تأخر</span></div>' +
      '<div class="b-line"><b>Date :</b> ' + esc(periode) + (b.heure ? ' &nbsp; <b>Arrivée :</b> ' + esc(b.heure) : '') + '</div>' +
      '<div class="b-line"><b>Total :</b> ' + esc(heures) + '</div>' +
      (b.matiere ? '<div class="b-line"><b>Matière :</b> ' + esc(b.matiere) + '</div>' : '') +
      '<div class="b-line"><b>Motif :</b> ' + (b.motif ? esc(b.motif) : '<span class="b-dots"></span>') + '</div>' +
      '<div class="b-auth">Autorisé(e) à rentrer en classe · <span dir="rtl">يُسمح بالدخول إلى القسم</span></div>' +
      '<div class="b-sign"><span>Le ' + fmtDate(b.le) + '</span><span class="b-sig">Le Surveillant général<br><span dir="rtl">الحارس العام</span></span></div>' +
    '</div>';
  }

  var BILLETS_PAR_FEUILLE = 8;

  /** Ajoute un billet à la feuille en cours (8 par feuille A4). */
  function printBillet(from, to) {
    var h = state.hist;
    if (!h) return;
    $('hError').textContent = '';
    if (!from || !to || from > to) { $('hError').textContent = 'Période invalide.'; return; }
    var B = billetData(h, from, to);
    if (!B) { $('hError').textContent = 'Aucune absence sur cette période.'; return; }
    var st = h.student || {};
    var c = chosenMotif();
    var motif = c || B.motif;   // motif choisi, sinon celui déjà enregistré
    var heure = B.ret && B.first === B.last && $('jHeure') ? $('jHeure').value : '';
    addBillet({ name: st.name || ('N° ' + h.n), classe: h.classe, n: h.n, massar: st.massar || '',
                first: B.first, last: B.last, jour: jourOf(B.first) || '', heure: heure, abs: B.abs, ret: B.ret, motif: motif, le: today() });
  }

  function addBillet(b) {
    var list = state.billets = state.billets || [];
    if (list.length >= BILLETS_PAR_FEUILLE) { toast('Feuille pleine (8 billets) : imprimez-la d\'abord.', 'err'); return; }
    list.push(b);
    renderBilletBar();
    toast('Billet ajouté (' + list.length + '/' + BILLETS_PAR_FEUILLE + ')', 'ok');
  }

  function renderBilletBar() {
    var n = (state.billets || []).length;
    $('billetBar').classList.toggle('hidden', !n);
    $('billetCount').textContent = '🧾 ' + n + '/' + BILLETS_PAR_FEUILLE + ' billet' + (n > 1 ? 's' : '');
  }

  function printBilletSheet() {
    var list = state.billets || [];
    if (!list.length) return;
    var cells = list.map(billetHtml);
    while (cells.length < BILLETS_PAR_FEUILLE) cells.push('<div class="billet empty"></div>');
    $('printArea').innerHTML = '<div class="billets">' + cells.join('') + '</div>';
    setTimeout(function () { window.print(); }, 50);
  }

  function clearBillets() {
    state.billets = [];
    renderBilletBar();
  }


  /* ================================================================ */
  /* Avis internes                                                    */
  /* ================================================================ */

  var AVIS_RED = ['Urgent'];
  var AVIS_BLUE = ['Note ministérielle', 'Note interne'];
  /** Ordre d'importance : urgent, puis notes, puis le reste. */
  function avisRank(t) { return AVIS_RED.indexOf(t) >= 0 ? 2 : AVIS_BLUE.indexOf(t) >= 0 ? 1 : 0; }
  var AVIS_ICON = { 'Avis': '📣', 'Note ministérielle': '📌', 'Note interne': '📌', 'Urgent': '⚠', 'Rappel cahier': '📘' };

  function avisClass(t) { return AVIS_RED.indexOf(t) >= 0 ? ' red' : AVIS_BLUE.indexOf(t) >= 0 ? ' blue' : t === 'Rappel cahier' ? ' amber' : ''; }
  function avisPourLabel(p) { return p.indexOf('Prof:') === 0 ? '✉ ' + p.slice(5) : p === 'Professeurs' ? 'Tous les professeurs' : p === 'Tous' ? 'Tout le monde' : p; }

  /** Avis non lus, en haut de chaque écran : urgent en rouge, notes en bleu. */
  function renderAvis() {
    var seen = readJSON(LS.avisVus, []);
    var list = ((state.profile && state.profile.avis) || []).filter(function (a) { return seen.indexOf(a.id) < 0; });
    list.sort(function (a, b) { return avisRank(b.type) - avisRank(a.type); });
    var box = $('avisBox');
    if (state.tab === 'Jour' && !state.avisOpen && list.length) {
      var red = list.filter(function (a) { return avisRank(a.type) === 2; }).length;
      var blue = list.filter(function (a) { return avisRank(a.type) === 1; }).length;
      var parts = [];
      if (red) parts.push(red + ' urgent' + (red > 1 ? 's' : ''));
      if (blue) parts.push(blue + ' note' + (blue > 1 ? 's' : ''));
      box.innerHTML = '<button type="button" class="notice avis av-more' + (red ? ' red' : blue ? ' blue' : '') + '">' +
        '<span class="av-txt">' + (red ? '⚠' : blue ? '📌' : '📣') + ' <b>' + list.length + ' avis non lu' + (list.length > 1 ? 's' : '') + '</b>' +
        (parts.length ? ' · dont ' + parts.join(', ') : '') + '</span><span class="av-go">Voir ›</span></button>';
      box.classList.remove('hidden');
      return;
    }
    box.innerHTML = list.map(function (a) {
      var t = a.type || 'Avis', perso = String(a.pour || '').indexOf('Prof:') === 0;
      return '<div class="notice avis' + avisClass(t) + '"><div><span class="av-kind">' + (AVIS_ICON[t] || '📣') + ' ' +
        esc(perso ? (t === 'Avis' ? 'Message personnel' : t + ' · message personnel') : t) + '</span>' + esc(a.message) +
        '<small>' + esc(a.par) + ' · ' + fmtDate(a.date) + '</small>' +
        (a.fichier ? '<button type="button" class="btn-outline av-doc" data-avfile="' + esc(a.id) + '">📄 Ouvrir la note jointe</button>' : '') + '</div>' +
        '<button type="button" class="btn-link av-ok" data-avis="' + esc(a.id) + '">Lu ✓</button></div>';
    }).join('');
    box.classList.toggle('hidden', !list.length || !state.profile);
  }

  function loadAvis() {
    if (!$('avDu').value) $('avDu').value = today();
    var box = $('avList');
    box.innerHTML = '<p class="muted">Chargement…</p>';
    if (!$('avProf').options.length) {
      api('profs').then(function (res) {
        $('avProf').innerHTML = res.profs.filter(function (p) { return p.role === 'prof'; }).map(function (p) {
          return '<option value="' + esc(p.name) + '">' + esc(p.name) + (p.matiere ? ' — ' + esc(p.matiere) : '') + '</option>';
        }).join('');
      }).catch(function () {});
    }
    api('avis').then(function (res) {
      var t = today();
      state.avisDir = res.avis;
      box.innerHTML = res.avis.length ? res.avis.map(function (a) {
        var fini = a.jusqua && a.jusqua < t, lus = a.lus || [];
        return '<div class="card avis-item' + avisClass(a.type) + (fini ? ' past' : '') + '">' +
          '<span class="av-kind">' + (AVIS_ICON[a.type] || '📣') + ' ' + esc(a.type || 'Avis') + '</span><p>' + esc(a.message) + '</p>' +
          (a.fichier ? '<button type="button" class="btn-outline av-doc" data-avfile="' + esc(a.id) + '">📄 ' + esc(a.fichier) + '</button>' : '') +
          '<div class="row"><span class="muted small">' + esc(avisPourLabel(a.pour)) + ' · ' + fmtDate(a.date) +
          (a.jusqua ? ' → ' + fmtDate(a.jusqua) : '') + ' · ' + esc(a.par) + (fini ? ' · terminé' : '') + '</span>' +
          '<button type="button" class="btn-link" data-delavis="' + esc(a.id) + '">Supprimer</button></div>' +
          (lus.length ? '<details class="av-lus"><summary>👁 Lu par ' + lus.length + '</summary>' +
            lus.map(function (l) { return esc(l.prof) + ' <span class="muted">(' + esc(l.le) + ')</span>'; }).join('<br>') + '</details>'
            : '<p class="muted small">Pas encore lu</p>') + '</div>';
      }).join('') : '<p class="muted">Aucun avis publié.</p>';
    }).catch(function (err) { dirError(box, err); });
  }

  function avisType() {
    var b = document.querySelector('#avTypes .av-type.sel');
    return b ? b.getAttribute('data-avt') : 'Avis';
  }

  function sendAvis(o) {
    return api('saveAvis', o).then(function (res) { refreshProfile(false); return res; });
  }

  function onAvisPublish() {
    var msg = $('avMsg').value.trim();
    if (!msg) { toast('Écrivez le message.', 'warn'); return; }
    var pour = $('avPour').value;
    if (pour === '__prof') {
      if (!$('avProf').value) { toast('Choisissez le professeur.', 'warn'); return; }
      pour = 'Prof:' + $('avProf').value;
    }
    var o = { message: msg, pour: pour, type: avisType(), date: $('avDu').value || today(), jusqua: $('avAu').value };
    if (state.avFile) o.fichier = { type: state.avFile.type, name: state.avFile.name, data: state.avFile.data };
    $('avBtn').disabled = true;
    sendAvis(o)
      .then(function () {
        $('avMsg').value = '';
        clearAvFile();
        toast('Publié ✓', 'ok');
        loadAvis();
      }).catch(function (err) { toast(err.network ? 'Pas de connexion.' : err.message, 'err'); })
      .finally(function () { $('avBtn').disabled = false; });
  }

  function clearAvFile() {
    state.avFile = null;
    $('avFile').value = '';
    $('avFileLbl').textContent = '📎 Joindre la note (PDF ou photo) · إرفاق المذكرة';
    $('avPreview').innerHTML = '';
  }

  function onAvFile() {
    var f = $('avFile').files[0];
    state.avFile = null;
    if (!f) { clearAvFile(); return; }
    $('avFileLbl').textContent = 'Préparation…';
    readCertFile(f).then(function (r) {
      state.avFile = r;
      $('avFileLbl').textContent = '✓ ' + (r.type === 'application/pdf' ? 'PDF joint' : 'Photo jointe') + ' · changer';
      $('avPreview').innerHTML = (r.preview ? '<img class="ce-prev" alt="Aperçu" src="' + r.preview + '">' : '<p class="small">📄 ' + esc(r.name) + '</p>') +
        '<button type="button" class="btn-link" id="avFileDel">Retirer la pièce jointe</button>';
    }).catch(function (err) { clearAvFile(); toast(err.message, 'err', 4000); });
  }

  /* ---------- Équipe : suivi des professeurs (censeur, directeur) ---------- */

  var MSG_CAHIER = 'Merci d\'apporter votre cahier de textes au bureau du censeur pour le visa.';

  function openEquipe() {
    if (!$('eqFrom').value) { $('eqFrom').value = schoolYearStart(); $('eqTo').value = today(); }
    loadEquipe();
  }

  function eqBar(v, max, label) {
    var pct = max ? Math.round(v * 100 / max) : 0;
    var cls = !max ? 'none' : pct >= 80 ? 'ok' : pct >= 50 ? 'mid' : 'low';
    return '<div class="eq-bar ' + cls + '"><div class="eq-bar-l"><span>' + label + '</span><b>' + (max ? v + '/' + max + ' · ' + pct + ' %' : '—') + '</b></div>' +
      '<div class="eq-track"><i style="width:' + pct + '%"></i></div></div>';
  }

  function loadEquipe() {
    var out = $('eqOut');
    out.innerHTML = '<p class="muted">Chargement…</p>';
    api('equipe', { from: $('eqFrom').value, to: $('eqTo').value }).then(function (res) {
      state.equipe = res;
      out.innerHTML = res.profs.length ? res.profs.map(function (p, i) {
        return '<div class="eq-card" data-eq="' + i + '">' +
          '<div class="eq-head"><div><b>' + esc(p.name) + '</b>' + (p.matiere ? '<span class="eq-mat">' + esc(p.matiere) + '</span>' : '') + '</div>' +
          '<button type="button" class="btn-small" data-eqmsg="' + i + '">✉ Message</button></div>' +
          '<p class="eq-info"><span>🏫 ' + esc(p.classes.join(', ') || 'Aucune classe') + '</span>' +
          '<span>🚪 ' + esc(p.salles.join(', ') || 'Salle non indiquée') + '</span>' +
          '<span>🕘 ' + p.heures + ' h / semaine</span></p>' +
          eqBar(p.remplis, p.appels, 'Cahier rempli') + eqBar(p.vises, p.remplis, 'Visé') +
          '<p class="muted small">' + (p.dernier ? 'Dernier cahier : ' + fmtDate(p.dernier) : 'Aucun cahier rempli') +
          (p.dernierVisa ? ' · dernier visa : ' + esc(p.dernierVisa) : '') + '</p>' +
          '<div class="eq-msg hidden"><textarea rows="3" maxlength="500">' + esc(MSG_CAHIER) + '</textarea>' +
          '<div class="export-row"><button type="button" class="btn-outline" data-eqcancel="' + i + '">Annuler</button>' +
          '<button type="button" class="btn-primary" data-eqsend="' + i + '">Envoyer à ' + esc(p.name) + '</button></div></div></div>';
      }).join('') : '<p class="muted">Aucun professeur.</p>';
    }).catch(function (err) { dirError(out, err); });
  }

  function onEquipeClick(ev) {
    var t = ev.target, card = t.closest('.eq-card');
    if (!card || !state.equipe) return;
    var p = state.equipe.profs[Number(card.getAttribute('data-eq'))], box = card.querySelector('.eq-msg');
    if (t.hasAttribute('data-eqmsg')) { box.classList.toggle('hidden'); if (!box.classList.contains('hidden')) box.querySelector('textarea').focus(); }
    if (t.hasAttribute('data-eqcancel')) box.classList.add('hidden');
    if (t.hasAttribute('data-eqsend')) {
      var msg = box.querySelector('textarea').value.trim();
      if (!msg) return;
      t.disabled = true;
      sendAvis({ message: msg, pour: 'Prof:' + p.name, type: /cahier/i.test(msg) ? 'Rappel cahier' : 'Avis', date: today(), jusqua: shiftDate(today(), 7) })
        .then(function () { box.classList.add('hidden'); t.disabled = false; toast('Message envoyé à ' + p.name + ' ✓', 'ok'); })
        .catch(function (err) { t.disabled = false; toast(err.network ? 'Pas de connexion.' : err.message, 'err'); });
    }
  }

  function onEquipeAll() {
    var msg = prompt('Message à tous les professeurs :', MSG_CAHIER);
    if (!msg || !msg.trim()) return;
    sendAvis({ message: msg.trim(), pour: 'Professeurs', type: 'Rappel cahier', date: today(), jusqua: shiftDate(today(), 7) })
      .then(function () { toast('Rappel envoyé à tous les professeurs ✓', 'ok'); })
      .catch(function (err) { toast(err.network ? 'Pas de connexion.' : err.message, 'err'); });
  }

  function shiftDate(d, n) {
    var p = d.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
  }

  /* ================================================================ */
  /* Rapports de comportement                                         */
  /* ================================================================ */

  var TYPES_COMPORT = ['Bavardage', 'Téléphone', 'Insolence', 'Refus de travailler', 'Triche', 'Violence',
    'Matériel oublié', 'Retards répétés', 'Autre', 'Positif'];

  function hhmm() { var p = casaParts(); return p.hour + ':' + p.minute; }

  function classOptions(sel, withAll) {
    var names = ((state.profile && state.profile.classes) || []).map(function (c) { return c.name; });
    var cur = sel.value;
    sel.innerHTML = (withAll ? '<option value="">Toutes</option>' : '') + byNiveau(names).map(function (g) {
      return '<optgroup label="' + esc(g.niveau) + '">' + g.classes.map(function (c) {
        return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
    if (cur && (withAll || names.indexOf(cur) >= 0)) sel.value = cur;
  }

  function eleveOptions(sel, classe) {
    var c = ((state.profile && state.profile.classes) || []).filter(function (x) { return x.name === classe; })[0];
    sel.innerHTML = (c ? c.students : []).map(function (st) {
      return '<option value="' + st.n + '">' + st.n + '. ' + esc(st.name) + '</option>';
    }).join('');
  }

  function studentByN(classe, n) {
    var c = ((state.profile && state.profile.classes) || []).filter(function (x) { return x.name === classe; })[0];
    return (c && c.students.filter(function (s) { return String(s.n) === String(n); })[0]) || { n: n, name: 'N° ' + n, massar: '' };
  }

  function openRapports() {
    if (!$('rTypes').children.length) {
      $('rTypes').innerHTML = TYPES_COMPORT.map(function (t) {
        return '<button type="button" class="chip-btn' + (t === 'Positif' ? ' pos' : '') + '" data-type="' + esc(t) + '">' +
          (t === 'Positif' ? '★ ' : '') + esc(t) + '</button>';
      }).join('');
    }
    classOptions($('rClasse'));
    if (!$('rClasse').value) $('rClasse').value = $('selClasse').value;
    eleveOptions($('rEleve'), $('rClasse').value);
    $('rDate').value = today();
    $('rDate').max = today();
    $('rHeure').value = hhmm();
    loadRapports();
  }

  function setRType(t) {
    state.rType = t;
    document.querySelectorAll('#rTypes .chip-btn').forEach(function (b) { b.classList.toggle('sel', b.getAttribute('data-type') === t); });
    $('rGravWrap').classList.toggle('hidden', t === 'Positif');
    if (t === 'Positif') $('rMesure').value = 'Félicitations';
  }

  function setRGrav(g) {
    state.rGrav = g;
    document.querySelectorAll('#rGrav .seg-btn').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-g') === g); });
  }

  function onRapportSend() {
    $('rError').textContent = '';
    if (!$('rEleve').value) { $('rError').textContent = 'Choisissez un élève.'; return; }
    if (!state.rType) { $('rError').textContent = 'Choisissez le type.'; return; }
    if (state.rType !== 'Positif' && !state.rGrav) { $('rError').textContent = 'Choisissez la gravité.'; return; }
    if (!$('rDesc').value.trim()) { $('rError').textContent = 'Décrivez ce qui s\'est passé.'; return; }
    var btn = $('rSend');
    btn.disabled = true;
    api('saveRapport', {
      id: uuid(), classe: $('rClasse').value, n: Number($('rEleve').value), date: $('rDate').value || today(),
      heure: $('rHeure').value || hhmm(), type: state.rType, gravite: state.rGrav || '',
      description: $('rDesc').value.trim(), mesure: $('rMesure').value
    }).then(function () {
      toast('Rapport envoyé ✓', 'ok');
      $('rDesc').value = '';
      setRType(null); setRGrav(null);
      $('rMesure').value = 'Aucune';
      loadRapports();
    }).catch(function (err) {
      $('rError').textContent = err.network ? 'Le rapport nécessite une connexion Internet.' : err.message;
    }).finally(function () { btn.disabled = false; });
  }

  function loadRapports() {
    var box = $('rList');
    box.innerHTML = '<p class="muted">Chargement…</p>';
    api('rapports', { from: schoolYearStart() }).then(function (res) {
      state.rapports = res.rapports;
      renderRapports();
    }).catch(function (err) {
      if (err.auth) { logout(true); return; }
      box.innerHTML = '<p class="muted">' + (err.network ? 'Connexion nécessaire.' : esc(err.message)) + '</p>';
    });
  }

  function gravClass(g) { return g === 'Grave' ? 'absent' : g === 'Moyen' ? 'retard' : g === 'Positif' ? 'ok' : 'info'; }

  /** Dans la fiche de l'élève : cases « Traité » et « Archiver » en un geste. */
  function rapportFicheActions(r) {
    if (!can('traiter')) return '';
    var id = esc(r.id), tr = r.statut === 'Traité' || r.statut === 'Archivé';
    return '<div class="rap-fa">' +
      '<button type="button" class="rap-box' + (tr ? ' on' : '') + '" data-rapf="' + (tr ? 'Vu' : 'Traité') + '" data-id="' + id + '"' + (r.statut === 'Archivé' ? ' disabled' : '') + '>' +
        (tr ? '☑' : '☐') + ' Traité</button>' +
      (r.statut === 'Archivé'
        ? '<button type="button" class="rap-box arch on" data-rapf="Traité" data-id="' + id + '">🗄 Archivé · rétablir</button>'
        : '<button type="button" class="rap-box arch" data-rapf="Archivé" data-id="' + id + '">🗄 Archiver</button>') +
      '</div>';
  }

  function rapportHtml(r, actions) {
    return '<div class="rap-item g-' + gravClass(r.gravite) + (r.statut === 'Archivé' ? ' arch' : '') + '">' +
      '<div class="row"><b>' + esc(r.name) + '</b><span class="chip ' + gravClass(r.gravite) + '">' + esc(r.type) +
        (r.type !== 'Positif' ? ' · ' + esc(r.gravite) : '') + '</span></div>' +
      '<div class="muted small">' + esc(r.classe) + ' · N° ' + esc(r.n) + ' · ' + fmtDate(r.date) + ' ' + esc(r.heure) +
        ' · ' + esc(r.auteur) + '</div>' +
      '<p class="rap-desc">' + esc(r.description) + '</p>' +
      (r.mesure && r.mesure !== 'Aucune' ? '<div class="muted small">Mesure : ' + esc(r.mesure) + '</div>' : '') +
      '<div class="rap-foot"><span class="tag st-' + esc(r.statut).toLowerCase() + '">' + esc(r.statut) + '</span>' +
        (r.suivi ? ' <span class="muted small">' + esc(r.suivi) + '</span>' : '') + '</div>' +
      (actions === 'fiche' ? rapportFicheActions(r) : '') +
      (actions === true && can('traiter') ? '<div class="hist-actions">' +
        (r.statut === 'Nouveau' ? '<button type="button" class="btn-link" data-rap="Vu" data-id="' + esc(r.id) + '">✓ Vu</button>' : '') +
        (r.statut !== 'Traité' && r.statut !== 'Archivé' ? '<button type="button" class="btn-link" data-rap="Traité" data-id="' + esc(r.id) + '">Traité…</button>' : '') +
        (r.statut === 'Traité' ? '<button type="button" class="btn-link" data-rap="Archivé" data-id="' + esc(r.id) + '">🗄 Archiver</button>' : '') +
        (r.statut === 'Archivé' ? '<button type="button" class="btn-link" data-rap="Traité" data-id="' + esc(r.id) + '" data-noprompt="1">↩ Désarchiver</button>' : '') +
        '<button type="button" class="btn-link" data-rapconv="' + esc(r.id) + '">✉ Convoquer</button>' +
        '<button type="button" class="btn-link" data-rapfiche="' + esc(r.id) + '">Fiche élève</button></div>' : '') +
    '</div>';
  }

  function renderRapports() {
    var f = $('rFiltre').value;
    var list = (state.rapports || []).filter(function (r) { return f ? r.statut === f : r.statut !== 'Archivé'; });
    if (isStaff()) {
      var rank = function (r) { return (r.statut === 'Nouveau' ? 0 : 2) + (r.gravite === 'Grave' ? 0 : 1); };
      list = list.slice().sort(function (a, b) { return rank(a) - rank(b) || (b.date + b.heure).localeCompare(a.date + a.heure); });
    }
    $('rList').innerHTML = list.length ? list.map(function (r) { return rapportHtml(r, true); }).join('') :
      '<p class="muted center">Aucun rapport.</p>';
  }

  function onRapportAction(ev) {
    var t = ev.target, id;
    var find = function (x) { return (state.rapports || []).filter(function (r) { return r.id === x; })[0]; };
    if ((id = t.getAttribute('data-id')) && t.getAttribute('data-rap')) {
      var statut = t.getAttribute('data-rap');
      var suivi = null;
      if (statut === 'Traité' && !t.getAttribute('data-noprompt')) {
        suivi = prompt('Suivi (facultatif) : ce qui a été fait', (find(id) || {}).suivi || '');
        if (suivi === null) return;
      }
      api('traiterRapport', { id: id, statut: statut, suivi: suivi }).then(function () {
        toast('Enregistré ✓', 'ok');
        loadRapports();
      }).catch(function (err) { toast(err.network ? 'Pas de connexion.' : err.message, 'err'); });
    } else if ((id = t.getAttribute('data-rapconv'))) {
      var r = find(id);
      if (r) openConvModal(null, { classe: r.classe, n: r.n, motif: 'Comportement', detail: r.type + ' le ' + fmtDate(r.date) + ' : ' + r.description.slice(0, 200) });
    } else if ((id = t.getAttribute('data-rapfiche'))) {
      var r2 = find(id);
      if (r2) openHist({ classe: r2.classe, n: r2.n });
    }
  }

  /** Bandeau « rapports graves à traiter » sur l'écran Aujourd'hui. */
  function loadRapAlert() {
    var box = $('dashRap');
    if (!box) return;
    box.innerHTML = '';
    if (!can('traiter')) return;
    api('rapports', { from: schoolYearStart() }).then(function (res) {
      var nouveaux = res.rapports.filter(function (r) { return r.statut === 'Nouveau'; });
      var graves = nouveaux.filter(function (r) { return r.gravite === 'Grave'; }).length;
      if (!nouveaux.length) return;
      box.innerHTML = '<button type="button" class="notice rap-alert" id="dashRapBtn">⚠ ' + nouveaux.length +
        ' rapport(s) à traiter' + (graves ? ' dont <b>' + graves + ' grave(s)</b>' : '') + ' →</button>';
    }).catch(function () { /* silencieux */ });
  }

  /* ================================================================ */
  /* Cahier de textes (censeur / directeur)                             */
  /* ================================================================ */

  function openCahier() {
    if (!$('cahFrom').value) $('cahFrom').value = weekStart(today());
    if (!$('cahTo').value) $('cahTo').value = today();
    classOptions($('cahClasse'), true);
    loadCahier();
  }

  /** Billets digitaux de la classe pour ce jour (envoyés par la surveillance). */
  function showBillets(list, k) {
    state.billetsAppel = list;
    var box = $('billetsBox');
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML = list.map(function (b) {
      var ret = b.type === 'Retard';
      return '<div class="bil-digit' + (ret ? '' : ' exc') + (b.recuPar ? ' recu' : '') + '">' +
        '<div class="bd-head"><span class="bd-tag ' + (ret ? 'r' : 'a') + '">🧾 ' + (ret ? 'Billet d\'entrée · ورقة الدخول' : 'Billet d\'excuse · ورقة التبرير') + '</span>' +
        '<span class="muted small">' + esc(b.heure) + '</span></div>' +
        '<div class="bd-name">' + esc(b.name) + ' <span class="muted small">N° ' + esc(b.n) + '</span></div>' +
        '<div class="small">' + esc(b.periode || '') + (b.matiere ? ' · ' + esc(b.matiere) : '') + '</div>' +
        '<div class="small"><b>Motif :</b> ' + (b.motif ? esc(b.motif) : '—') + '</div>' +
        '<div class="bd-foot"><span class="muted small">Autorisé par ' + esc(b.par) + '</span>' +
        (b.recuPar ? '<span class="bd-ok">✔ Reçu' + (b.recuPar !== (state.profile && state.profile.name) ? ' par ' + esc(b.recuPar) : '') + '</span>'
          : '<button type="button" class="btn-small" data-recu="' + esc(b.id) + '">✔ Reçu</button>') + '</div></div>';
    }).join('');
  }

  function onBilletRecu(ev) {
    var btn = ev.target.closest('[data-recu]');
    if (!btn) return;
    var id = btn.getAttribute('data-recu');
    btn.disabled = true;
    api('recuBillet', { id: id }).then(function (res) {
      (state.billetsAppel || []).forEach(function (b) { if (b.id === id) { b.recuPar = res.recuPar; b.recuLe = res.recuLe; } });
      showBillets(state.billetsAppel || []);
      toast('Billet reçu ✓', 'ok');
    }).catch(function (err) { btn.disabled = false; toast(err.network ? 'Pas de connexion.' : err.message, 'err'); });
  }

  /** Surveillance : envoie le billet de l'historique ouvert au(x) professeur(s) de la classe. */
  function sendBilletDigital(from, to) {
    var h = state.hist;
    if (!h) return;
    $('hError').textContent = '';
    if (!from || !to || from > to) { $('hError').textContent = 'Période invalide.'; return; }
    var B = billetData(h, from, to);
    if (!B) { $('hError').textContent = 'Aucune absence sur cette période.'; return; }
    var c = chosenMotif();
    var heure = $('jHeure') ? $('jHeure').value : '';
    var periode = B.abs ? (B.first === B.last ? 'Absent le ' + fmtDate(B.first) : 'Absent du ' + fmtDate(B.first) + ' au ' + fmtDate(B.last)) +
      ' (' + B.abs + ' h)' : 'Retard du ' + fmtDate(B.first) + (heure ? ' · arrivée ' + heure : '');
    api('billetDigital', { classe: h.classe, n: h.n, type: B.abs ? 'Absence' : 'Retard', periode: periode,
                           motif: c || B.motif || '', heure: heure || hhmm() }).then(function () {
      toast('📲 Billet envoyé au professeur de ' + h.classe, 'ok', 3500);
    }).catch(function (err) { $('hError').textContent = err.network ? 'Connexion nécessaire.' : err.message; });
  }

  function showCahierVisa(v) {
    var box = $('cahierVisa');
    if (!v) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    box.innerHTML = (v.vise ? '✅ <b>Visé · مؤشَّر عليه</b>' + (v.par ? ' par ' + esc(v.par) : '') +
        (v.le ? ' <span class="muted small">(' + fmtDate(v.le.slice(0, 10)) + ')</span>' : '') : '⏳ Pas encore visé') +
      (v.etat === 'Incomplet' ? '<div class="cah-inc-t">✎ <b>Incomplet · غير مكتمل</b> : à compléter</div>' :
        v.etat === 'Complet' ? '<div class="small">✔ Complet · مكتمل</div>' : '') +
      (v.remarque ? '<div class="small">💬 ' + (v.etat === 'Incomplet' ? '<b>À ajouter :</b> ' : '') + esc(v.remarque) + '</div>' : '');
    box.classList.remove('hidden');
  }

  var cah = { res: null, filter: 'liste' };

  function cahKey(c) { return c.date + '|' + c.seance + '|' + c.classe; }

  function loadCahier() {
    var box = $('cahOut');
    box.innerHTML = '<p class="muted">Chargement…</p>';
    api('cahier', { from: $('cahFrom').value, to: $('cahTo').value, classe: $('cahClasse').value }).then(function (res) {
      cah.res = res;
      renderCahier();
    }).catch(function (err) { dirError(box, err); });
  }

  function renderCahier() {
    var res = cah.res, box = $('cahOut');
    if (!res) return;
    var entries = res.entries || [], missing = res.missing || [];
    var aviser = entries.filter(function (c) { return !c.vise; });
    var incompl = entries.filter(function (c) { return c.etat === 'Incomplet'; });
    var nb = { liste: entries.length + missing.length, tous: entries.length, aviser: aviser.length, vises: entries.length - aviser.length, incomplets: incompl.length, vides: missing.length };
    var LBL = { liste: 'Liste', tous: 'Détail', aviser: 'À viser', vises: 'Visés', incomplets: 'Incomplets', vides: 'Non remplis' };
    Array.prototype.forEach.call($('cahFilter').children, function (b) {
      var f = b.getAttribute('data-f');
      b.classList.toggle('sel', f === cah.filter);
      b.textContent = LBL[f] + ' (' + nb[f] + ')';
    });
    var rate = function (a, b) { return b ? Math.round(a / b * 100) : 0; };
    var cls = function (r) { return r >= 90 ? 'good' : r >= 60 ? 'warn' : 'bad'; };
    var grid = function (c) {
      var j = jourOf(c.date) || '';
      return '<div class="cah-grid">' +
        '<div><small>Professeur</small><b>' + esc(c.prof || '—') + '</b></div>' +
        '<div><small>Matière</small><b>' + esc(c.matiere || '—') + '</b></div>' +
        '<div><small>Classe</small><b>' + esc(c.classe) + '</b></div>' +
        '<div><small>Séance</small><b>' + esc(j.slice(0, 3)) + (j ? '. ' : '') + fmtDate(c.date) + ' · ' + esc(c.seance.slice(0, 5)) + '</b></div></div>';
    };
    var html = '<h3>Suivi par professeur · تتبع الأساتذة</h3>' + (res.profs.length ? rcTable({ profs: res.profs.map(function (p) {
      var nr = Math.max(0, p.appels - p.remplis);
      return { name: p.name, matiere: p.matiere, appels: p.appels, remplis: p.remplis, vises: p.vises || 0, incomplets: p.incomplets || 0,
               nonRemplis: nr, etat: nr || p.incomplets ? 'En retard' : 'À jour' };
    }).sort(function (x, y) { return (x.etat === 'À jour') - (y.etat === 'À jour') || x.name.localeCompare(y.name); }) }) :
      '<p class="muted">Aucun appel sur cette période.</p>');

    if (cah.filter === 'liste') {
      html = cahListe(entries, missing) + html;
    } else if (cah.filter === 'vides') {
      html += '<h3>Séances sans cahier de textes</h3>' + (missing.length ? missing.map(function (c) {
        return '<div class="cah-card vide">' + grid(c) + '<div class="cah-st no">❌ Non rempli · <span dir="rtl">لم يُملأ</span></div></div>';
      }).join('') : '<p class="muted">Toutes les séances sont remplies. 👍</p>');
    } else {
      var list = cah.filter === 'aviser' ? aviser : cah.filter === 'vises' ? entries.filter(function (c) { return c.vise; }) :
        cah.filter === 'incomplets' ? incompl : entries;
      html += '<div class="list-head"><h3>Contenu des séances</h3>' + (aviser.length && cah.filter !== 'vises'
        ? '<button type="button" class="btn-small" data-cah="all">✔ Viser tout (' + aviser.length + ')</button>' : '') + '</div>' +
        (list.length ? list.map(function (c) {
          var k = esc(cahKey(c));
          var le = c.viseLe ? fmtDate(String(c.viseLe).slice(0, 10)) : '';
          return '<div class="cah-card' + (c.vise ? ' vise' : '') + (c.etat === 'Incomplet' ? ' inc' : c.etat === 'Complet' ? ' comp' : '') + '">' + grid(c) +
            '<div class="cah-txt"><small>Contenu de la séance · مضمون الحصة</small>' + esc(c.contenu) + '</div>' +
            '<div class="cah-row">' +
              '<button type="button" class="cah-box visa' + (c.vise ? ' on' : '') + '" data-cah="visa" data-k="' + k + '">' +
                (c.vise ? '<span class="cb">☑</span><span><b>Visé</b> le ' + le + (c.visePar ? '<small>' + esc(c.visePar) + '</small>' : '') + '</span>'
                        : '<span class="cb">☐</span><span><b>Non visé</b><small>غير مؤشَّر</small></span>') + '</button>' +
              '<button type="button" class="cah-box comp' + (c.etat === 'Complet' ? ' on' : '') + '" data-cah="etat" data-e="Complet" data-k="' + k + '">' +
                '<span class="cb">' + (c.etat === 'Complet' ? '☑' : '☐') + '</span><span><b>Complet</b><small>مكتمل</small></span></button>' +
              '<button type="button" class="cah-box inc' + (c.etat === 'Incomplet' ? ' on' : '') + '" data-cah="etat" data-e="Incomplet" data-k="' + k + '">' +
                '<span class="cb">' + (c.etat === 'Incomplet' ? '☑' : '☐') + '</span><span><b>Incomplet</b><small>à compléter · غير مكتمل</small></span></button>' +
            '</div>' +
            (c.remarque ? '<div class="small cah-rem">💬 ' + (c.etat === 'Incomplet' ? '<b>À ajouter :</b> ' : '') + esc(c.remarque) + '</div>' : '') +
            '<button type="button" class="btn-link small" data-cah="rem" data-k="' + k + '">💬 ' + (c.remarque ? 'Modifier la remarque' : 'Ajouter une remarque') + '</button>' +
            '</div>';
        }).join('') : '<p class="muted">' + (cah.filter === 'aviser' ? 'Tout est visé. 👍' : cah.filter === 'incomplets' ? 'Aucun cahier incomplet. 👍' : 'Rien d\'écrit sur cette période.') + '</p>');
    }
    box.innerHTML = html;
    renderRcCard();
  }

  /**
   * Vue simple : toutes les séances dans une seule liste, une ligne chacune, en couleur :
   * jaune = pas à jour (non rempli), rouge = non visé, bleu foncé = visé complet, bleu clair = incomplet.
   */
  var CAH_ST = {
    jaune: ['🟨', 'Pas à jour', 'غير محيَّن'], rouge: ['🟥', 'Non visé', 'غير مؤشَّر'],
    clair: ['🔹', 'Incomplet', 'غير مكتمل'], fonce: ['🟦', 'Visé · complet', 'مؤشَّر ومكتمل']
  };
  function cahStatut(c) {
    if (c.vide) return 'jaune';
    if (c.etat === 'Incomplet') return 'clair';
    if (!c.vise) return 'rouge';
    return 'fonce';
  }
  function cahListe(entries, missing) {
    var rows = entries.concat(missing.map(function (m) { return Object.assign({ vide: true }, m); }))
      .sort(function (a, b) { return (b.date + b.seance).localeCompare(a.date + a.seance) || a.classe.localeCompare(b.classe); });
    var count = { jaune: 0, rouge: 0, clair: 0, fonce: 0 };
    rows.forEach(function (c) { count[cahStatut(c)]++; });
    var leg = '<div class="cl-leg">' + ['rouge', 'jaune', 'clair', 'fonce'].map(function (k) {
      return '<span class="cl-l ' + k + '">' + CAH_ST[k][1] + ' <b>' + count[k] + '</b></span>';
    }).join('') + '</div>';
    var aviser = entries.filter(function (c) { return !c.vise && c.etat !== 'Incomplet'; }).length;
    return '<div class="list-head"><h3>Cahier de textes · دفتر النصوص</h3>' +
      (aviser ? '<button type="button" class="btn-small" data-cah="allc">✔ Tout viser complet (' + aviser + ')</button>' : '') + '</div>' + leg +
      (rows.length ? '<div class="cl-list">' + rows.map(function (c) {
        var st = cahStatut(c), k = esc(cahKey(c)), j = (jourOf(c.date) || '').slice(0, 3);
        return '<div class="cl-row ' + st + '"><div class="cl-m"><b>' + esc(c.prof || '—') + '</b><span>' + esc(c.matiere || '') + '</span>' +
          '<small>' + esc(j) + (j ? '. ' : '') + fmtDate(c.date).slice(0, 5) + ' · ' + esc(c.seance.slice(0, 5)) + ' · <b>' + esc(c.classe) + '</b></small>' +
          (c.vide ? '' : '<small class="cl-txt">' + esc(c.contenu) + '</small>') + '</div>' +
          '<div class="cl-r"><span class="cl-st">' + CAH_ST[st][1] + '<small>' + CAH_ST[st][2] + '</small></span>' +
          (c.vide ? '' : '<span class="cl-btns"><button type="button" class="cl-b ok' + (st === 'fonce' ? ' on' : '') + '" data-cah="vc" data-k="' + k + '" title="Visé complet">✔</button>' +
            '<button type="button" class="cl-b inc' + (st === 'clair' ? ' on' : '') + '" data-cah="vi" data-k="' + k + '" title="Incomplet">◐</button></span>') +
          '</div></div>';
      }).join('') + '</div>' : '<p class="muted">Aucune séance sur cette période.</p>') +
      '<p class="muted small">✔ = visé complet · ◐ = incomplet (le professeur est prévenu). « Détail » montre le contenu complet de chaque séance.</p>';
  }

  /* ---------- Rapport du censeur au directeur ---------- */

  function rcEtat(ajour) {
    return ajour ? '<span class="rc-et ok">✅ À jour<small>محيَّن</small></span>' : '<span class="rc-et ko">⚠ En retard<small>غير محيَّن</small></span>';
  }

  function rcTable(x, print) {
    if (!print) return '<div class="rc-list">' + x.profs.map(function (p) {
      var det = [];
      if (p.nonRemplis) det.push('<b class="bad-t">' + p.nonRemplis + ' non rempli' + (p.nonRemplis > 1 ? 's' : '') + '</b>');
      if (p.incomplets) det.push('<b class="bad-t">' + p.incomplets + ' incomplet' + (p.incomplets > 1 ? 's' : '') + '</b>');
      return '<div class="rc-prof ' + (p.etat === 'À jour' ? 'ok' : 'ko') + '"><div class="rc-p-h"><span><b>' + esc(p.name) + '</b><small>' + esc(p.matiere || '—') + '</small></span>' +
        rcEtat(p.etat === 'À jour') + '</div><div class="small">Remplis ' + p.remplis + '/' + p.appels + ' · Visés ' + p.vises +
        (det.length ? ' · ' + det.join(' · ') : '') + '</div>' + (p.note ? '<div class="small rc-n">💬 ' + esc(p.note) + '</div>' : '') + '</div>';
    }).join('') + '</div>';
    return '<table class="table rc-tab"><thead><tr><th>Professeur</th><th>Matière</th><th class="num">Remplis</th><th class="num">Visés</th>' +
      '<th class="num">Incompl.</th><th>État</th></tr></thead><tbody>' + x.profs.map(function (p) {
        var det = [];
        if (p.nonRemplis) det.push(p.nonRemplis + ' non rempli' + (p.nonRemplis > 1 ? 's' : ''));
        if (p.incomplets) det.push(p.incomplets + ' incomplet' + (p.incomplets > 1 ? 's' : ''));
        return '<tr><td><b>' + esc(p.name) + '</b>' + (p.note ? '<span class="sub">💬 ' + esc(p.note) + '</span>' : '') + '</td><td>' + esc(p.matiere || '—') +
          '</td><td class="num">' + p.remplis + '/' + p.appels + '</td><td class="num">' + p.vises + '</td><td class="num' + (p.incomplets ? ' bad-t' : '') + '">' + p.incomplets +
          '</td><td>' + rcEtat(p.etat === 'À jour') + (det.length ? '<span class="sub">' + det.join(', ') + '</span>' : '') + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  function rcPeriode(x) { return x.from === x.to ? 'du ' + fmtDate(x.from) : 'du ' + fmtDate(x.from) + ' au ' + fmtDate(x.to); }

  function renderRcCard() {
    var card = $('rcCard');
    var res = cah.res;
    card.classList.toggle('hidden', role() !== 'censeur' || !res);
    if (role() !== 'censeur' || !res) return;
    var late = (res.profs || []).filter(function (p) { return p.remplis < p.appels || p.incomplets; });
    $('rcNotes').innerHTML = late.length ? '<p class="small"><b>Observation par professeur en retard (facultatif)</b></p>' + late.map(function (p) {
      return '<label class="field rc-note"><span>' + esc(p.name) + (p.matiere ? ' · ' + esc(p.matiere) : '') + '</span>' +
        '<input type="text" maxlength="150" data-rcn="' + esc(p.name) + '" placeholder="Ex. : relancé le …"></label>';
    }).join('') : '<p class="small ok-text">✅ Tous les professeurs sont à jour sur cette période.</p>';
    $('rcSend').disabled = !(res.profs || []).length;
    if (state.rcFor !== res) { state.rcFor = res; loadRcSent(); }
  }

  function loadRcSent() {
    api('rapportsCenseur').then(function (r) {
      $('rcSent').innerHTML = r.rapports.length ? r.rapports.slice(0, 8).map(function (x) {
        var late = x.profs.filter(function (p) { return p.etat !== 'À jour'; }).length;
        return '<div class="rc-sent"><div><b>' + rcPeriode(x) + '</b><span class="muted small">Envoyé le ' + esc(fmtStamp(x.envoye)) + ' · ' +
          x.profs.length + ' professeurs · ' + late + ' en retard</span></div>' +
          (x.lu ? '<span class="ct-chip ok">Lu ✓</span>' : '<span class="ct-chip mid">Non lu</span>') + '</div>';
      }).join('') : '<p class="muted small">Aucun rapport envoyé.</p>';
    }).catch(function (err) {
      $('rcSent').innerHTML = /Action inconnue|pas à jour/.test(err.message || '') ? '<p class="small warn-text">Apps Script n\'est pas à jour.</p>' : '';
    });
  }

  function onRcSend() {
    var notes = {};
    Array.prototype.forEach.call($('rcNotes').querySelectorAll('[data-rcn]'), function (i) {
      if (i.value.trim()) notes[i.getAttribute('data-rcn')] = i.value.trim();
    });
    var from = $('cahFrom').value, to = $('cahTo').value;
    if (!confirm('Envoyer au directeur l\'état du cahier de textes ' + rcPeriode({ from: from, to: to }) + ' ?')) return;
    var btn = $('rcSend');
    btn.disabled = true;
    api('rapportCahier', { from: from, to: to, commentaire: $('rcCom').value.trim(), notes: notes }).then(function (r) {
      toast('Rapport envoyé au directeur ✓ (' + r.n + ' professeurs, ' + r.enRetard + ' en retard)', 'ok', 4000);
      $('rcCom').value = '';
      loadRcSent();
    }).catch(function (err) { toast(err.message, 'err', 5000); })
      .finally(function () { btn.disabled = false; });
  }

  /* ---------- Certificats médicaux ---------- */

  var CERT_CLS = { 'Reçu': 'mid', 'Validé': 'ok', 'Refusé': 'ko' };
  function certPeriode(c) { return c.du === c.au ? 'le ' + fmtDate(c.du) : 'du ' + fmtDate(c.du) + ' au ' + fmtDate(c.au); }

  function openCertCard() {
    if (!$('ceDu').value) { $('ceDu').value = today(); $('ceAu').value = today(); }
    $('ceModal').classList.remove('hidden');
    loadMesCertifs();
  }

  function loadMesCertifs() {
    if (!state.profile) return;
    api('certificats').then(function (r) {
      var mine = r.certificats.filter(function (c) { return c.prof === state.profile.name; });
      var last = mine[0];
      $('mjCertStat').textContent = last ? 'Dernier certificat (' + certPeriode(last) + ') : ' +
        (last.statut === 'Reçu' ? 'envoyé, en attente' : last.statut.toLowerCase()) : '';
      $('ceList').innerHTML = mine.length ? '<h4>Mes dépôts</h4>' + mine.slice(0, 10).map(function (c) {
        return '<div class="ce-item"><div><b>' + esc(c.motif) + '</b><span class="muted small">' + certPeriode(c) + ' · déposé le ' + esc(fmtStamp(c.depose)) + '</span>' +
          (c.statut !== 'Reçu' && c.par ? '<span class="small">' + esc(c.statut) + ' par ' + esc(c.par) + (c.le ? ' le ' + esc(fmtStamp(c.le)) : '') + '</span>' : '') + '</div>' +
          '<span class="ct-chip ' + (CERT_CLS[c.statut] || 'mid') + '">' + (c.statut === 'Reçu' ? 'Envoyé ✓' : esc(c.statut)) + '</span></div>';
      }).join('') : '';
    }).catch(function () { $('ceList').innerHTML = ''; });
  }

  /** Photo réduite (1600 px, JPEG) pour un envoi rapide ; PDF tel quel. */
  function readCertFile(file) {
    return new Promise(function (resolve, reject) {
      if (file.type === 'application/pdf') {
        if (file.size > 6 * 1024 * 1024) { reject(new Error('PDF trop lourd (maximum 6 Mo).')); return; }
        var fr = new FileReader();
        fr.onload = function () { resolve({ type: 'application/pdf', name: file.name, data: String(fr.result).split(',')[1], preview: null }); };
        fr.onerror = function () { reject(new Error('Lecture du fichier impossible.')); };
        fr.readAsDataURL(file);
        return;
      }
      if (!/^image\//.test(file.type)) { reject(new Error('Choisissez une photo ou un PDF.')); return; }
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, 1600 / Math.max(img.width, img.height));
        var cv = document.createElement('canvas');
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        var cx = cv.getContext('2d');
        cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
        cx.drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        var du = cv.toDataURL('image/jpeg', 0.75);
        resolve({ type: 'image/jpeg', name: (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg', data: du.split(',')[1], preview: du });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Image illisible.')); };
      img.src = url;
    });
  }

  function onCertFile() {
    var f = $('ceFile').files[0];
    state.certFile = null;
    $('cePreview').innerHTML = '';
    if (!f) { $('ceFileLbl').textContent = '📷 Prendre une photo ou choisir un fichier'; return; }
    $('ceFileLbl').textContent = '⏳ Préparation…';
    readCertFile(f).then(function (x) {
      state.certFile = x;
      $('ceFileLbl').textContent = '✓ ' + (x.type === 'application/pdf' ? f.name : 'Photo prête') + ' · changer';
      $('cePreview').innerHTML = x.preview ? '<img class="ce-prev" alt="Aperçu du certificat" src="' + x.preview + '">' : '<p class="small">📄 ' + esc(f.name) + '</p>';
    }).catch(function (err) {
      $('ceFileLbl').textContent = '📷 Prendre une photo ou choisir un fichier';
      toast(err.message, 'err', 4000);
    });
  }

  function onCertSend() {
    if (!state.certFile) { toast('Ajoutez la photo ou le PDF du certificat.', 'warn'); return; }
    var du = $('ceDu').value, au = $('ceAu').value || du;
    if (!du || au < du) { toast('Vérifiez les dates.', 'warn'); return; }
    if (!navigator.onLine) { toast('Connexion Internet nécessaire pour envoyer le certificat.', 'warn', 4000); return; }
    var btn = $('ceSend');
    btn.disabled = true; btn.textContent = 'Envoi…';
    var f = state.certFile;
    api('deposerCertificat', { du: du, au: au, motif: $('ceMotif').value, remarque: $('ceRem').value.trim(),
      fichier: { type: f.type, name: f.name, data: f.data } }).then(function () {
      toast('Certificat envoyé à la direction ✓', 'ok', 4000);
      state.certFile = null;
      $('ceFile').value = ''; $('cePreview').innerHTML = ''; $('ceRem').value = '';
      $('ceFileLbl').textContent = '📷 Prendre une photo ou choisir un fichier';
      loadMesCertifs();
    }).catch(function (err) {
      toast(/Action inconnue|pas à jour/.test(err.message || '') ? 'La direction doit mettre à jour Apps Script.' : err.message, 'err', 5000);
    }).finally(function () { btn.disabled = false; btn.textContent = 'Envoyer à la direction'; });
  }

  /** Directeur / censeur : certificats reçus, sur l'écran Aujourd'hui. */
  function loadCertAlert() {
    var box = $('dashCert');
    if (!box) return;
    if (role() !== 'directeur' && role() !== 'censeur') { box.innerHTML = ''; return; }
    api('certificats').then(function (r) {
      state.certifs = r.certificats;
      var list = r.certificats.filter(function (c) { return c.statut === 'Reçu'; }).concat(
        r.certificats.filter(function (c) { return c.statut !== 'Reçu'; }).slice(0, 3));
      if (!list.length) { box.innerHTML = ''; return; }
      box.innerHTML = '<div class="rc-box cert-box"><div class="rc-box-h"><b>📄 Certificats des professeurs · الشواهد الطبية</b>' +
        (r.nouveaux ? '<span class="ct-chip ko">' + r.nouveaux + ' à traiter</span>' : '') + '</div>' + list.map(function (c) {
          return '<div class="ce-item dir' + (c.statut === 'Reçu' ? ' new' : '') + '"><div><b>' + esc(c.prof) + '</b><span class="small">' + esc(c.motif) + ' · ' + certPeriode(c) + '</span>' +
            '<span class="muted small">Déposé le ' + esc(fmtStamp(c.depose)) + (c.statut !== 'Reçu' ? ' · ' + esc(c.statut) + ' par ' + esc(c.par) : '') + '</span>' +
            (c.remarque ? '<span class="small">💬 ' + esc(c.remarque) + '</span>' : '') +
            '<div class="mv-actions"><button type="button" class="btn-outline" data-cert="voir" data-id="' + esc(c.id) + '">👁 Voir</button>' +
            (c.statut === 'Reçu' ? '<button type="button" class="btn-primary" data-cert="Validé" data-id="' + esc(c.id) + '">✔ Valider</button>' +
              '<button type="button" class="btn-outline" data-cert="Refusé" data-id="' + esc(c.id) + '">Refuser</button>' : '') + '</div></div>' +
            '<span class="ct-chip ' + (CERT_CLS[c.statut] || 'mid') + '">' + (c.statut === 'Reçu' ? 'Nouveau' : esc(c.statut)) + '</span></div>';
        }).join('') + '</div>';
    }).catch(function (err) {
      box.innerHTML = /Action inconnue|pas à jour/.test(err.message || '') ?
        '<p class="warn-text small">📄 Les certificats ne peuvent pas s\'afficher : Apps Script n\'est pas à jour.</p>' : '';
    });
  }

  /** Affiche dans l'application un fichier gardé dans Drive (photo ou PDF). */
  function showDoc(title, action, id, note) {
    $('cmTitle').textContent = title;
    $('cmBody').innerHTML = '<p class="muted">Chargement…</p>';
    $('certModal').classList.remove('hidden');
    api(action, { id: id }).then(function (f) {
      var bin = atob(f.data), arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      if (state.certUrl) URL.revokeObjectURL(state.certUrl);
      state.certUrl = URL.createObjectURL(new Blob([arr], { type: f.type }));
      $('cmBody').innerHTML = (/^image\//.test(f.type) ? '<img class="cm-img" alt="' + esc(title) + '" src="' + state.certUrl + '">' :
        '<p>📄 ' + esc(f.name) + '</p>') +
        '<p><a class="btn-outline btn-block cm-open" href="' + state.certUrl + '" target="_blank" download="' + esc(f.name) + '">' +
        (/pdf/.test(f.type) ? 'Ouvrir le PDF' : 'Télécharger') + '</a></p>' + (note ? '<p class="small muted">' + esc(note) + '</p>' : '');
    }).catch(function (err) { $('cmBody').innerHTML = '<p class="error">' + esc(err.network ? 'Connexion nécessaire pour ouvrir la pièce jointe.' : err.message) + '</p>'; });
  }

  function showAvisFichier(id) {
    var a = ((state.profile && state.profile.avis) || []).concat(state.avisDir || []).filter(function (x) { return x.id === id; })[0];
    showDoc(a ? (a.type || 'Avis') + ' · ' + fmtDate(a.date) : 'Pièce jointe', 'avisFichier', id,
      isStaff() ? 'Aussi dans votre Google Drive : dossier « Hodor · Notes ministérielles et avis ».' : '');
  }

  function showCertif(id) {
    $('cmTitle').textContent = 'Certificat';
    $('cmBody').innerHTML = '<p class="muted">Chargement…</p>';
    $('certModal').classList.remove('hidden');
    var c = (state.certifs || []).filter(function (x) { return x.id === id; })[0];
    if (c) $('cmTitle').textContent = c.prof + ' · ' + c.motif + ' · ' + certPeriode(c);
    api('certificatFichier', { id: id }).then(function (f) {
      var bin = atob(f.data), arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      if (state.certUrl) URL.revokeObjectURL(state.certUrl);
      state.certUrl = URL.createObjectURL(new Blob([arr], { type: f.type }));
      $('cmBody').innerHTML = (/^image\//.test(f.type) ? '<img class="cm-img" alt="Certificat" src="' + state.certUrl + '">' :
        '<p>📄 ' + esc(f.name) + '</p>') +
        '<p><a class="btn-outline btn-block cm-open" href="' + state.certUrl + '" target="_blank" download="' + esc(f.name) + '">' +
        (/pdf/.test(f.type) ? 'Ouvrir le PDF' : 'Télécharger') + '</a></p>' +
        (c && c.url ? '<p class="small muted">Aussi dans votre Google Drive : dossier « Hodor · Certificats médicaux des professeurs ».</p>' : '');
    }).catch(function (err) { $('cmBody').innerHTML = '<p class="error">' + esc(err.message) + '</p>'; });
  }

  function onCertAction(ev) {
    var b = ev.target.closest && ev.target.closest('[data-cert]');
    if (!b) return;
    var act = b.getAttribute('data-cert'), id = b.getAttribute('data-id');
    if (act === 'voir') { showCertif(id); return; }
    var c = (state.certifs || []).filter(function (x) { return x.id === id; })[0];
    if (!c) return;
    var rem = null;
    if (act === 'Validé' && !confirm('Valider le certificat de ' + c.prof + ' (' + certPeriode(c) + ') ?\nSon absence sera ajoutée au calendrier.')) return;
    if (act === 'Refusé') { rem = prompt('Motif du refus (visible par le professeur) :', ''); if (rem == null) return; }
    b.disabled = true;
    api('traiterCertificat', { id: id, statut: act, remarque: rem }).then(function (r) {
      toast(act === 'Validé' ? (r.conge ? 'Validé ✓ Absence ajoutée au calendrier (choisissez un remplaçant dans Calendrier).' : 'Validé ✓ (absence déjà au calendrier)') : 'Certificat refusé', 'ok', 5000);
      loadCertAlert();
    }).catch(function (err) { b.disabled = false; toast(err.message, 'err', 5000); });
  }

  /** Directeur : rapports du censeur sur l'écran Aujourd'hui. */
  function loadCensAlert() {
    var box = $('dashCens');
    if (!box) return;
    if (role() !== 'directeur') { box.innerHTML = ''; return; }
    api('rapportsCenseur').then(function (r) {
      state.rapCens = r.rapports;
      var list = r.rapports.slice(0, 5);
      if (!list.length) { box.innerHTML = ''; return; }
      box.innerHTML = '<div class="rc-box"><div class="rc-box-h"><b>📨 Rapports du censeur · تقارير الناظر</b>' +
        (r.nonLus ? '<span class="ct-chip ko">' + r.nonLus + ' nouveau' + (r.nonLus > 1 ? 'x' : '') + '</span>' : '') + '</div>' +
        list.map(function (x) {
          var late = x.profs.filter(function (p) { return p.etat !== 'À jour'; });
          return '<details class="rc-item' + (x.lu ? '' : ' new') + '" data-rcid="' + esc(x.id) + '"><summary><span><b>Cahier de textes ' + rcPeriode(x) + '</b>' +
            '<small>' + esc(x.par) + ' · ' + esc(fmtStamp(x.envoye)) + '</small></span>' +
            (late.length ? '<span class="ct-chip ko">' + late.length + ' en retard</span>' : '<span class="ct-chip ok">Tous à jour</span>') + '</summary>' +
            (late.length ? '<p class="small"><b>En retard :</b> ' + late.map(function (p) { return esc(p.name) + (p.matiere ? ' (' + esc(p.matiere) + ')' : ''); }).join(', ') + '</p>' : '') +
            rcTable(x) +
            (x.commentaire ? '<p class="small rc-com">💬 <b>Commentaire du censeur :</b> ' + esc(x.commentaire) + '</p>' : '') +
            '<div class="mv-actions"><button type="button" class="btn-outline" data-rcprint="' + esc(x.id) + '">🖨 Imprimer</button>' +
            '<span class="muted small">' + (x.lu ? 'Lu le ' + esc(fmtStamp(x.lu)) : '') + '</span></div></details>';
        }).join('') + '</div>';
    }).catch(function (err) {
      box.innerHTML = /Action inconnue|pas à jour/.test(err.message || '') ?
        '<p class="warn-text small">📨 Les rapports du censeur ne peuvent pas s\'afficher : Apps Script n\'est pas à jour.</p>' : '';
    });
  }

  function onCensBoxToggle(ev) {
    var d = ev.target;
    if (!d || !d.matches || !d.matches('details.rc-item') || !d.open || !d.classList.contains('new')) return;
    d.classList.remove('new');
    api('lireRapportCenseur', { id: d.getAttribute('data-rcid') }).then(function () {
      var x = (state.rapCens || []).filter(function (r) { return r.id === d.getAttribute('data-rcid'); })[0];
      if (x) x.lu = nowStamp();
      var chip = $('dashCens').querySelector('.rc-box-h .ct-chip');
      var left = $('dashCens').querySelectorAll('details.rc-item.new').length;
      if (chip) { if (left) chip.textContent = left + ' nouveau' + (left > 1 ? 'x' : ''); else chip.remove(); }
    }).catch(function () { /* silencieux */ });
  }

  function printRapCens(id) {
    var x = (state.rapCens || []).filter(function (r) { return r.id === id; })[0];
    if (!x) return;
    $('printArea').innerHTML = '<div class="fiche rc-doc"><div class="c-head"><div><b>' + esc(CFG.SCHOOL_FR || 'Lycée Al Baroudi') + '</b><br>Année scolaire ' +
      esc(CFG.YEAR || '') + '</div><div class="ar" dir="rtl"><b>' + esc(CFG.SCHOOL_AR || 'ثانوية البارودي') + '</b></div></div>' +
      '<h2>Rapport du censeur : cahier de textes · <span dir="rtl">تقرير الناظر حول دفاتر النصوص</span></h2>' +
      '<p>Période ' + rcPeriode(x) + ' · envoyé par ' + esc(x.par) + ' le ' + esc(fmtStamp(x.envoye)) + '</p>' + rcTable(x, true) +
      (x.commentaire ? '<p><b>Commentaire :</b> ' + esc(x.commentaire) + '</p>' : '') +
      '<div class="dep-sig"><div>Le censeur<br><span dir="rtl">الناظر</span></div><div>Le directeur<br><span dir="rtl">المدير</span></div></div></div>';
    setTimeout(function () { window.print(); }, 50);
  }

  function nowStamp() {
    var d = new Date(), p = function (x) { return (x < 10 ? '0' : '') + x; };
    return today() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  function onCahClick(e) {
    var b = e.target.closest('[data-cah]');
    if (!b || !cah.res) return;
    var act = b.getAttribute('data-cah'), entries = cah.res.entries;
    var find = function (k) { return entries.filter(function (c) { return cahKey(c) === k; })[0]; };
    var items, body;
    if (act === 'all' || act === 'allc') {
      var todo = entries.filter(function (c) { return !c.vise && (act === 'all' || c.etat !== 'Incomplet'); });
      if (!confirm('Viser ' + (act === 'allc' ? 'complet ' : '') + 'les ' + todo.length + ' séance(s) affichées ?')) return;
      items = todo; body = act === 'allc' ? { vise: true, etat: 'Complet' } : { vise: true };
    } else if (act === 'vc' || act === 'vi') {
      var cc = find(b.getAttribute('data-k'));
      if (!cc) return;
      items = [cc];
      if (act === 'vc') body = { vise: true, etat: 'Complet' };
      else {
        var add2 = prompt('Incomplet : que doit ajouter le professeur ? (facultatif)', cc.remarque || '');
        if (add2 == null) return;
        body = { vise: true, etat: 'Incomplet', remarque: add2.trim() };
      }
    } else {
      var c = find(b.getAttribute('data-k'));
      if (!c) return;
      items = [c];
      if (act === 'visa') body = { vise: !c.vise };
      else if (act === 'etat') {
        var et = b.getAttribute('data-e');
        body = { vise: c.vise, etat: c.etat === et ? '' : et };
        if (body.etat === 'Incomplet') {
          var add = prompt('Que doit ajouter le professeur ? (facultatif)', c.remarque || '');
          if (add == null) return;
          body.remarque = add.trim();
        }
      } else {
        var r = prompt('Remarque pour le professeur (vide = effacer) :', c.remarque || '');
        if (r == null) return;
        body = { vise: c.vise, remarque: r.trim() };
      }
    }
    b.disabled = true;
    body.items = items.map(function (c) { return { date: c.date, seance: c.seance, classe: c.classe }; });
    api('viserCahier', body).then(function () {
      var me = (state.profile && state.profile.name) || '';
      items.forEach(function (c) {
        if (body.vise && !c.vise) { c.visePar = me; c.viseLe = nowStamp(); }
        if (!body.vise) { c.visePar = ''; c.viseLe = ''; }
        c.vise = body.vise;
        if (body.remarque != null) c.remarque = body.remarque;
        if (body.etat != null) c.etat = body.etat;
      });
      cah.res.profs.forEach(function (p) {
        var mine = entries.filter(function (c) { return c.prof === p.name; });
        p.vises = mine.filter(function (c) { return c.vise; }).length;
        p.complets = mine.filter(function (c) { return c.etat === 'Complet'; }).length;
        p.incomplets = mine.filter(function (c) { return c.etat === 'Incomplet'; }).length;
      });
      renderCahier();
      toast(act === 'vc' || act === 'allc' ? '✅ Visé complet' : act === 'vi' ? '◐ Incomplet : le professeur est prévenu' : act === 'etat' ? (body.etat ? '✔ ' + body.etat : 'État retiré') : act === 'rem' ? 'Remarque enregistrée' : body.vise ? '✅ Visé' : 'Visa retiré');
    }).catch(function (err) { b.disabled = false; alert(err.message || err); });
  }

  /* ================================================================ */
  /* Bilan du jour (directeur)                                        */
  /* ================================================================ */

  function openBilan() {
    if (!$('bilDate').value) $('bilDate').value = today();
    loadBilan();
  }

  function loadBilan() {
    var box = $('bilOut');
    box.innerHTML = '<p class="muted">Chargement…</p>';
    return api('bilan', { date: $('bilDate').value || today() }).then(function (res) {
      state.bilan = res;
      renderBilan(res);
      return res;
    }).catch(function (err) { dirError(box, err); throw err; });
  }

  function renderBilan(res) {
    var S = res.summary;
    var card = function (icon, title, lines, color) {
      return '<div class="bil-card" style="--c:var(--t-' + color + ')"><div class="bil-t"><span class="bil-ic">' + icon + '</span>' + title + '</div>' + lines.map(function (l) {
        return '<div class="bil-l' + (l[2] ? ' ' + l[2] : '') + '"><span>' + l[0] + '</span><b>' + l[1] + '</b></div>';
      }).join('') + '</div>';
    };
    var bad = function (n) { return n ? 'bad' : ''; };
    var html = '<div class="hist-head"><b>' + esc(res.jour || 'Dimanche') + ' ' + fmtDate(res.date) + '</b>' +
      (res.vacance ? '<span class="muted small">Vacances : ' + esc(res.vacance) + '</span>' : '') + '</div>' +
      '<div class="bil-grid">' +
      card('👨‍🏫', 'Professeurs', [['Appels faits', S.appels + '/' + S.seances], ['Appels non faits', S.nonFaits, bad(S.nonFaits)],
        ['Profs absents', S.profsAbsents, S.profsAbsents ? 'warn' : ''], ['Cahiers remplis', S.cahiers]], 'indigo') +
      card('📖', 'Censeur', [['Cahiers du jour visés', S.cahiersVises + '/' + S.cahiers], ['Visas posés ce jour', S.visesJour]], 'amber') +
      card('🚪', 'Surveillance', [['Retards à l\'entrée', S.entrees], ['Billets digitaux reçus', (S.billetsRecus || 0) + '/' + (S.billets || 0),
        S.billets > S.billetsRecus ? 'warn' : ''], ['Convocations', S.convocations]], 'orange') +
      card('🎓', 'Élèves', [['Élèves absents', S.elevesAbs, bad(S.elevesAbs)], ['Heures d\'absence', S.heuresAbs],
        ['Retards en classe', S.retards], ['Rapports', S.rapports + (S.rapportsGraves ? ' (' + S.rapportsGraves + ' graves)' : ''), bad(S.rapportsGraves)]], 'pink') +
      '</div>';
    html += res.tables.map(function (t) {
      var col = { profs: 'indigo', eleves: 'pink', entrees: 'orange', billets: 'teal', convocations: 'cyan', rapports: 'violet', visas: 'amber' }[t.key] || 'blue';
      return '<details class="bil-sec" style="--c:var(--t-' + col + ')"' + (t.rows.length && t.key !== 'eleves' ? ' open' : '') + '><summary>' + esc(t.title) +
        ' <span class="muted">(' + t.rows.length + ')</span></summary>' +
        (t.rows.length ? '<div class="table-wrap"><table class="table bil-table"><thead><tr>' +
          t.head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          t.rows.map(function (r) {
            var cls = t.key === 'profs' ? (/NON fait/.test(r[5]) ? ' class="row-bad"' : /absent/.test(r[5]) ? ' class="row-warn"' : '') : '';
            return '<tr' + cls + '>' + r.map(function (v) { return '<td>' + esc(v == null ? '' : v) + '</td>'; }).join('') + '</tr>';
          }).join('') + '</tbody></table></div>' : '<p class="muted small">Rien.</p>') + '</details>';
    }).join('');
    $('bilOut').innerHTML = html;
  }

  function bilanWorkbook(res) {
    var school = CFG.SCHOOL_FR || 'Lycée Al Baroudi', S = res.summary;
    var H = function (v) { return { v: v, s: 2 }; };
    var title = school + ' — Bilan du ' + (res.jour ? res.jour + ' ' : '') + fmtDate(res.date);
    var resume = [[{ v: title, s: 1 }], [{ v: res.vacance ? 'Vacances : ' + res.vacance : '', s: 8 }], [], [H('Indicateur'), H('Valeur')]];
    [['Séances prévues', S.seances], ['Appels faits', S.appels], ['Appels non faits', S.nonFaits], ['Professeurs absents', S.profsAbsents],
     ['Cahiers de textes remplis', S.cahiers], ['Cahiers du jour visés (مؤشَّر عليه)', S.cahiersVises], ['Visas posés ce jour', S.visesJour],
     ['Élèves absents', S.elevesAbs], ['Heures d\'absence', S.heuresAbs], ['Retards en classe', S.retards],
     ['Retards à l\'entrée', S.entrees], ['Billets digitaux', S.billets], ['Billets reçus par les profs', S.billetsRecus], ['Convocations', S.convocations], ['Rapports de comportement', S.rapports],
     ['dont graves', S.rapportsGraves]].forEach(function (r) { resume.push([{ v: r[0], s: 3 }, { v: r[1], s: 6 }]); });
    var names = { profs: 'Professeurs', eleves: 'Élèves', entrees: 'Retards entrée', billets: 'Billets digitaux', convocations: 'Convocations', rapports: 'Rapports', visas: 'Visas censeur' };
    var sheets = [{ name: 'Résumé', rows: resume, widths: [38, 12], merges: ['A1:F1'] }];
    res.tables.forEach(function (t) {
      var rows = [[{ v: t.title + ' — ' + fmtDate(res.date), s: 1 }], [], t.head.map(H)];
      t.rows.forEach(function (r) { rows.push(r.map(function (v) { return { v: v == null ? '' : v, s: typeof v === 'number' ? 6 : 3 }; })); });
      if (!t.rows.length) rows.push([{ v: 'Rien ce jour.', s: 3 }]);
      sheets.push({ name: names[t.key] || t.key, rows: rows, freeze: { row: 3, col: 0 },
        widths: t.head.map(function (h, i) {
          var m = h.length;
          t.rows.forEach(function (r) { m = Math.max(m, String(r[i] == null ? '' : r[i]).length); });
          return Math.min(50, Math.max(8, m + 2));
        }) });
    });
    return HodorXLSX.build(sheets);
  }

  function onBilanExcel() {
    var btn = $('bilXlsxBtn');
    btn.disabled = true;
    var go = state.bilan && state.bilan.date === $('bilDate').value ? Promise.resolve(state.bilan) : loadBilan();
    go.then(function (res) {
      downloadBlob('Bilan_' + res.date + '.xlsx', bilanWorkbook(res), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }).catch(function () {}).finally(function () { btn.disabled = false; });
  }

  function onBilanSheet() {
    var btn = $('bilSheetBtn');
    btn.disabled = true;
    btn.textContent = 'Création…';
    var win = window.open('', '_blank');
    api('bilanSheet', { date: $('bilDate').value || today() }).then(function (res) {
      toast('Feuille « ' + res.sheet + ' » créée ✓', 'ok', 4000);
      if (win) win.location.href = res.url; else window.location.href = res.url;
    }).catch(function (err) {
      if (win) win.close();
      if (err.auth) { logout(true); return; }
      toast(err.network ? 'Connexion nécessaire.' : err.message, 'err', 5000);
    }).finally(function () { btn.disabled = false; btn.textContent = 'Créer dans Google Sheets'; });
  }

  /* ================================================================ */
  /* Retards à l'entrée (surveillance)                                */
  /* ================================================================ */

  function norm(t) {
    return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u064b-\u0652]/g, '')
      .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  }

  /* ---------- Formulaire de billet (surveillance) ---------- */

  function btType() { var b = document.querySelector('#btType .bt-opt.sel'); return b ? b.getAttribute('data-bt') : 'Retard'; }

  function matiereNames() {
    return Array.prototype.map.call(document.querySelectorAll('#pmMatiere option'), function (o) { return o.value; })
      .filter(Boolean);
  }

  function openEntree() {
    if (!$('entHeure').value) $('entHeure').value = hhmm();
    if (!$('entDate').value) $('entDate').value = today();
    $('entDate').max = today();
    classOptions($('entClasse'), false);
    if (!$('entEleve').options.length || $('entEleve').getAttribute('data-c') !== $('entClasse').value) fillBtEleves();
    var cur = $('entMotif').value;
    $('entMotif').innerHTML = '<option value="">— Choisir un motif —</option>' + motifList().map(function (m) {
      return '<option value="' + esc(m) + '">' + esc(m) + '</option>';
    }).join('') + '<option value="' + MOTIF_AUTRE + '">Autre… (écrire)</option>';
    $('entMotif').value = cur;
    var mcur = $('entMatiere').value;
    $('entMatiere').innerHTML = '<option value="">— Matière —</option>' + matiereNames().map(function (m) {
      return '<option value="' + esc(m) + '">' + esc(m) + '</option>';
    }).join('');
    $('entMatiere').value = mcur;
    if (!state.edtAll) {
      api('edt', {}).then(function (res) { state.edtAll = res.edt || []; autoMatiere(); }).catch(function () { state.edtAll = []; });
    }
    autoMatiere();
    btChanged();
    loadEntrees();
  }

  function fillBtEleves() {
    eleveOptions($('entEleve'), $('entClasse').value);
    $('entEleve').setAttribute('data-c', $('entClasse').value);
  }

  /** Matière du cours en cours à l'heure d'arrivée (emploi du temps de la classe). */
  function autoMatiere() {
    var edt = state.edtAll || [], h = $('entHeure').value, jour = jourOf($('entDate').value), cl = $('entClasse').value;
    if (!h || !edt.length) return;
    var slot = edt.filter(function (e) {
      return e.jour === jour && e.classe === cl && e.seance.slice(0, 5) <= h && h < e.seance.slice(6, 11);
    })[0] || edt.filter(function (e) { return e.jour === jour && e.classe === cl && e.seance.slice(0, 5) > h; })
      .sort(function (x, y) { return x.seance.localeCompare(y.seance); })[0];
    if (slot && slot.matiere) {
      if (matiereNames().indexOf(slot.matiere) < 0) {
        $('entMatiere').insertAdjacentHTML('beforeend', '<option value="' + esc(slot.matiere) + '">' + esc(slot.matiere) + '</option>');
      }
      $('entMatiere').value = slot.matiere;
    }
  }

  function btMotif() {
    var v = $('entMotif').value;
    return v === MOTIF_AUTRE ? $('entAutre').value.trim() : v;
  }

  function btForm() {
    var classe = $('entClasse').value, n = $('entEleve').value;
    return { type: btType(), date: $('entDate').value || today(), classe: classe, n: n, st: n ? studentByN(classe, n) : null,
             heure: $('entHeure').value || hhmm(), matiere: $('entMatiere').value,
             from: $('entFrom').value, to: $('entTo').value, motif: btMotif() };
  }

  /** Le formulaire a changé : on repart de zéro (rien n'est encore enregistré pour ce billet). */
  function btChanged() {
    var f = btForm();
    var key = [f.type, f.date, f.classe, f.n, f.heure, f.matiere, f.from, f.to, f.motif].join('|');
    if (!state.bt || state.bt.key !== key) state.bt = { key: key };
    var abs = f.type === 'Absence';
    $('btRetard').classList.toggle('hidden', abs);
    $('btAbsence').classList.toggle('hidden', !abs);
    $('btWhenTitle').textContent = abs ? 'Période d\'absence (matières trouvées automatiquement)' : 'Heure du retard et matière';
    $('entListTitle').textContent = (f.date === today() ? 'Retards d\'aujourd\'hui' : 'Retards du ' + fmtDate(f.date));
    if (abs) loadBtAbsences(); else renderBtPreview();
  }

  function loadBtAbsences() {
    var f = btForm(), box = $('btAbsInfo');
    state.btAbs = null;
    if (!f.n || !f.from || !f.to || f.from > f.to) { box.innerHTML = '<span class="muted small">Choisissez l\'élève et la période.</span>'; renderBtPreview(); return; }
    box.innerHTML = '<span class="muted small">Recherche des absences…</span>';
    var token = state.btToken = (state.btToken || 0) + 1;
    api('report', { from: f.from, to: f.to, classe: f.classe }).then(function (res) {
      if (token !== state.btToken) return;
      var rows = res.rows.filter(function (r) { return String(r.n) === String(f.n) && r.statut === 'Absent'; })
        .sort(function (x, y) { return (x.date + x.seance).localeCompare(y.date + y.seance); });
      var mats = {};
      rows.forEach(function (r) { if (r.matiere) mats[r.matiere] = (mats[r.matiere] || 0) + 1; });
      state.btAbs = { abs: rows.length, first: rows.length ? rows[0].date : f.from, last: rows.length ? rows[rows.length - 1].date : f.to,
                      matieres: Object.keys(mats).map(function (m) { return m + (mats[m] > 1 ? ' (' + mats[m] + ' h)' : ''); }) };
      box.innerHTML = rows.length ? '🚫 <b>' + rows.length + ' h d\'absence</b> trouvée(s)' +
        (state.btAbs.matieres.length ? ' · ' + esc(state.btAbs.matieres.join(', ')) : '') :
        '<span class="t-absent">Aucune absence enregistrée pour cet élève sur cette période.</span>';
      renderBtPreview();
    }).catch(function (err) { if (token === state.btToken) box.innerHTML = '<span class="t-absent">' + esc(err.network ? 'Connexion nécessaire.' : err.message) + '</span>'; });
  }

  function renderBtPreview() {
    var f = btForm(), A = state.btAbs, lines = [];
    if (!f.st) { $('btPreview').innerHTML = '<span class="muted small">Choisissez un élève.</span>'; return; }
    lines.push('<b>' + esc(f.st.name) + '</b> · ' + esc(f.classe) + ' · N° ' + esc(f.n));
    if (f.type === 'Retard') lines.push('⏰ Retard le ' + fmtDate(f.date) + ' · arrivée <b>' + esc(f.heure) + '</b>' + (f.matiere ? ' · ' + esc(f.matiere) : ''));
    else lines.push('🚫 Absence ' + (A && A.abs ? 'du ' + fmtDate(A.first) + ' au ' + fmtDate(A.last) + ' · ' + A.abs + ' h' : '—') +
      (A && A.matieres.length ? ' · ' + esc(A.matieres.join(', ')) : ''));
    lines.push('📝 Motif : ' + (f.motif ? esc(f.motif) : '<span class="muted">non précisé</span>'));
    var done = state.bt || {};
    $('btPreview').innerHTML = '<div class="bt-prev bt-' + (f.type === 'Retard' ? 'r' : 'a') + '">' + lines.join('<br>') + '</div>' +
      (done.paper || done.digital ? '<div class="small bt-done">' + (done.paper ? '✔ Billet papier ajouté ' : '') + (done.digital ? '✔ Billet digital envoyé' : '') + '</div>' : '');
  }

  function btCheck(f) {
    if (!f.st) { toast('Choisissez la classe et l\'élève.', 'warn'); return false; }
    if (f.date > today()) { toast('Date dans le futur.', 'err'); return false; }
    if ($('entMotif').value === MOTIF_AUTRE && !f.motif) { toast('Écrivez le motif.', 'warn'); return false; }
    if (f.type === 'Absence' && !(state.btAbs && state.btAbs.abs)) { toast('Aucune absence trouvée sur cette période.', 'warn'); return false; }
    return true;
  }

  /** Retard : enregistré une seule fois (avec ou sans billet digital). */
  function btSaveRetard(f, digital) {
    var bt = state.bt;
    if (bt.entree) return Promise.resolve(bt.entree);
    return api('retardEntree', { classe: f.classe, n: Number(f.n), date: f.date, heure: f.heure, motif: f.motif,
                                 matiere: f.matiere, digital: digital }).then(function (res) {
      bt.entree = res.entree;
      if (digital) bt.digital = true;
      if (res.entree.date === ($('entDate').value || today())) {
        state.entrees = [res.entree].concat(state.entrees || []);
        renderEntrees();
      }
      return res.entree;
    });
  }

  /** Absence : justifiée une seule fois avec le motif choisi. */
  function btJustify(f) {
    var bt = state.bt;
    if (bt.justified || !f.motif) return Promise.resolve();
    return api('justify', { classe: f.classe, n: Number(f.n), from: f.from, to: f.to, motif: f.motif }).then(function () { bt.justified = true; });
  }

  function onBtPaper() {
    var f = btForm();
    if (!btCheck(f)) return;
    var bt = state.bt, A = state.btAbs;
    var go = f.type === 'Retard' ? btSaveRetard(f, false) : btJustify(f);
    go.then(function () {
      if (f.type === 'Retard') {
        addBillet({ name: f.st.name, classe: f.classe, n: f.n, massar: f.st.massar || '', first: f.date, last: f.date,
                    jour: jourOf(f.date) || '', heure: f.heure, matiere: f.matiere, abs: 0, ret: 1, motif: f.motif, le: today() });
      } else {
        addBillet({ name: f.st.name, classe: f.classe, n: f.n, massar: f.st.massar || '', first: A.first, last: A.last,
                    jour: A.first === A.last ? jourOf(A.first) || '' : '', matiere: A.matieres.join(', '), abs: A.abs, ret: 0, motif: f.motif, le: today() });
      }
      bt.paper = true;
      renderBtPreview();
    }).catch(function (err) { toast(err.network ? 'Connexion nécessaire.' : err.message, 'err'); });
  }

  function onBtDigital() {
    var f = btForm();
    if (!btCheck(f)) return;
    var bt = state.bt, A = state.btAbs;
    if (bt.digital) { toast('Billet digital déjà envoyé.', 'warn'); return; }
    var go;
    if (f.type === 'Retard') {
      go = bt.entree ? api('billetDigital', { classe: f.classe, n: Number(f.n), type: 'Retard', date: f.date, heure: f.heure,
                                              periode: 'Arrivée à ' + f.heure, motif: f.motif, matiere: f.matiere })
                     : btSaveRetard(f, true);
    } else {
      go = btJustify(f).then(function () {
        return api('billetDigital', { classe: f.classe, n: Number(f.n), type: 'Absence', date: f.date, heure: hhmm(),
          periode: (A.first === A.last ? 'Absent le ' + fmtDate(A.first) : 'Absent du ' + fmtDate(A.first) + ' au ' + fmtDate(A.last)) + ' (' + A.abs + ' h)',
          motif: f.motif, matiere: A.matieres.join(', ') });
      });
    }
    go.then(function () {
      bt.digital = true;
      renderBtPreview();
      toast('📲 Billet digital envoyé au professeur de ' + f.classe, 'ok', 3500);
    }).catch(function (err) { toast(err.network ? 'Connexion nécessaire.' : err.message, 'err'); });
  }

  function loadEntrees() {
    var d = $('entDate').value || today();
    $('entListTitle').textContent = d === today() ? 'Retards d\'aujourd\'hui' : 'Retards du ' + (jourOf(d) ? jourOf(d) + ' ' : '') + fmtDate(d);
    api('entrees', { date: d }).then(function (res) {
      state.entrees = res.entrees;
      renderEntrees();
    }).catch(function (err) { dirError($('entList'), err); });
  }

  function renderEntrees() {
    var list = state.entrees || [];
    $('entList').innerHTML = list.length ? list.map(function (e) {
      return '<div class="ent-item"><span class="h">' + esc(e.heure) + '</span><div><b>' + esc(e.name) + '</b>' +
        '<span class="muted small">' + esc(e.classe) + ' · N° ' + e.n + (e.matiere ? ' · ' + esc(e.matiere) : '') +
        (e.motif ? ' · ' + esc(e.motif) : '') + '</span></div>' +
        '<button type="button" class="btn-outline btn-small-x" data-entbillet="' + esc(e.id) + '">🖨 Billet</button>' +
        '<button type="button" class="btn-link" data-entdel="' + esc(e.id) + '" aria-label="Supprimer">✕</button></div>';
    }).join('') : '<p class="muted">Aucun retard enregistré ce jour.</p>';
  }

  function onEntreeListClick(ev) {
    var id = ev.target.getAttribute('data-entbillet');
    var e = id && (state.entrees || []).filter(function (x) { return x.id === id; })[0];
    if (e) {
      addBillet({ name: e.name, classe: e.classe, n: e.n, massar: e.massar, first: e.date, last: e.date, jour: jourOf(e.date) || '',
                  heure: e.heure, matiere: e.matiere, abs: 0, ret: 1, motif: e.motif, le: today() });
      return;
    }
    id = ev.target.getAttribute('data-entdel');
    if (id && confirm('Supprimer ce retard ?')) {
      api('deleteEntree', { id: id }).then(function () {
        state.entrees = state.entrees.filter(function (x) { return x.id !== id; });
        renderEntrees();
      }).catch(function (err) { toast(err.network ? 'Pas de connexion.' : err.message, 'err'); });
    }
  }

  /* ================================================================ */
  /* Convocations des parents                                         */
  /* ================================================================ */

  var MOTIF_CONV_AR = { 'Absences non justifiées': 'الغياب غير المبرر', 'Retards répétés': 'التأخرات المتكررة',
    'Comportement': 'سلوك التلميذ(ة)', 'Résultats scolaires': 'النتائج الدراسية', 'Autre': 'أمر يخص التلميذ(ة)' };
  var JOURS_AR = { Lundi: 'الإثنين', Mardi: 'الثلاثاء', Mercredi: 'الأربعاء', Jeudi: 'الخميس', Vendredi: 'الجمعة', Samedi: 'السبت', Dimanche: 'الأحد' };

  function loadConvocations() {
    var box = $('convList');
    box.innerHTML = '<p class="muted">Chargement…</p>';
    api('convocations').then(function (res) {
      state.convs = res.convocations;
      renderConvocations();
    }).catch(function (err) { dirError(box, err); });
  }

  function renderConvocations() {
    var f = $('convFiltre').value;
    var list = (state.convs || []).filter(function (c) { return !f || c.statut === f; });
    $('convList').innerHTML = list.length ? list.map(function (c) {
      return '<div class="conv-item"><div class="row"><b>' + esc(c.name) + '</b><span class="tag cv-' +
        esc(c.statut).replace(/\s+/g, '-').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') + '">' + esc(c.statut) + '</span></div>' +
        '<div class="muted small">' + esc(c.classe) + ' · N° ' + c.n + ' · ' + esc(c.motif) +
        (c.dateRdv ? ' · RDV ' + fmtDate(c.dateRdv) + (c.heureRdv ? ' ' + esc(c.heureRdv) : '') : '') + '</div>' +
        (c.detail ? '<div class="small">' + esc(c.detail) + '</div>' : '') +
        (c.note ? '<div class="muted small">📝 ' + esc(c.note) + '</div>' : '') +
        (c.contact && c.contact.tel1 ? '<div class="small pc-conv">👪 ' + contactLine(c.contact) + '</div><div class="pc-tels">' +
          telHtml(c.contact, c.name, c.classe, convExtra(c)) + '</div>' : '<div class="small warn-text">👪 Pas de téléphone des parents</div>') +
        '<div class="hist-actions"><button type="button" class="btn-link" data-convprint="' + esc(c.id) + '">🖨 Imprimer</button>' +
        '<button type="button" class="btn-link" data-convedit="' + esc(c.id) + '">Modifier / suivi</button></div></div>';
    }).join('') : '<p class="muted">Aucune convocation.</p>';
  }

  function convExtra(c) {
    var ar = 'المرجو حضوركم إلى المؤسسة' + (c.dateRdv ? ' يوم ' + (JOURS_AR[jourOf(c.dateRdv)] || '') + ' ' + fmtDate(c.dateRdv) + (c.heureRdv ? ' على الساعة ' + c.heureRdv : '') : '') +
      ' بخصوص: ' + (MOTIF_CONV_AR[c.motif] || c.motif) + '.';
    var fr = 'Merci de vous présenter au lycée' + (c.dateRdv ? ' le ' + (jourOf(c.dateRdv) || '').toLowerCase() + ' ' + fmtDate(c.dateRdv) + (c.heureRdv ? ' à ' + c.heureRdv : '') : '') +
      '. Motif : ' + c.motif + '.';
    return { ar: ar, fr: fr };
  }

  function openConvModal(conv, preset) {
    state.editConv = conv || null;
    preset = preset || {};
    $('cvWho').classList.toggle('hidden', !!conv);
    $('cvName').classList.toggle('hidden', !conv);
    if (conv) {
      $('cvName').textContent = conv.name + ' · ' + conv.classe;
    } else {
      classOptions($('cvClasse'));
      if (preset.classe) $('cvClasse').value = preset.classe;
      eleveOptions($('cvEleve'), $('cvClasse').value);
      if (preset.n != null) $('cvEleve').value = String(preset.n);
    }
    var c = conv || {};
    $('cvMotif').value = c.motif || preset.motif || 'Absences non justifiées';
    $('cvDetail').value = c.detail || preset.detail || '';
    $('cvDate').value = c.dateRdv || '';
    $('cvHeure').value = c.heureRdv || '10:00';
    $('cvStatut').value = c.statut || 'À envoyer';
    $('cvNote').value = c.note || '';
    $('cvError').textContent = '';
    $('convModal').classList.remove('hidden');
  }

  function closeConvModal() { $('convModal').classList.add('hidden'); }

  function onConvSave(ev) {
    ev.preventDefault();
    var c = state.editConv;
    var body = { motif: $('cvMotif').value, detail: $('cvDetail').value.trim(), dateRdv: $('cvDate').value,
                 heureRdv: $('cvHeure').value, statut: $('cvStatut').value, note: $('cvNote').value.trim() };
    if (c) body.id = c.id; else { body.classe = $('cvClasse').value; body.n = Number($('cvEleve').value); }
    if (!c && !body.n) { $('cvError').textContent = 'Choisissez un élève.'; return; }
    $('cvSave').disabled = true;
    api('saveConvocation', body).then(function (res) {
      closeConvModal();
      toast('Convocation enregistrée ✓', 'ok');
      var printed = !c && confirm('Imprimer la convocation maintenant ?');
      var after = function () {
        if (state.dirPane === 'Parents' && !$('screenDirection').classList.contains('hidden')) renderConvocations();
        if (!$('histModal').classList.contains('hidden') && state.hist) loadFiche();
        if (printed) {
          var cv = (state.convs || []).filter(function (x) { return x.id === res.id; })[0];
          if (cv) printConvocation(cv);
        }
      };
      api('convocations').then(function (r) { state.convs = r.convocations; after(); }).catch(after);
    }).catch(function (err) {
      $('cvError').textContent = err.network ? 'Pas de connexion.' : err.message;
    }).finally(function () { $('cvSave').disabled = false; });
  }

  /* ---------- Contacts des parents ---------- */

  function fmtTel(t) {
    t = String(t || '');
    return /^0\d{9}$/.test(t) ? t.replace(/(\d{2})(?=\d)/g, '$1 ') : t;
  }
  function waNum(t) {
    t = String(t || '').replace(/[^\d+]/g, '');
    if (/^00/.test(t)) t = t.slice(2);
    if (t.charAt(0) === '+') t = t.slice(1);
    if (/^0\d{9}$/.test(t)) t = '212' + t.slice(1);
    return t;
  }
  function waMsg(st, classe, extra) {
    var school = CFG.SCHOOL_FR || 'Lycée Al Baroudi', schoolAr = CFG.SCHOOL_AR || 'ثانوية البارودي';
    return 'السلام عليكم، معكم الحراسة العامة ل' + schoolAr + ' بخصوص التلميذ(ة) ' + st + ' (' + classe + ').' + (extra && extra.ar ? ' ' + extra.ar : '') +
      '\nBonjour, ici la surveillance générale du ' + school + ' au sujet de votre enfant ' + st + ' (' + classe + ').' + (extra && extra.fr ? ' ' + extra.fr : '');
  }
  /** Boutons Appeler / WhatsApp pour un contact. */
  function telHtml(ct, st, classe, extra) {
    if (!ct) return '';
    return [ct.tel1, ct.tel2].filter(Boolean).map(function (t) {
      return '<span class="pc-tel"><a class="tel-btn" href="tel:' + esc(t) + '">📞 ' + esc(fmtTel(t)) + '</a>' +
        '<a class="wa-btn" target="_blank" rel="noopener" href="https://wa.me/' + esc(waNum(t)) + '?text=' + encodeURIComponent(waMsg(st, classe, extra)) + '">WhatsApp</a></span>';
    }).join('');
  }
  function contactLine(ct) {
    if (!ct) return '';
    return (ct.parent ? '<b>' + esc(ct.parent) + '</b>' : '') + (ct.lien ? ' <span class="muted">(' + esc(ct.lien) + ')</span>' : '');
  }

  function openContacts() {
    var keep = $('pcClasse').value;
    classOptions($('pcClasse'));
    if (keep) $('pcClasse').value = keep;
    loadContacts();
  }

  function loadContacts() {
    var box = $('pcList');
    box.innerHTML = '<p class="muted">Chargement…</p>';
    api('contacts', { classe: $('pcClasse').value }).then(function (r) {
      state.contacts = r.eleves;
      renderContacts();
    }).catch(function (err) {
      if (/Action inconnue|pas à jour/.test(err.message || '')) { box.innerHTML = '<p class="warn-text small">Apps Script n\'est pas à jour : copiez le nouveau Code.gs.</p>'; return; }
      dirError(box, err);
    });
  }

  function renderContacts() {
    var all = state.contacts || [], sans = $('pcFiltre').value === 'sans';
    var avec = all.filter(function (e) { return e.contact && (e.contact.tel1 || e.contact.tel2); }).length;
    $('pcStat').innerHTML = '<b>' + avec + '/' + all.length + '</b> élèves avec un téléphone' + (all.length - avec ? ' · <span class="warn-text">' + (all.length - avec) + ' sans</span>' : ' ✓');
    var list = all.filter(function (e) { return !sans || !(e.contact && (e.contact.tel1 || e.contact.tel2)); });
    $('pcList').innerHTML = list.length ? list.map(function (e) {
      var ct = e.contact;
      return '<div class="pc-item' + (ct && ct.tel1 ? '' : ' none') + '"><div class="pc-h"><span><b>' + e.n + '. ' + esc(e.name) + '</b>' +
        (ct ? '<small>' + contactLine(ct) + (ct.remarque ? ' · ' + esc(ct.remarque) : '') + '</small>' : '<small class="warn-text">Aucun contact</small>') + '</span>' +
        '<button type="button" class="btn-outline btn-small-x" data-pc="' + esc(e.classe + '|' + e.n) + '">' + (ct ? '✎' : '+ Ajouter') + '</button></div>' +
        (ct && ct.tel1 ? '<div class="pc-tels">' + telHtml(ct, e.name, e.classe) + '</div>' : '') + '</div>';
    }).join('') : '<p class="muted">' + (sans ? 'Tous les élèves ont un téléphone. 👍' : 'Aucun élève.') + '</p>';
  }

  function openContactModal(classe, n, ct, name) {
    state.editContact = { classe: classe, n: n };
    ct = ct || {};
    $('pcWho').textContent = (name ? name + ' · ' : '') + classe + ' · N° ' + n;
    $('pcParent').value = ct.parent || '';
    $('pcLien').value = ct.lien || '';
    $('pcTel1').value = ct.tel1 || '';
    $('pcTel2').value = ct.tel2 || '';
    $('pcAdresse').value = ct.adresse || '';
    $('pcRem').value = ct.remarque || '';
    $('pcError').textContent = '';
    $('pcModal').classList.remove('hidden');
  }

  function onContactSave(ev) {
    ev.preventDefault();
    var e = state.editContact;
    if (!e) return;
    $('pcSave').disabled = true;
    api('saveContact', { classe: e.classe, n: e.n, parent: $('pcParent').value.trim(), lien: $('pcLien').value,
      tel1: $('pcTel1').value, tel2: $('pcTel2').value, adresse: $('pcAdresse').value.trim(), remarque: $('pcRem').value.trim() })
      .then(function (r) {
        $('pcModal').classList.add('hidden');
        toast('Contact enregistré ✓', 'ok');
        (state.contacts || []).forEach(function (x) { if (x.classe === e.classe && x.n === e.n) x.contact = r.contact; });
        if (!$('parContacts').classList.contains('hidden')) renderContacts();
        if (state.hist && state.hist.classe === e.classe && Number(state.hist.n) === Number(e.n)) loadFiche();
        if (state.convs) loadConvocations();
      }).catch(function (err) { $('pcError').textContent = err.network ? 'Pas de connexion.' : err.message; })
      .finally(function () { $('pcSave').disabled = false; });
  }

  function onContactsImport() {
    var classes = ((state.profile && state.profile.classes) || []).map(function (c) { return c.name; });
    var rows = [];
    $('pcPaste').value.split(/\r?\n/).forEach(function (line) {
      if (!line.trim()) return;
      var c = line.split(line.indexOf('\t') >= 0 ? '\t' : ';').map(function (x) { return x.trim(); });
      if (classes.indexOf(c[0]) >= 0) rows.push({ classe: c[0], n: Number(c[1]), parent: c[2] || '', lien: c[3] || '', tel1: c[4] || '', tel2: c[5] || '' });
      else if (/^[A-Za-z]\d{6,}/.test(c[0])) rows.push({ massar: c[0], parent: c[1] || '', lien: c[2] || '', tel1: c[3] || '', tel2: c[4] || '' });
    });
    if (!rows.length) { $('pcImpOut').textContent = 'Aucune ligne reconnue (vérifiez le format).'; return; }
    if (!confirm('Importer ' + rows.length + ' contact(s) ?')) return;
    $('pcImpBtn').disabled = true;
    api('importContacts', { rows: rows }).then(function (r) {
      $('pcImpOut').innerHTML = '✓ ' + r.n + ' contact(s) importé(s).' + (r.ignores.length ? ' <span class="warn-text">Lignes ignorées : ' + r.ignores.join(', ') + '</span>' : '');
      $('pcPaste').value = '';
      loadContacts();
    }).catch(function (err) { $('pcImpOut').textContent = err.message; })
      .finally(function () { $('pcImpBtn').disabled = false; });
  }

  /** Volet Professeurs : liste (comptes, mutations) ou suivi (cahier de textes, appels). */
  function pmSectTout() {
    var x = document.querySelector('input[name="pmSect"]:checked');
    return !x || x.value === 'tout';
  }

  /** Classes : pour un professeur (ses classes) ou un surveillant général (son secteur). */
  function pmRoleSync() {
    var r = $('pmRole').value, p = state.editProf;
    // la matière ne concerne que les professeurs
    $('pmMatiereWrap').classList.toggle('hidden', r !== 'prof');
    $('pmNewWrap').classList.toggle('hidden', !!p || r !== 'prof');   // arrivée / poste repris : professeurs seulement
    $('pmTitle').textContent = p ? 'Modifier : ' + p.name : r === 'prof' ? 'Nouveau professeur' : 'Nouveau compte : ' + $('pmRole').selectedOptions[0].textContent.replace(/ \(.*\)/, '');
    $('pmName').placeholder = r === 'surveillant' ? 'Ex. : Surveillant général 2 (ou son nom)' : r === 'prof' ? 'Ex. : Mohamed Benali' : 'Nom et prénom';
    $('pmRoleHelp').classList.toggle('hidden', r !== 'surveillant');
    $('pmRoleHelp').innerHTML = '👮 Il peut y avoir plusieurs surveillants généraux : créez un compte pour chacun (ex. « Surveillant général 2 ») ' +
      'et cochez ci-dessous <b>son secteur</b>. Chacun voit d\'abord ses classes ; sans case cochée, il suit tout le lycée.';
    $('pmSectMode').classList.toggle('hidden', r !== 'surveillant');
    var tout = r === 'surveillant' && pmSectTout();
    Array.prototype.forEach.call(document.querySelectorAll('#pmSectMode .seg-btn'), function (l) {
      l.classList.toggle('active', l.querySelector('input').checked);
    });
    $('pmClassesWrap').classList.toggle('hidden', (r !== 'prof' && r !== 'surveillant') || tout);
    $('pmClassesWrap').querySelector('span').textContent = r === 'surveillant' ? 'Secteur (classes suivies)' : 'Classes';
    if ((state.profsData && state.profsData.classes || []).length) {
      $('pmClassesHelp').textContent = r === 'surveillant' ? 'Cochez les classes de ce surveillant général : il ne verra que celles-ci.'
        : 'Cochez ses classes. Celles de l\'emploi du temps sont ajoutées automatiquement.';
    }
  }

  /** Répartition : une classe → ses professeurs (cases à cocher, enregistrement immédiat). */
  function openRepartition() {
    $('rpOut').innerHTML = '<p class="muted">Chargement…</p>';
    api('profs').then(function (res) {
      state.profsData = res;
      var cls = res.classes || [];
      if (!state.rpClasse || cls.indexOf(state.rpClasse) < 0) state.rpClasse = cls[0] || '';
      renderRepartition();
    }).catch(function (err) { dirError($('rpOut'), err); });
  }

  function renderRepartition() {
    var res = state.profsData, c = state.rpClasse;
    if (!res) return;
    $('rpClasses').innerHTML = (res.classes || []).map(function (x) {
      var n = res.profs.filter(function (p) { return p.role === 'prof' && (p.classes.indexOf(x) >= 0 || (p.edtClasses || []).indexOf(x) >= 0); }).length;
      return '<button type="button" class="chip-btn' + (x === c ? ' sel' : '') + '" data-rpc="' + esc(x) + '">' + esc(x) + ' <small>' + n + '</small></button>';
    }).join('') || '<p class="muted">Importez d\'abord les listes d\'élèves (tuile Importer).</p>';
    if (!c) { $('rpOut').innerHTML = ''; return; }
    var profs = res.profs.filter(function (p) { return p.role === 'prof'; })
      .sort(function (a, b) { return (a.matiere || '').localeCompare(b.matiere || '') || a.name.localeCompare(b.name); });
    var mat = '';
    $('rpOut').innerHTML = '<p><b>' + esc(c) + '</b> · ' + profs.filter(function (p) { return p.classes.indexOf(c) >= 0 || (p.edtClasses || []).indexOf(c) >= 0; }).length +
      ' professeur(s)</p><div class="rp-list">' + profs.map(function (p) {
        var edt = (p.edtClasses || []).indexOf(c) >= 0, on = p.classes.indexOf(c) >= 0 || edt;
        var h = (p.matiere || 'Sans matière') !== mat ? '<p class="niv-title">' + esc(mat = p.matiere || 'Sans matière') + '</p>' : '';
        return h + '<label class="rp-item' + (on ? ' on' : '') + '"><input type="checkbox" data-rpr="' + p.row + '"' + (on ? ' checked' : '') + (edt ? ' disabled' : '') + '> ' +
          esc(p.name) + (edt ? ' <small>🕘 emploi du temps</small>' : '') + '</label>';
      }).join('') + '</div>';
  }

  function onRepartition(ev) {
    var i = ev.target;
    if (!i.hasAttribute || !i.hasAttribute('data-rpr')) return;
    var p = state.profsData.profs.filter(function (x) { return String(x.row) === i.getAttribute('data-rpr'); })[0], c = state.rpClasse;
    if (!p) return;
    var classes = p.classes.filter(function (x) { return x !== '*' && x !== c; });
    if (i.checked) classes.push(c);
    i.disabled = true;
    api('saveProf', { row: p.row, origName: p.name, name: p.name, matiere: p.matiere || '', role: p.role, classes: classes }).then(function () {
      p.classes = classes;
      toast((i.checked ? '✓ ' + c + ' donnée à ' : c + ' retirée à ') + p.name, 'ok');
      renderRepartition();
    }).catch(function (err) { i.checked = !i.checked; i.disabled = false; toast(err.network ? 'Connexion nécessaire.' : err.message, 'err', 4000); });
  }

  function setProfSeg(p) {
    state.profSeg = p;
    document.querySelectorAll('#profSeg [data-prs]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-prs') === p); });
    $('profsListe').classList.toggle('hidden', p !== 'liste');
    $('profsClasses').classList.toggle('hidden', p !== 'classes');
    $('dirEquipe').classList.toggle('hidden', p !== 'suivi');
    if (p === 'suivi') openEquipe(); else if (p === 'classes') openRepartition(); else loadProfs();
  }

  function setParPane(p) {
    document.querySelectorAll('#parSeg [data-par]').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-par') === p); });
    $('parContacts').classList.toggle('hidden', p !== 'contacts');
    $('parConv').classList.toggle('hidden', p !== 'conv');
    if (p === 'contacts') openContacts();
  }

  function onConvListClick(ev) {
    var id = ev.target.getAttribute('data-convprint');
    var find = function (x) { return (state.convs || []).filter(function (c) { return c.id === x; })[0]; };
    if (id) { var c = find(id); if (c) printConvocation(c); return; }
    id = ev.target.getAttribute('data-convedit');
    if (id) { var c2 = find(id); if (c2) openConvModal(c2); return; }
    var al = ev.target.getAttribute('data-alconv');
    if (al) {
      var p = al.split('|');
      openConvModal(null, { classe: p[0], n: p[1], motif: 'Absences non justifiées',
        detail: p[2] + ' heure(s) d\'absence non justifiées depuis le ' + fmtDate(schoolYearStart()) + '.' });
    }
  }

  function convHtml(c, copie) {
    var school = CFG.SCHOOL_FR || 'Lycée Al Baroudi', schoolAr = CFG.SCHOOL_AR || 'ثانوية البارودي';
    var j = c.dateRdv ? (jourOf(c.dateRdv) || 'Dimanche') : '';
    var quandFr = c.dateRdv ? 'le <b>' + esc(j) + ' ' + fmtDate(c.dateRdv) + '</b>' + (c.heureRdv ? ' à <b>' + esc(c.heureRdv) + '</b>' : '') :
      '<b>dans les plus brefs délais</b>';
    var quandAr = c.dateRdv ? 'يوم <b>' + esc(JOURS_AR[j] || '') + ' ' + fmtDate(c.dateRdv) + '</b>' + (c.heureRdv ? ' على الساعة <b>' + esc(c.heureRdv) + '</b>' : '') :
      '<b>في أقرب الآجال</b>';
    return '<div class="convoc">' +
      '<div class="c-head"><div>Royaume du Maroc<br>Ministère de l\'Éducation nationale,<br>du Préscolaire et des Sports<br><b>' + esc(school) + '</b></div>' +
        '<div class="ar" dir="rtl">المملكة المغربية<br>وزارة التربية الوطنية<br>والتعليم الأولي والرياضة<br><b>' + esc(schoolAr) + '</b></div></div>' +
      '<h2>Convocation · <span dir="rtl">استدعاء</span></h2>' +
      '<div class="c-ref">' + esc(c.name) + ' · ' + esc(c.classe) + ' · N° ' + esc(c.n) + (c.massar ? ' · Massar ' + esc(c.massar) : '') + '</div>' +
      '<div class="c-cols"><div class="fr">' +
        '<p>Madame, Monsieur,</p>' +
        '<p>Vous êtes prié(e) de vous présenter au lycée ' + quandFr + ', auprès du Surveillant général, au sujet de votre enfant <b>' +
          esc(c.name) + '</b> (classe ' + esc(c.classe) + ') : <b>' + esc(c.motif) + '</b>.</p>' +
        (c.detail ? '<p class="c-detail">' + esc(c.detail) + '</p>' : '') +
        '<p>Veuillez agréer nos salutations distinguées.</p></div>' +
      '<div class="ar" dir="rtl">' +
        '<p>السيد(ة) ولي أمر التلميذ(ة)،</p>' +
        '<p>المرجو منكم الحضور إلى الثانوية ' + quandAr + '، لدى الحارس العام، بخصوص ابنكم/ابنتكم <b>' + esc(c.name) +
          '</b> (القسم ' + esc(c.classe) + '): <b>' + esc(MOTIF_CONV_AR[c.motif] || c.motif) + '</b>.</p>' +
        '<p>وتقبلوا فائق التقدير والاحترام.</p></div></div>' +
      '<div class="c-sign"><span>Le ' + fmtDate(today()) + '</span><span class="b-sig">Le Directeur · <span dir="rtl">المدير</span><br><small>Signature et cachet · التوقيع والخاتم</small></span></div>' +
      '<div class="c-copy">' + copie + '</div>' +
    '</div>';
  }

  function printConvocation(c) {
    $('printArea').innerHTML = '<div class="convocs">' + convHtml(c, 'Exemplaire parent · نسخة ولي الأمر') +
      convHtml(c, 'Exemplaire administration · نسخة الإدارة') + '</div>';
    setTimeout(function () { window.print(); }, 50);
  }

  function onConvAlerts() {
    var box = $('convAlerts');
    var seuil = 10;
    box.innerHTML = '<p class="muted">Calcul…</p>';
    api('report', { from: schoolYearStart(), to: today() }).then(function (res) {
      var S = computeStats(res.rows, state.profile.classes, seuil);
      box.innerHTML = '<div class="card"><h3>⚠ Élèves avec ' + seuil + ' h ou plus non justifiées</h3>' +
        (S.alertes.length ? S.alertes.map(function (e) {
          return '<div class="row al-row"><span><b>' + esc(e.name) + '</b> <span class="muted small">' + esc(e.classe) + ' · N° ' + e.n +
            '</span></span><span class="chip absent">' + e.nj + ' h</span>' +
            '<button type="button" class="btn-link" data-alconv="' + esc(e.classe) + '|' + e.n + '|' + e.nj + '">✉ Convoquer</button></div>';
        }).join('') : '<p class="muted">Aucun élève au-dessus du seuil. 👍</p>') + '</div>';
    }).catch(function (err) { dirError(box, err); });
  }

  /* ================================================================ */
  /* Fiche élève (historique + comportement + convocations)           */
  /* ================================================================ */

  function ficheRapportsHtml(list) {
    var actifs = list.filter(function (r) { return r.statut !== 'Archivé'; }), arch = list.filter(function (r) { return r.statut === 'Archivé'; });
    var aTraiter = actifs.filter(function (r) { return r.statut !== 'Traité' && r.type !== 'Positif'; }).length;
    return '<div id="hRaps"><h4 class="hist-t">Comportement (' + actifs.length + ')' + (aTraiter ? ' · <span class="bad-t">' + aTraiter + ' à traiter</span>' : '') + '</h4>' +
      (actifs.length ? actifs.map(function (r) { return rapportHtml(r, 'fiche'); }).join('') : '<p class="muted small">Aucun rapport en cours.</p>') +
      (arch.length ? '<details class="rap-arch"><summary>🗄 Rapports archivés (' + arch.length + ')</summary>' +
        arch.map(function (r) { return rapportHtml(r, 'fiche'); }).join('') + '</details>' : '') + '</div>';
  }

  /** Traité / archivé depuis la fiche de l'élève. */
  function onFicheRapport(ev) {
    var b = ev.target.closest && ev.target.closest('[data-rapf]');
    var h = state.hist;
    if (!b || !h || !h.fiche) return;
    var id = b.getAttribute('data-id'), statut = b.getAttribute('data-rapf');
    var r = h.fiche.rapports.filter(function (x) { return x.id === id; })[0];
    if (!r) return;
    var suivi = null;
    if (statut === 'Traité' && r.statut !== 'Archivé') {
      suivi = prompt('Ce qui a été fait (facultatif)', r.suivi || '');
      if (suivi === null) return;
    }
    if (statut === 'Archivé' && r.statut !== 'Traité' && !confirm('Archiver ce rapport ? Il sera aussi marqué traité et disparaîtra de la liste du directeur (il reste dans la fiche).')) return;
    b.disabled = true;
    api('traiterRapport', { id: id, statut: statut, suivi: suivi }).then(function () {
      r.statut = statut;
      if (suivi != null) r.suivi = suivi;
      $('hRaps').outerHTML = ficheRapportsHtml(h.fiche.rapports);
      (state.rapports || []).forEach(function (x) { if (x.id === id) { x.statut = statut; if (suivi != null) x.suivi = suivi; } });
      toast(statut === 'Archivé' ? '🗄 Archivé : il ne s\'affiche plus chez le directeur' : statut === 'Traité' ? '✓ Traité' : 'Remis à traiter', 'ok');
      loadRapAlert();
    }).catch(function (err) { b.disabled = false; toast(err.network ? 'Pas de connexion.' : err.message, 'err'); });
  }

  function loadFiche() {
    var h = state.hist;
    var box = $('hFiche');
    if (!h || !isStaff()) { box.innerHTML = ''; return; }
    box.innerHTML = '<p class="muted">Chargement de la fiche…</p>';
    api('fiche', { classe: h.classe, n: h.n, from: h.from, to: h.to }).then(function (res) {
      if (!state.hist || state.hist.n !== h.n || state.hist.classe !== h.classe) return;
      h.fiche = res;
      $('hFicheBtn').disabled = false;
      $('hConvBtn').disabled = false;
      var st = h.student || {}, canC = can('parents');
      box.innerHTML = (canC ? '<div class="pc-fiche"><div class="pc-h"><span><b>👪 Parents</b>' +
          (res.contact ? '<small>' + contactLine(res.contact) + (res.contact.remarque ? ' · ' + esc(res.contact.remarque) : '') + '</small>' : '<small class="warn-text">Aucun contact enregistré</small>') +
          '</span><button type="button" class="btn-outline btn-small-x" id="hContactBtn">' + (res.contact ? '✎ Modifier' : '+ Ajouter') + '</button></div>' +
          (res.contact && res.contact.tel1 ? '<div class="pc-tels">' + telHtml(res.contact, st.name || '', h.classe) + '</div>' : '') + '</div>' : '') +
        ((res.autorisations || []).length ? '<h4 class="hist-t">Autorisations et dispenses (' + res.autorisations.length + ')</h4>' +
          res.autorisations.map(function (a) {
            var on = a.du <= today() && today() <= a.au;
            return '<div class="small">' + auIcon(a.type) + ' <b>' + esc(a.type) + '</b> · ' + auPeriode(a) + (on ? ' <span class="pill ok">En cours</span>' : '') +
              (a.detail ? ' · ' + esc(a.detail) : '') + '</div>';
          }).join('') : '') +
        ficheRapportsHtml(res.rapports) +
        '<h4 class="hist-t">Retards à l\'entrée (' + res.entrees.length + ')</h4>' +
        (res.entrees.length ? res.entrees.map(function (e) {
          return '<div class="small">' + fmtDate(e.date) + ' à ' + esc(e.heure) + (e.motif ? ' · ' + esc(e.motif) : '') + '</div>';
        }).join('') : '<p class="muted small">Aucun.</p>') +
        '<h4 class="hist-t">Convocations des parents (' + res.convocations.length + ')</h4>' +
        (res.convocations.length ? res.convocations.map(function (c) {
          return '<div class="small">' + esc(c.motif) + (c.dateRdv ? ' · RDV ' + fmtDate(c.dateRdv) : '') + ' · <b>' + esc(c.statut) + '</b>' +
            (c.note ? ' · ' + esc(c.note) : '') + '</div>';
        }).join('') : '<p class="muted small">Aucune.</p>');
    }).catch(function (err) {
      box.innerHTML = '<p class="muted small">' + (err.network ? 'Fiche : connexion nécessaire.' : esc(err.message)) + '</p>';
    });
  }

  function printFiche() {
    var h = state.hist;
    if (!h || !h.fiche) return;
    var H = h.H, f = h.fiche, st = h.student || {};
    var school = CFG.SCHOOL_FR || 'Lycée Al Baroudi', schoolAr = CFG.SCHOOL_AR || 'ثانوية البارودي';
    var tr = function (cells) { return '<tr>' + cells.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; };
    var th = function (cells) { return '<tr>' + cells.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr>'; };
    $('printArea').innerHTML = '<div class="fiche">' +
      '<div class="c-head"><div><b>' + esc(school) + '</b><br>Année scolaire ' + esc(CFG.YEAR || '') + '</div>' +
        '<div class="ar" dir="rtl"><b>' + esc(schoolAr) + '</b></div></div>' +
      '<h2>Fiche de suivi de l\'élève · <span dir="rtl">بطاقة تتبع التلميذ(ة)</span></h2>' +
      '<p class="f-id"><b>' + esc(st.name || ('N° ' + h.n)) + '</b> · ' + esc(h.classe) + ' · N° ' + esc(h.n) +
        (st.massar ? ' · Massar ' + esc(st.massar) : '') + ' · du ' + fmtDate(h.from) + ' au ' + fmtDate(h.to) + '</p>' +
      '<table class="f-sum"><tr><td><b>' + H.abs + '</b> h d\'absence</td><td><b>' + H.just + '</b> justifiées</td>' +
        '<td><b>' + (H.abs - H.just) + '</b> non justifiées</td><td><b>' + H.ret + '</b> retards</td><td><b>' + f.entrees.length +
        '</b> retards à l\'entrée</td><td><b>' + f.rapports.length + '</b> rapports</td></tr></table>' +
      '<h3>Absences par matière</h3><table>' + th(['Matière', 'Absences', 'Retards', 'Séances']) +
        H.matieres.map(function (m) { return tr([esc(m.matiere), m.abs || '', m.ret || '', m.seances]); }).join('') + '</table>' +
      '<h3>Comportement</h3>' + (f.rapports.length ? '<table>' + th(['Date', 'Type', 'Gravité', 'Faits', 'Professeur', 'Suivi']) +
        f.rapports.map(function (r) {
          return tr([fmtDate(r.date), esc(r.type), esc(r.gravite), esc(r.description), esc(r.auteur), esc(r.statut + (r.suivi ? ' : ' + r.suivi : ''))]);
        }).join('') + '</table>' : '<p>Aucun rapport.</p>') +
      '<h3>Convocations des parents</h3>' + (f.convocations.length ? '<table>' + th(['Créée le', 'Motif', 'Rendez-vous', 'Statut', 'Note']) +
        f.convocations.map(function (c) {
          return tr([fmtDate(c.creee.slice(0, 10)), esc(c.motif), c.dateRdv ? fmtDate(c.dateRdv) + ' ' + esc(c.heureRdv) : '', esc(c.statut), esc(c.note)]);
        }).join('') + '</table>' : '<p>Aucune.</p>') +
      '<h3>Observations du conseil de classe · <span dir="rtl">ملاحظات مجلس القسم</span></h3><div class="f-obs"></div>' +
      '<p class="f-date">Imprimé le ' + fmtDate(today()) + '</p></div>';
    setTimeout(function () { window.print(); }, 50);
  }

  function bindRoles() {
    $('avisBox').addEventListener('click', function (ev) {
      var fb = ev.target.closest && ev.target.closest('[data-avfile]');
      if (fb) { showAvisFichier(fb.getAttribute('data-avfile')); return; }
      var id = ev.target.getAttribute('data-avis');
      if (!id) return;
      var seen = readJSON(LS.avisVus, []);
      seen.push(id);
      writeJSON(LS.avisVus, seen.slice(-100));
      renderAvis();
      api('avisLu', { id: id }).catch(function () {});
    });
    $('avBtn').addEventListener('click', onAvisPublish);
    $('avFile').addEventListener('change', onAvFile);
    $('avPreview').addEventListener('click', function (ev) { if (ev.target.id === 'avFileDel') clearAvFile(); });
    $('avTypes').addEventListener('click', function (ev) {
      var b = ev.target.closest('.av-type');
      if (!b) return;
      document.querySelectorAll('#avTypes .av-type').forEach(function (x) { x.classList.toggle('sel', x === b); });
    });
    $('avPour').addEventListener('change', function () { $('avProfWrap').classList.toggle('hidden', $('avPour').value !== '__prof'); });
    $('eqBtn').addEventListener('click', loadEquipe);
    $('eqAllBtn').addEventListener('click', onEquipeAll);
    $('eqOut').addEventListener('click', onEquipeClick);
    $('avList').addEventListener('click', function (ev) {
      var fb = ev.target.closest && ev.target.closest('[data-avfile]');
      if (fb) { showAvisFichier(fb.getAttribute('data-avfile')); return; }
      var id = ev.target.getAttribute('data-delavis');
      if (id && confirm('Supprimer cet avis ?')) {
        api('deleteAvis', { id: id }).then(function () { loadAvis(); refreshProfile(false); })
          .catch(function (err) { toast(err.network ? 'Pas de connexion.' : err.message, 'err'); });
      }
    });
    $('rClasse').addEventListener('change', function () { eleveOptions($('rEleve'), $('rClasse').value); });
    $('rTypes').addEventListener('click', function (ev) {
      var t = ev.target.closest('[data-type]');
      if (t) setRType(t.getAttribute('data-type'));
    });
    $('rGrav').addEventListener('click', function (ev) {
      var g = ev.target.getAttribute('data-g');
      if (g) setRGrav(g);
    });
    $('rSend').addEventListener('click', onRapportSend);
    $('rFiltre').addEventListener('change', renderRapports);
    $('rList').addEventListener('click', onRapportAction);
    $('dashList').addEventListener('click', onDashBody);
    state.dashAuto = setInterval(dashAutoTick, 120000);
    $('ceProf').addEventListener('change', renderCeEdt);
    $('grSheet').addEventListener('click', onGrSheet);
    $('themeChoix').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-theme]');
      if (b) setTheme(b.getAttribute('data-theme'));
    });
    setTheme(localStorage.getItem('hodor.theme') || 'bleu');
    $('avantBox').addEventListener('click', onAvant);
    $('auClasse').addEventListener('change', fillAuEleves);
    $('auBtn').addEventListener('click', onAutorSave);
    $('auFClasse').addEventListener('change', loadAutor);
    $('auFTout').addEventListener('change', loadAutor);
    $('auFType').addEventListener('change', renderAutor);
    $('auLClasse').addEventListener('change', renderAuClasse);
    $('dirAutor').addEventListener('click', onAutorAction);
    $('hFiche').addEventListener('click', onFicheRapport);
    $('hFiche').addEventListener('click', onRapportAction);
    $('cahBtn').addEventListener('click', loadCahier);
    $('bilBtn').addEventListener('click', function () { loadBilan().catch(function () {}); });
    $('bilXlsxBtn').addEventListener('click', onBilanExcel);
    $('bilSheetBtn').addEventListener('click', onBilanSheet);
    $('cahOut').addEventListener('click', onCahClick);
    $('rcSend').addEventListener('click', onRcSend);
    $('ceFile').addEventListener('change', onCertFile);
    $('ceSend').addEventListener('click', onCertSend);
    $('ceDu').addEventListener('change', function () { if (!$('ceAu').value || $('ceAu').value < $('ceDu').value) $('ceAu').value = $('ceDu').value; });
    $('dashCert').addEventListener('click', onCertAction);
    $('cmClose').addEventListener('click', function () { $('certModal').classList.add('hidden'); });
    $('dashCens').addEventListener('toggle', onCensBoxToggle, true);
    $('dashCens').addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-rcprint]');
      if (b) printRapCens(b.getAttribute('data-rcprint'));
    });
    $('exportStatsBtn').addEventListener('click', onExportStats);
    $('perChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-per]');
      if (!b) return;
      var r = periodRange(b.getAttribute('data-per'));
      $('fromDate').value = r[0]; $('toDate').value = r[1];
      Array.prototype.forEach.call($('perChips').children, function (x) { x.classList.toggle('sel', x === b); });
      onReport();
    });
    $('billetsBox').addEventListener('click', onBilletRecu);
    $('cahFilter').addEventListener('click', function (e) {
      var b = e.target.closest('[data-f]');
      if (b) { cah.filter = b.getAttribute('data-f'); renderCahier(); }
    });
    $('btType').addEventListener('click', function (e) {
      var b = e.target.closest('[data-bt]');
      if (!b) return;
      Array.prototype.forEach.call($('btType').children, function (x) { x.classList.toggle('sel', x === b); x.setAttribute('aria-checked', x === b); });
      var d = $('entDate').value || today();
      if (!$('entFrom').value) $('entFrom').value = d;
      if (!$('entTo').value) $('entTo').value = d;
      btChanged();
    });
    $('entClasse').addEventListener('change', function () { fillBtEleves(); autoMatiere(); btChanged(); });
    $('entDate').addEventListener('change', function () { autoMatiere(); btChanged(); loadEntrees(); });
    $('entHeure').addEventListener('change', function () { autoMatiere(); btChanged(); });
    $('entMotif').addEventListener('change', function () {
      $('entAutreWrap').classList.toggle('hidden', $('entMotif').value !== MOTIF_AUTRE);
      btChanged();
    });
    ['entEleve', 'entMatiere', 'entFrom', 'entTo'].forEach(function (id) { $(id).addEventListener('change', btChanged); });
    $('entAutre').addEventListener('input', btChanged);
    $('btPaper').addEventListener('click', onBtPaper);
    $('btDigital').addEventListener('click', onBtDigital);
    $('entList').addEventListener('click', onEntreeListClick);
    $('addConvBtn').addEventListener('click', function () { openConvModal(null); });
    $('convFiltre').addEventListener('change', renderConvocations);
    $('convAlertBtn').addEventListener('click', onConvAlerts);
    $('convList').addEventListener('click', onConvListClick);
    $('parSeg').addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-par]');
      if (b) setParPane(b.getAttribute('data-par'));
    });
    $('pcClasse').addEventListener('change', loadContacts);
    $('pcFiltre').addEventListener('change', renderContacts);
    $('pcList').addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-pc]');
      if (!b) return;
      var k = b.getAttribute('data-pc').split('|');
      var e = (state.contacts || []).filter(function (x) { return x.classe === k[0] && x.n === Number(k[1]); })[0];
      if (e) openContactModal(e.classe, e.n, e.contact, e.name);
    });
    $('pcForm').addEventListener('submit', onContactSave);
    $('pcCancel').addEventListener('click', function () { $('pcModal').classList.add('hidden'); });
    $('pcImpBtn').addEventListener('click', onContactsImport);
    $('hFiche').addEventListener('click', function (ev) {
      if (!ev.target.closest || !ev.target.closest('#hContactBtn') || !state.hist || !state.hist.fiche) return;
      var h = state.hist;
      openContactModal(h.classe, Number(h.n), h.fiche.contact, (h.student || {}).name);
    });
    $('convAlerts').addEventListener('click', onConvListClick);
    $('cvClasse').addEventListener('change', function () { eleveOptions($('cvEleve'), $('cvClasse').value); });
    $('convForm').addEventListener('submit', onConvSave);
    $('cvCancel').addEventListener('click', closeConvModal);
    $('hFicheBtn').addEventListener('click', printFiche);
    $('hConvBtn').addEventListener('click', function () {
      var h = state.hist;
      if (!h) return;
      var nj = h.H.abs - h.H.just;
      openConvModal(null, { classe: h.classe, n: h.n, motif: nj ? 'Absences non justifiées' : 'Comportement',
        detail: nj ? nj + ' heure(s) d\'absence non justifiées du ' + fmtDate(h.from) + ' au ' + fmtDate(h.to) + '.' : '' });
    });
    $('cahierInput').addEventListener('input', function () { state.dirty = true; });
    document.addEventListener('click', function (ev) {
      if (ev.target.closest && ev.target.closest('#dashRapBtn')) showScreen('Rapports');
    });
  }

  /* ---------- Rôles ---------- */

  var ROLE_LABEL = { prof: 'Professeur', directeur: 'Directeur', censeur: 'Censeur', surveillant: 'Surveillant général' };
  var ROLE_TAB = { directeur: 'Direction', censeur: 'Censeur', surveillant: 'Surveillance' };
  var PERMS = {
    profs: ['directeur', 'censeur'], edt: ['directeur', 'censeur'], cal: ['directeur', 'censeur'], cahier: ['directeur', 'censeur'],
    avis: ['directeur', 'censeur'], justif: ['directeur', 'surveillant'], parents: ['directeur', 'surveillant'],
    entree: ['directeur', 'surveillant'], traiter: ['directeur', 'surveillant']
  };

  /** Rôle du compte connecté (« admin » des anciennes versions = directeur). */
  function role() {
    var r = state.profile && state.profile.role;
    return r === 'admin' ? 'directeur' : (ROLE_LABEL[r] ? r : 'prof');
  }
  function isStaff() { return !!state.profile && role() !== 'prof'; }
  function can(what) { return isStaff() && (PERMS[what] || []).indexOf(role()) >= 0; }
  function isAdmin() { return isStaff(); }
  /** Secteur du surveillant général (classes attribuées par le directeur) ; [] = toutes. */
  function secteur() { return role() === 'surveillant' ? (state.profile.secteur || []) : []; }
  function canSuivi() { return isStaff() && role() !== 'censeur'; }
  function canPane(name) {
    var b = document.querySelector('.seg-btn[data-dir="' + name + '"]');
    var r = b && b.getAttribute('data-roles');
    return !!b && (!r || r.split(' ').indexOf(role()) >= 0);
  }

  /** Compare deux versions « 1.30.0 » ; renvoie <0, 0 ou >0. */
  function cmpVer(a, b) {
    var x = String(a || '0').split('.'), y = String(b || '0').split('.');
    for (var i = 0; i < 3; i++) { var d = (Number(x[i]) || 0) - (Number(y[i]) || 0); if (d) return d; }
    return 0;
  }

  /** Version du Code.gs : affichée dans Compte ; la direction est prévenue s'il est en retard sur l'application. */
  function showApiVersion() {
    var api = (state.profile && state.profile.api) || '';
    $('apiVersion').textContent = api ? 'v' + api : 'ancienne (avant 1.31)';
    var old = !api || cmpVer(api, VERSION) < 0;
    $('apiWarn').classList.toggle('hidden', !(old && role() === 'directeur'));
    $('apiWarn').innerHTML = '⚠ <b>Apps Script n\'est pas à jour</b> (' + (api ? 'v' + esc(api) : 'version antérieure à 1.31') +
      ', application v' + VERSION + '). Certaines fonctions (rapports du censeur, certificats…) ne marchent pas : ' +
      'copiez le nouveau Code.gs puis Implémenter → Gérer les implémentations → ✏️ → Nouvelle version.';
  }

  /** Onglets et volets selon le rôle. */
  function applyRole() {
    showApiVersion();
    var staff = isStaff();
    $('tabDirection').classList.toggle('hidden', !staff);
    document.querySelector('.tab[data-tab="Appel"]').classList.toggle('hidden', staff);
    $('tabJour').classList.toggle('hidden', staff);
    $('tabNotes').classList.toggle('hidden', staff);
    // le décompte hebdomadaire / mensuel des absences est le travail de la surveillance, pas du professeur
    // absences des élèves : directeur et surveillants (pas le censeur ni les professeurs)
    document.querySelector('.tab[data-tab="Suivi"]').classList.toggle('hidden', !canSuivi());
    $('elSearchBox').classList.toggle('hidden', !canSuivi());
    $('feuilleBox').classList.toggle('hidden', !canSuivi());
    $('impPrCard').classList.toggle('hidden', role() !== 'directeur');
    // censeur : emploi du temps seulement (les élèves, leurs absences et leurs notes ne le concernent pas)
    $('impElCard').classList.toggle('hidden', role() === 'censeur');
    $('expElBtn').classList.toggle('hidden', role() === 'censeur');
    $('expElPrintRow').classList.toggle('hidden', role() === 'censeur');
    $('expElFiltres').classList.toggle('hidden', role() === 'censeur');
    document.querySelector('.tab[data-tab="Rapports"]').classList.toggle('hidden', role() === 'censeur');
    $('dashAbsBox').classList.toggle('hidden', !canSuivi());
    $('tabDirLabel').textContent = ROLE_TAB[role()] || 'Direction';
    $('dirTitle').textContent = ROLE_TAB[role()] === 'Censeur' ? 'Censeur · الناظر' :
      ROLE_TAB[role()] === 'Surveillance' ? 'Surveillance générale · الحراسة العامة' : 'Direction · الإدارة';
    document.querySelectorAll('.seg-btn[data-dir]').forEach(function (b) {
      b.classList.toggle('hidden', !canPane(b.getAttribute('data-dir')));
    });
    $('hStaffBtns').classList.toggle('hidden', !staff);
    $('hConvBtn').classList.toggle('hidden', !can('parents'));
    $('rListTitle').textContent = staff ? 'Rapports reçus' : 'Mes rapports';
  }

  function onJustify(from, to, motif) {
    var h = state.hist;
    if (!h) return;
    if (!from || !to || from > to) { $('hError').textContent = 'Période invalide.'; return; }
    api('justify', { classe: h.classe, n: h.n, from: from, to: to, motif: motif }).then(function (res) {
      toast(motif ? res.count + ' absence(s) justifiée(s) ✓' : 'Justification retirée (' + res.count + ')', 'ok');
      // recharger l'historique (et le Suivi s'il est affiché)
      $('hFrom').value = h.from; $('hTo').value = h.to;
      onHistShow();
      if (state.report && !$('reportOut').classList.contains('hidden')) onReport();
    }).catch(function (err) {
      $('hError').textContent = err.network ? 'Connexion nécessaire.' : err.message;
    });
  }

  /* ---------- Statistiques (Suivi) ---------- */

  var JOURS_COURTS = { Lundi: 'Lun', Mardi: 'Mar', Mercredi: 'Mer', Jeudi: 'Jeu', Vendredi: 'Ven', Samedi: 'Sam' };

  /** Calcule les indicateurs à partir des lignes du Suivi et de l'effectif des classes. */
  function computeStats(rows, classes, seuil) {
    var size = {};
    (classes || []).forEach(function (c) { size[c.name] = c.students.length; });
    var sessions = {}, perClasse = {}, perMat = {}, perJour = {}, perHeure = {}, perSem = {}, perEleve = {};
    rows.forEach(function (r) {
      var sk = r.date + '|' + r.seance + '|' + r.classe;
      if (!sessions[sk]) {
        sessions[sk] = true;
        var pc = perClasse[r.classe] = perClasse[r.classe] || { label: r.classe, abs: 0, places: 0 };
        pc.places += size[r.classe] || 0;
      }
      if (r.statut !== 'Absent') return;
      perClasse[r.classe].abs++;
      var m = r.matiere || '—';
      perMat[m] = (perMat[m] || 0) + 1;
      var j = jourOf(r.date) || 'Dimanche';
      perJour[j] = (perJour[j] || 0) + 1;
      var h = r.seance.slice(0, 5);
      perHeure[h] = (perHeure[h] || 0) + 1;
      var w = weekStart(r.date);
      perSem[w] = (perSem[w] || 0) + 1;
      var ek = r.classe + '|' + r.n;
      var e = perEleve[ek] = perEleve[ek] || { classe: r.classe, n: r.n, name: r.name, nj: 0, abs: 0 };
      e.abs++;
      if (!r.justif) e.nj++;
    });
    var totAbs = 0, totPlaces = 0;
    var classesList = Object.keys(perClasse).map(function (k) {
      var c = perClasse[k];
      totAbs += c.abs; totPlaces += c.places;
      return { label: c.label, value: c.places ? c.abs / c.places * 100 : 0, abs: c.abs };
    }).sort(function (a, b) { return b.value - a.value; });
    var toList = function (o, order) {
      var keys = order ? order.filter(function (k) { return o[k] != null; }) : Object.keys(o);
      var l = keys.map(function (k) { return { label: k, value: o[k] }; });
      return order ? l : l.sort(function (a, b) { return b.value - a.value; });
    };
    return {
      taux: totPlaces ? totAbs / totPlaces * 100 : 0, abs: totAbs, sessions: Object.keys(sessions).length,
      classes: classesList,
      matieres: toList(perMat),
      jours: toList(perJour, JOURS),
      heures: toList(perHeure, SEANCES.map(function (s) { return s.slice(0, 5); })),
      semaines: toList(perSem, Object.keys(perSem).sort()),
      alertes: Object.keys(perEleve).map(function (k) { return perEleve[k]; })
        .filter(function (e) { return e.nj >= seuil; })
        .sort(function (a, b) { return b.nj - a.nj || a.classe.localeCompare(b.classe) || a.n - b.n; })
    };
  }

  function weekStart(date) {
    var p = date.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    var k = (d.getUTCDay() + 6) % 7; // lundi = 0
    d.setUTCDate(d.getUTCDate() - k);
    return d.toISOString().slice(0, 10);
  }

  /** Barres horizontales : une seule série, valeurs écrites au bout de chaque barre. */
  function bars(list, fmt, labelFmt) {
    if (!list.length) return '<p class="muted small">Pas de données.</p>';
    var max = Math.max.apply(null, list.map(function (x) { return x.value; })) || 1;
    return '<div class="bars">' + list.map(function (x) {
      var lab = labelFmt ? labelFmt(x.label) : x.label;
      var val = fmt ? fmt(x) : String(x.value);
      return '<div class="bar-row" title="' + esc(lab + ' : ' + val) + '"><span class="bar-l">' + esc(lab) + '</span>' +
        '<span class="bar-t"><span class="bar-f" style="width:' + Math.max(2, x.value / max * 100).toFixed(1) + '%"></span></span>' +
        '<span class="bar-v">' + esc(val) + '</span></div>';
    }).join('') + '</div>';
  }

  function pct(v) { return v.toFixed(1).replace('.', ',') + ' %'; }

  function renderStats() {
    var box = $('statsOut');
    if (!state.report) { box.innerHTML = ''; return; }
    var seuil = Number($('statSeuil') && $('statSeuil').value) || 5;
    var S = computeStats(state.report.rows, state.profile && state.profile.classes, seuil);
    state.report.stats = S;
    box.innerHTML =
      '<div class="stat-hero"><b>' + pct(S.taux) + '</b><span>taux d\'absence (absences ÷ élèves attendus sur ' + S.sessions + ' séances)</span></div>' +
      '<h4 class="hist-t">Taux d\'absence par classe</h4>' + bars(S.classes, function (x) { return pct(x.value); }) +
      '<h4 class="hist-t">Absences par matière</h4>' + bars(S.matieres) +
      '<h4 class="hist-t">Absences par jour de la semaine</h4>' + bars(S.jours) +
      '<h4 class="hist-t">Absences par heure</h4>' + bars(S.heures) +
      (S.semaines.length > 1 ? '<h4 class="hist-t">Évolution par semaine</h4>' +
        bars(S.semaines, null, function (w) { return 'Sem. ' + fmtDate(w).slice(0, 5); }) : '') +
      '<h4 class="hist-t">⚠ Alertes : élèves avec au moins ' +
        '<input id="statSeuil" type="number" min="1" max="99" value="' + seuil + '" class="mini-input"> absences non justifiées</h4>' +
      (S.alertes.length ? '<div class="table-wrap"><table class="table"><thead><tr><th>Élève</th><th>Classe</th>' +
        '<th class="num">Non just.</th><th class="num">Total</th></tr></thead><tbody>' +
        S.alertes.map(function (e) {
          return '<tr class="tap" data-classe="' + esc(e.classe) + '" data-n="' + e.n + '"><td>' + esc(e.name) +
            '<span class="sub">N° ' + e.n + '</span></td><td>' + esc(e.classe) + '</td><td class="num abs">' + e.nj +
            '</td><td class="num">' + e.abs + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted small">Aucun élève au-dessus du seuil. 👍</p>') +
      (isAdmin() ? '<h4 class="hist-t">Appels faits par professeur</h4><div id="statProfs"><p class="muted small">Chargement…</p></div>' : '');
    if (isAdmin()) loadStatProfs();
  }

  function loadStatProfs() {
    var r = state.report;
    api('stats', { from: r.from, to: r.to }).then(function (res) {
      var el = $('statProfs');
      if (!el) return;
      el.innerHTML = '<p class="muted small">' + res.jours + ' jour(s) de classe' +
        (res.vacJours ? ', ' + res.vacJours + ' jour(s) de vacances exclus' : '') + '.</p>' +
        (res.profs.length ? '<div class="table-wrap"><table class="table"><thead><tr><th>Professeur</th>' +
          '<th class="num">Faits</th><th class="num">Prévus</th><th class="num">%</th><th class="num">Absent</th></tr></thead><tbody>' +
          res.profs.map(function (p) {
            var rate = p.prevus ? p.faits / p.prevus * 100 : 100;
            var cls = rate >= 90 ? 'good' : rate >= 70 ? 'warn' : 'bad';
            return '<tr><td>' + esc(p.name) + (p.matiere ? '<span class="sub">' + esc(p.matiere) + '</span>' : '') + '</td>' +
              '<td class="num">' + p.faits + '</td><td class="num">' + p.prevus + '</td>' +
              '<td class="num"><span class="rate ' + cls + '">' + (cls === 'good' ? '✔ ' : cls === 'warn' ? '▲ ' : '✖ ') +
              Math.round(rate) + '</span></td><td class="num">' + (p.absent ? '<span class="t-absent">' + p.absent + '</span>' : '') + '</td></tr>';
          }).join('') + '</tbody></table></div>' : '<p class="muted small">Pas encore d\'emploi du temps.</p>');
    }).catch(function (err) {
      var el = $('statProfs');
      if (el) el.innerHTML = '<p class="muted small">' + esc(err.network ? 'Connexion nécessaire.' : err.message) + '</p>';
    });
  }

  /* ---------- Calendrier : vacances et absences des professeurs (direction) ---------- */

  function loadCal() {
    var box = $('vacList');
    if (!state.calData) box.innerHTML = '<p class="muted">Chargement…</p>';
    return api('calendrier').then(function (res) {
      state.calData = res;
      // le calendrier sert aussi à l'écran d'appel
      if (state.profile) {
        state.profile.vacances = res.vacances.map(function (v) { return { du: v.du, au: v.au, label: v.label }; });
        writeJSON(LS.profile, state.profile);
      }
      renderCal();
    }).catch(function (err) { dirError(box, err); });
  }

  function periodTxt(du, au) {
    return du === au ? fmtDate(du) : 'du ' + fmtDate(du) + ' au ' + fmtDate(au);
  }

  function renderCal() {
    var d = state.calData, t = d.today;
    var vac = d.vacances.slice().sort(function (a, b) { return a.du.localeCompare(b.du); });
    $('vacList').innerHTML = vac.map(function (v) {
      var st = v.au < t ? 'past' : v.du <= t ? 'now' : '';
      return '<button type="button" class="cal-item ' + st + '" data-vac="' + v.row + '"><span class="m"><b>' + esc(v.label) + '</b>' +
        '<small>' + periodTxt(v.du, v.au) + (st === 'now' ? ' · en cours' : '') + '</small></span><span class="muted">✎</span></button>';
    }).join('') || '<p class="muted">Aucune date.</p>';
    var cg = d.conges.slice().sort(function (a, b) { return b.du.localeCompare(a.du); });
    $('congeList').innerHTML = cg.map(function (c) {
      var st = c.au < t ? 'past' : c.du <= t ? 'now' : '';
      return '<button type="button" class="cal-item conge ' + st + '" data-conge="' + c.row + '"><span class="m"><b>' + esc(c.prof) +
        '</b><small>' + esc(c.motif) + ' · ' + periodTxt(c.du, c.au) + (c.remplacant ? ' · remplacé par ' + esc(c.remplacant) : '') +
        '</small></span>' + (st === 'now' ? '<span class="tag absent">Absent</span>' : '<span class="muted">✎</span>') + '</button>';
    }).join('') || '<p class="muted">Aucune absence déclarée.</p>';
  }

  function openCalModal(type, item) {
    var d = state.calData;
    if (!d) return;
    state.editCal = { type: type, item: item };
    var isVac = type === 'vac';
    $('cmTitle').textContent = isVac ? (item ? 'Modifier les vacances' : 'Vacances / jour férié') :
      (item ? 'Modifier l\'absence' : 'Absence d\'un professeur');
    ['cmProfWrap', 'cmMotifWrap', 'cmRemplWrap'].forEach(function (id) { $(id).classList.toggle('hidden', isVac); });
    $('cmLabelWrap').classList.toggle('hidden', !isVac);
    var opts = d.profs.map(function (p) {
      return '<option value="' + esc(p.name) + '">' + esc(p.name + (p.matiere ? ' — ' + p.matiere : '')) + '</option>';
    }).join('');
    $('cmProf').innerHTML = opts;
    $('cmRempl').innerHTML = '<option value="">— Aucun —</option>' + opts;
    $('cmDu').value = item ? item.du : d.today;
    $('cmAu').value = item ? item.au : d.today;
    $('cmLabel').value = item && isVac ? item.label : '';
    if (!isVac) {
      $('cmProf').value = item ? item.prof : (d.profs[0] ? d.profs[0].name : '');
      $('cmMotif').value = item ? item.motif : 'Maladie';
      if ($('cmMotif').value !== (item ? item.motif : 'Maladie')) $('cmMotif').value = 'Autre';
      $('cmRempl').value = item ? item.remplacant : '';
    }
    $('cmDelete').classList.toggle('hidden', !item);
    $('cmError').textContent = '';
    $('calModal').classList.remove('hidden');
  }

  function calKey(type, it) {
    return type === 'vac' ? [it.du, it.au, it.label].join('|') : [it.prof, it.du, it.au].join('|');
  }

  function onCalSave(ev) {
    ev.preventDefault();
    var e = state.editCal, isVac = e.type === 'vac';
    var body = { du: $('cmDu').value, au: $('cmAu').value };
    if (isVac) body.label = $('cmLabel').value;
    else { body.prof = $('cmProf').value; body.motif = $('cmMotif').value; body.remplacant = $('cmRempl').value; }
    if (e.item) { body.row = e.item.row; body.origKey = calKey(e.type, e.item); }
    $('cmSave').disabled = true;
    api(isVac ? 'saveVacance' : 'saveConge', body).then(function () {
      $('calModal').classList.add('hidden');
      toast('Enregistré ✓', 'ok');
      loadCal();
    }).catch(function (err) {
      $('cmError').textContent = err.network ? 'Pas de connexion.' : err.message;
    }).finally(function () { $('cmSave').disabled = false; });
  }

  function onCalDelete() {
    var e = state.editCal;
    if (!e || !e.item || !confirm('Supprimer ?')) return;
    api(e.type === 'vac' ? 'deleteVacance' : 'deleteConge', { row: e.item.row, origKey: calKey(e.type, e.item) }).then(function () {
      $('calModal').classList.add('hidden');
      toast('Supprimé', 'ok');
      loadCal();
    }).catch(function (err) {
      $('cmError').textContent = err.network ? 'Pas de connexion.' : err.message;
    });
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
    var rows = [['Date', 'Séance', 'Niveau', 'Classe', 'N°', 'Nom et prénom', 'Code Massar', 'Statut', 'Professeur', 'Matière', 'Justification']];
    state.report.rows.filter(function (r) { return r.statut === 'Absent' || r.statut === 'Retard'; })
      .sort(function (a, b) {
        return a.date.localeCompare(b.date) || a.seance.localeCompare(b.seance) ||
          a.classe.localeCompare(b.classe) || (a.n - b.n);
      })
      .forEach(function (r) {
        rows.push([fmtDate(r.date), r.seance, niveauOf(r.classe), r.classe, r.n, r.name, r.massar, r.statut, r.prof, r.matiere || '', r.justif || '']);
      });
    downloadCSV(exportName('absences'), rows);
  }

  function onExportTotals() {
    if (!state.report) return;
    var rows = [['Niveau', 'Classe', 'N°', 'Nom et prénom', 'Code Massar', 'Absences', 'Dont justifiées', 'Retards']];
    state.report.computed.totals.forEach(function (t) {
      rows.push([niveauOf(t.classe), t.classe, t.n, t.name, t.massar, t.abs, t.just, t.ret]);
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
    $('profRole').textContent = ROLE_LABEL[role()] + (isStaff() ? ' (toutes les classes)' : '');
    applyRole();
    renderMyEdt();
    renderAvis();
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
      'Choisissez un nouveau code personnel, sans espace.';
    $('codeCancel').classList.toggle('hidden', forced);
    $('tabbar').classList.toggle('hidden', forced);
    $('newCode1').value = '';
    $('newCode2').value = '';
    $('codeError').textContent = '';
    codeRules('');
    showScreen('Code');
    setTimeout(function () { $('newCode1').focus(); }, 50);
  }

  var CODE_RULES = {
    len: function (c) { return c.length >= 6; },
    let: function (c) { return /[A-Za-zÀ-ÿ]/.test(c); },
    chi: function (c) { return /[0-9]/.test(c); }
  };
  /** Coche en direct les règles respectées ; renvoie la liste de celles qui manquent. */
  function codeRules(c) {
    var manque = [];
    document.querySelectorAll('#codeRules li').forEach(function (li) {
      var ok = CODE_RULES[li.dataset.r](c);
      li.classList.toggle('ok', ok);
      if (!ok) manque.push(li.textContent.toLowerCase());
    });
    return manque;
  }

  function onCodeSubmit(ev) {
    ev.preventDefault();
    var a = $('newCode1').value.trim(), b = $('newCode2').value.trim();
    $('codeError').textContent = '';
    if (/\s/.test(a)) { $('codeError').textContent = 'Le code ne doit pas contenir d\'espace.'; return; }
    var manque = codeRules(a);
    if (manque.length) { $('codeError').textContent = 'Code trop simple : il manque : ' + manque.join(', ') + '.'; return; }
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
      return ((a.role === 'prof') - (b.role === 'prof')) || a.name.localeCompare(b.name);
    });
    $('profList').innerHTML = list.map(function (p) {
      var classes = p.role === 'surveillant' && p.classes.indexOf('*') < 0 && p.classes.length ? 'Secteur : ' + p.classes.join(', ') :
        p.role !== 'prof' || p.classes.indexOf('*') >= 0 ? 'Toutes les classes' :
        p.classes.concat((p.edtClasses || []).map(function (c) { return c + ' (horaire)'; })).join(', ') || 'Aucune classe';
      return '<div class="prof-item"><div><b>' + esc(p.name) + (p.self ? ' <span class="muted small" style="display:inline">(vous)</span>' : '') + '</b>' +
        '<span class="muted small">' + (p.matiere ? esc(p.matiere) + ' · ' : '') + esc(classes) + '</span>' +
        (p.role !== 'prof' ? '<span class="tag admin">' + esc(ROLE_LABEL[p.role === 'admin' ? 'directeur' : p.role] || 'Direction') + '</span> ' : '') +
        (p.sansCode ? '<span class="tag temp">Sans code (directeur)</span>' : p.personal ? '<span class="tag ok">Code personnel</span>' : '<span class="tag temp">Code provisoire</span>') +
        profContact(p) +
        '</div><button type="button" class="btn-outline btn-small-x" data-prof="' + p.row + '">Modifier</button></div>';
    }).join('') || '<p class="muted">Aucun professeur.</p>';
    var vac = state.profsData.vacants || [];
    $('vacProfList').innerHTML = vac.length ? '<div class="vacp-box"><b>⚠ Postes vacants</b>' + vac.map(function (v) {
      return '<span>' + esc(v.name.replace(/^Poste vacant · /, '')) + ' · ' + v.cours + ' h/semaine sans professeur</span>';
    }).join('') + '<small>Ajoutez le nouveau professeur et choisissez « Reprend les cours de ».</small></div>' : '';
    var mv = state.profsData.mouvements || [];
    $('mvProfList').innerHTML = mv.length ? mv.map(function (m) {
      var arr = m.type === 'Arrivée';
      return '<div class="mvp ' + (arr ? 'in' : 'out') + '"><span class="mvp-ic">' + (arr ? '➜' : '⇠') + '</span><div><b>' + esc(m.prof) + '</b>' +
        '<span class="muted small">' + esc(m.type) + ' · ' + fmtDate(m.date) + (m.matiere ? ' · ' + esc(m.matiere) : '') +
        (m.etab ? (arr ? ' · venant de ' : ' · vers ') + esc(m.etab) : '') + '</span>' +
        (m.remplacant ? '<span class="small">' + (arr ? 'Reprend les cours de ' : 'Cours repris par ') + esc(m.remplacant) + '</span>' :
          (!arr ? '<span class="small warn-text">Cours en poste vacant</span>' : '')) + '</div></div>';
    }).join('') : '<p class="muted small">Aucun mouvement enregistré.</p>';
  }

  /** Directeur : boutons Appeler / WhatsApp / e-mail d'un professeur. */
  function profContact(p) {
    if (p.tel === undefined) return '';
    if (!p.tel && !p.email) return '<span class="pf-ct muted small">📵 Pas de téléphone · « Modifier » pour l\'ajouter</span>';
    var school = CFG.SCHOOL_FR || 'Lycée Al Baroudi', schoolAr = CFG.SCHOOL_AR || 'ثانوية البارودي';
    var msg = 'السلام عليكم أستاذ(ة) ' + p.name + '، معكم إدارة ' + schoolAr + '.\nBonjour ' + p.name + ', ici la direction du ' + school + '.';
    return '<span class="pf-ct">' + (p.tel ? '<a class="tel-btn" href="tel:' + esc(p.tel.replace(/[^\d+]/g, '')) + '">📞 ' + esc(fmtTel(p.tel)) + '</a>' +
      '<a class="wa-btn" target="_blank" rel="noopener" href="https://wa.me/' + esc(waNum(p.tel)) + '?text=' + encodeURIComponent(msg) + '">WhatsApp</a>' : '') +
      (p.email ? '<a class="tel-btn" href="mailto:' + esc(p.email) + '">✉ E-mail</a>' : '') + '</span>';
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
    $('pmRole').value = p ? (p.role === 'admin' ? 'directeur' : p.role) : 'prof';
    // seul le directeur attribue les rôles de direction
    var dirOnly = role() !== 'directeur';
    Array.prototype.forEach.call($('pmRole').options, function (o) { o.disabled = dirOnly && o.value !== 'prof' && o.value !== $('pmRole').value; });
    $('pmRole').disabled = dirOnly && !!p && p.role !== 'prof';
    var sectChoix = !!(p && p.role === 'surveillant' && p.classes.length && p.classes.indexOf('*') < 0);
    document.querySelector('input[name="pmSect"][value="' + (sectChoix ? 'choix' : 'tout') + '"]').checked = true;
    pmRoleSync();
    $('pmClassesHelp').innerHTML = !all.length ? '⚠ Aucune classe pour l\'instant : importez d\'abord les listes d\'élèves (tuile <b>Importer</b>), ' +
        'ou enregistrez le professeur maintenant : il recevra ses classes à l\'import de l\'emploi du temps.'
      : $('pmRole').value === 'surveillant' ? 'Cochez les classes de ce surveillant général : il ne verra que celles-ci.'
      : 'Cochez ses classes. Celles de l\'emploi du temps sont ajoutées automatiquement.';
    $('pmClassesHelp').classList.toggle('warn-text', !all.length);
    $('pmClasses').innerHTML = byNiveau(all).map(function (g) {
      return '<p class="niv-title">' + esc(g.niveau) + '</p>' + g.classes.map(function (c) {
        var on = p && (p.classes.indexOf(c) >= 0 || (p.classes.indexOf('*') >= 0 && p.role === 'prof'));
        return '<label><input type="checkbox" value="' + esc(c) + '"' + (on ? ' checked' : '') + '> ' + esc(c) + '</label>';
      }).join('');
    }).join('');
    $('pmCode').value = '';
    var dirCt = role() === 'directeur';
    $('pmCtWrap').classList.toggle('hidden', !dirCt);
    $('pmTel').value = p && p.tel ? p.tel : '';
    $('pmEmail').value = p && p.email ? p.email : '';
    // seul le directeur donne ou change les codes (mots de passe)
    var codeDir = role() === 'directeur';
    $('pmCodeWrap').classList.toggle('hidden', !codeDir);
    $('pmCodeNote').classList.toggle('hidden', codeDir);
    $('pmCodeNote').textContent = p ? '🔒 Seul le directeur peut changer le code de ce compte.' :
      '🔒 Le directeur donnera son code provisoire à ce professeur.';
    $('pmCodeLabel').textContent = p ? 'Nouveau code provisoire (si oubli)' : 'Code provisoire';
    $('pmCodeHelp').textContent = p ? 'Laissez vide pour ne pas changer son code.' :
      'À donner en main propre à la personne. Elle devra le changer à sa première connexion.';
    $('pmDelete').classList.toggle('hidden', !p || p.self);
    $('pmDepart').classList.toggle('hidden', !p || p.self || p.role !== 'prof');
    $('pmNewWrap').classList.toggle('hidden', !!p || $('pmRole').value !== 'prof');
    $('pmEtab').value = ''; $('pmDate').value = today();
    var vac = (state.profsData && state.profsData.vacants) || [];
    $('pmReprend').innerHTML = '<option value="">— Aucun (nouveau poste) —</option>' + vac.map(function (v) {
      return '<option value="' + esc(v.name) + '">' + esc(v.name.replace(/^Poste vacant · /, '')) + ' (' + v.cours + ' h)</option>';
    }).join('');
    if (!p && vac.length === 1) $('pmReprend').value = vac[0].name;
    $('pmReprendWrap').classList.toggle('hidden', !vac.length);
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
    if (role === 'surveillant' && !pmSectTout() && !$('pmClasses').querySelector('input:checked')) {
      $('pmError').textContent = 'Cochez au moins une classe, ou choisissez « Tout le lycée ».'; return;
    }
    var classes = (role !== 'prof' && role !== 'surveillant') || (role === 'surveillant' && pmSectTout()) ? ['*'] :
      Array.prototype.map.call($('pmClasses').querySelectorAll('input:checked'), function (i) { return i.value; });
    var code = $('pmCode').value.trim();
    $('pmError').textContent = '';
    if (!$('pmName').value.trim()) { $('pmError').textContent = 'Le nom est obligatoire.'; return; }
    var estDir = state.profile && (state.profile.role === 'directeur' || state.profile.role === 'admin');
    if (!estDir) code = '';
    if (!p && !code && estDir) { $('pmError').textContent = 'Indiquez un code provisoire (bouton « Proposer »).'; return; }
    var body = {
      name: $('pmName').value.trim(), matiere: role === 'prof' ? $('pmMatiere').value.trim() : '', role: role, classes: classes
    };
    if (code) body.profCode = code;
    if (estDir) { body.tel = $('pmTel').value.trim(); body.email = $('pmEmail').value.trim(); }
    if (p) { body.row = p.row; body.origName = p.name; }
    else if (role === 'prof') { body.etab = $('pmEtab').value.trim(); body.date = $('pmDate').value; body.reprend = $('pmReprend').value; }
    $('pmSave').disabled = true;
    api('saveProf', body).then(function (res) {
      closeProfModal();
      if (res && res.repris) state.edtData = null;
      toast((code ? 'Enregistré ✓ Code provisoire : ' + code : 'Enregistré ✓') + (res && res.repris ? ' · ' + res.repris + ' cours repris' : ''), 'ok', code ? 6000 : 2500);
      // la feuille ne garde qu'une empreinte cachée (h1$…) : c'est le seul moment où le code est lisible
      if (code) {
        setTimeout(function () {
          alert('Code provisoire de ' + body.name + ' :\n\n    ' + code + '\n\nNotez-le et donnez-le à la personne. Dans la Google Sheet il est caché (« h1$… ») et ' +
            'personne ne peut le relire. À sa première connexion, elle choisira son propre code (6 caractères, une lettre et un chiffre).');
        }, 100);
      }
      loadProfs();
      if (p && p.self) refreshProfile(false);
    }).catch(function (err) {
      $('pmError').textContent = err.network ? 'Pas de connexion.' : err.message;
    }).finally(function () { $('pmSave').disabled = false; });
  }

  function openDepart() {
    var p = state.editProf;
    if (!p) return;
    var all = (state.profsData && state.profsData.profs) || [];
    var others = all.filter(function (x) { return x.role === 'prof' && x.row !== p.row; }).sort(function (a, b) {
      return ((b.matiere === p.matiere) - (a.matiere === p.matiere)) || a.name.localeCompare(b.name, 'fr');
    });
    $('dpTitle').textContent = 'Départ : ' + p.name;
    $('dpInfo').innerHTML = esc(p.matiere || '') + (p.cours ? ' · <b>' + p.cours + ' cours</b> par semaine dans l\'emploi du temps' : '') +
      '. Son code ne fonctionnera plus ; ses absences et son cahier de textes restent archivés.';
    $('dpType').value = 'Mutation';
    $('dpDate').value = today();
    $('dpEtab').value = '';
    $('dpEtabWrap').classList.remove('hidden');
    $('dpRemp').innerHTML = '<option value="">— Poste vacant (nouveau professeur à venir) —</option>' + others.map(function (x) {
      return '<option value="' + esc(x.name) + '">' + esc(x.name) + (x.matiere ? ' — ' + esc(x.matiere) : '') + '</option>';
    }).join('');
    $('dpError').textContent = '';
    $('profModal').classList.add('hidden');
    $('departModal').classList.remove('hidden');
  }

  function onDepartSave(ev) {
    ev.preventDefault();
    var p = state.editProf;
    if (!p) return;
    var remp = $('dpRemp').value;
    if (!confirm(p.name + ' quitte l\'établissement (' + $('dpType').value + ').\n' +
      (remp ? 'Ses cours passent à ' + remp + '.' : 'Ses cours restent en poste vacant.') + '\nConfirmer ?')) return;
    $('dpSave').disabled = true;
    api('departProf', { row: p.row, origName: p.name, type: $('dpType').value, date: $('dpDate').value,
                        etab: $('dpEtab').value.trim(), remplacant: remp }).then(function (res) {
      $('departModal').classList.add('hidden');
      state.editProf = null;
      state.edtData = null;
      toast('Départ enregistré ✓' + (res.cours ? ' · ' + res.cours + ' cours ' + (remp ? 'transférés' : 'en poste vacant') : ''), 'ok', 4000);
      loadProfs();
    }).catch(function (err) {
      $('dpError').textContent = err.network ? 'Pas de connexion.' : err.message;
    }).finally(function () { $('dpSave').disabled = false; });
  }

  function onProfDelete() {
    var p = state.editProf;
    if (!p || !confirm('Supprimer ' + p.name + ' ?\n• Son code ne fonctionnera plus.\n• Ses cours sont retirés de l\'emploi du temps.\n• Les absences déjà enregistrées sont conservées.')) return;
    api('deleteProf', { row: p.row, origName: p.name }).then(function (res) {
      closeProfModal();
      toast('Professeur supprimé' + (res && res.cours ? ' (' + res.cours + ' cours retirés de l\'emploi du temps)' : ''), 'ok');
      loadProfs();
    }).catch(function (err) {
      $('pmError').textContent = err.network ? 'Pas de connexion.' : err.message;
    });
  }


  /* ================================================================ */
  /* Emploi du temps du professeur (Compte)                           */
  /* ================================================================ */

  /** Grille horizontale générique : jours à gauche, heures de 8 h à 18 h ; cell(liste des cours) → html. */
  function gridHz(list, cell) {
    var at = {};
    list.forEach(function (e) { (at[e.jour + '|' + e.seance] = at[e.jour + '|' + e.seance] || []).push(e); });
    var jours = JOURS.filter(function (j) { return j !== 'Samedi' || list.some(function (e) { return e.jour === j; }); });
    return '<table class="gr-tab gr-hz"><thead><tr><th></th>' + SEANCES.map(function (se, i) {
      var pause = i > 0 && SEANCES[i - 1].slice(6) !== se.slice(0, 5);
      return (pause ? '<th class="gr-pz"></th>' : '') + '<th class="gr-h">' + se.slice(0, 5) + '<small>' + se.slice(6) + '</small></th>';
    }).join('') + '</tr></thead><tbody>' + jours.map(function (j) {
      return '<tr><th class="gr-j">' + j.slice(0, 3) + '.</th>' + SEANCES.map(function (se, i) {
        var pause = i > 0 && SEANCES[i - 1].slice(6) !== se.slice(0, 5);
        return (pause ? '<td class="gr-pz"></td>' : '') + '<td>' + cell(at[j + '|' + se] || []) + '</td>';
      }).join('') + '</tr>';
    }).join('') + '</tbody></table>';
  }

  function renderMyEdt() {
    var edt = (state.profile && state.profile.edt) || [];
    $('myEdtCard').classList.toggle('hidden', !edt.length);
    $('myEdt').innerHTML = '<div class="gr-wrap">' + gridHz(edt, function (l) {
      return l.map(function (e) {
        return '<div class="gr-c" style="background:' + grColor(e.classe) + '"><b>' + esc(e.classe) + '</b>' + (e.salle ? '<span>' + esc(e.salle) + '</span>' : '') + '</div>';
      }).join('');
    }) + '</div><p class="gr-foot">' + edt.length + ' heure' + (edt.length > 1 ? 's' : '') + ' par semaine</p>';
  }

  /** Censeur : emploi du temps d'un professeur (classe, matière, salle) en grille, sur l'écran d'accueil. */
  function openCeEdt() {
    var on = role() === 'censeur';
    $('ceEdtCard').classList.toggle('hidden', !on);
    if (!on) return;
    var fill = function () {
      var d = state.edtData || {}, sel = $('ceProf'), cur = sel.value;
      var profs = [];
      (d.edt || []).forEach(function (e) { if (profs.indexOf(e.prof) < 0) profs.push(e.prof); });
      profs.sort(function (a, b) { return a.localeCompare(b, 'fr'); });
      sel.innerHTML = profs.map(function (p) { return '<option>' + esc(p) + '</option>'; }).join('');
      if (cur && profs.indexOf(cur) >= 0) sel.value = cur;
      renderCeEdt();
    };
    if (state.edtData) fill();
    api('edt').then(function (res) { state.edtData = res; fill(); }).catch(function (err) { dirError($('ceEdtOut'), err); });
  }

  function renderCeEdt() {
    var v = $('ceProf').value;
    $('ceEdtOut').innerHTML = v ? gridHtml('prof', v, false) : '<p class="muted">Aucun emploi du temps importé.</p>';
  }

  var THEME_COL = { bleu: '#1f4e79', vert: '#1b6b4a', bordeaux: '#8a1c3a', violet: '#5b3c99', ardoise: '#334155' };
  /** Couleur de l'application, gardée sur ce téléphone. */
  function setTheme(t) {
    if (!THEME_COL[t]) t = 'bleu';
    if (t === 'bleu') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem('hodor.theme', t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', THEME_COL[t]);
    document.querySelectorAll('#themeChoix [data-theme]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-theme') === t); });
  }

  function onGrSheet() {
    var btn = $('grSheet'), out = $('grSheetOut');
    btn.disabled = true;
    out.textContent = 'Création…';
    var mode = state.grMode === 'classe' || !state.grMode ? 'classe' : 'prof';
    api('edtGrilleSheet', { mode: mode }).then(function (res) {
      out.innerHTML = '✅ Onglet « ' + esc(res.sheet) + ' » créé (' + res.blocs + ' grilles). <a href="' + esc(res.url) + '" target="_blank" rel="noopener">Ouvrir</a>';
    }).catch(function (err) { out.innerHTML = '<span class="imp-err">' + esc(err.network ? 'Connexion nécessaire.' : err.message) + '</span>'; })
      .then(function () { btn.disabled = false; });
  }

  /* ================================================================ */
  /* Direction : tableau de bord, emploi du temps, feuille du jour    */
  /* ================================================================ */

  function setDirPane(name) {
    state.dirPane = name;
    if (!canPane(name)) name = 'Jour';
    state.dirPane = name;
    ['Jour', 'Controle', 'Eleves', 'Autor', 'Bilan', 'Edt', 'Profs', 'Cal', 'Entree', 'Parents', 'Cahier', 'Avis', 'Notes', 'Import'].forEach(function (p) {
      $('dir' + p).classList.toggle('hidden', p !== name);
    });
    document.querySelectorAll('.seg-btn[data-dir]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-dir') === name);
      if (b.getAttribute('data-dir') === name && b.scrollIntoView && b.offsetParent) {
        var nav = b.parentNode;
        nav.scrollTo({ left: b.offsetLeft - (nav.clientWidth - b.clientWidth) / 2, behavior: 'smooth' });
      }
    });
    if (state.navArrows) setTimeout(state.navArrows, 350);
    if (name === 'Jour') { loadDashboard(); fillFeuilleClasses(); loadRapAlert(); openCeEdt(); }
    if (name === 'Edt') loadEdtAdmin();
    if (name === 'Profs') { if (state.profSeg === 'suivi') openEquipe(); else loadProfs(); }
    if (name === 'Cal') loadCal();
    if (name === 'Entree') openEntree();
    if (name === 'Parents') { loadConvocations(); if (!$('parContacts').classList.contains('hidden')) openContacts(); }
    if (name === 'Cahier') openCahier();
    if (name === 'Bilan') openBilan();
    if (name === 'Avis') loadAvis();
    if (name === 'Notes') openNotesSuivi();
    if (name === 'Import') openImport();
    if (name === 'Controle') loadControle();
    if (name === 'Eleves') openEleves();
    if (name === 'Autor') openAutor();
  }

  /* ================================================================ */
  /* Élèves : autorisations et dispenses (surveillance)               */
  /* ================================================================ */

  var AU_ICON = { 'Dispense': '🩺', 'Activité sportive': '🏅', 'Autorisation de sortie': '🚪', 'Autorisation d\'entrée': '🎫', 'Activité parascolaire': '🎭' };
  function auIcon(t) {
    for (var k in AU_ICON) if (String(t).indexOf(k) === 0) return AU_ICON[k];
    return '📝';
  }

  function auCourt(t) {
    return /^Dispense/.test(t) ? 'Dispensé EPS' : /^Activité sportive/.test(t) ? 'Compétition' : /sortie/.test(t) ? 'Sortie'
      : /entrée/.test(t) ? 'Entrée autorisée' : /parascolaire/.test(t) ? 'Activité' : 'Autorisation';
  }

  function openAutor() {
    var keep = { c: $('auClasse').value, f: $('auFClasse').value, l: $('auLClasse').value };
    $('auClasse').innerHTML = classesHtml();
    $('auLClasse').innerHTML = classesHtml();
    $('auFClasse').innerHTML = '<option value="">Toutes</option>' + classesHtml();
    if (keep.c) $('auClasse').value = keep.c;
    if (keep.l) $('auLClasse').value = keep.l;
    $('auFClasse').value = keep.f || '';
    fillAuEleves();
    if (!$('auDu').value) $('auDu').value = today();
    if (!$('auAu').value) $('auAu').value = today();
    renderAuClasse();
    loadAutor();
  }

  function fillAuEleves() {
    $('auEleve').innerHTML = currentStudentsOf($('auClasse').value).map(function (st) {
      return '<option value="' + st.n + '">' + st.n + '. ' + esc(st.name) + '</option>';
    }).join('');
  }

  function auTypes(types) {
    if (!types || $('auType').options.length) return;
    $('auType').innerHTML = types.map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('');
    $('auFType').innerHTML = '<option value="">Tous</option>' + types.map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('');
  }

  function loadAutor() {
    var box = $('auList');
    box.innerHTML = '<p class="muted">Chargement…</p>';
    return api('autorisations', { classe: $('auFClasse').value, tout: !!$('auFTout').value }).then(function (res) {
      auTypes(res.types);
      state.autor = res.autorisations;
      renderAutor();
      renderAuClasse();
    }).catch(function (err) { dirError(box, err); });
  }

  function auPeriode(a) {
    return a.du === a.au ? 'le ' + fmtDate(a.du) : 'du ' + fmtDate(a.du).slice(0, 5) + ' au ' + fmtDate(a.au);
  }

  function renderAutor() {
    var t = $('auFType').value;
    var list = (state.autor || []).filter(function (a) { return !t || a.type === t; });
    $('auList').innerHTML = list.length ? list.map(function (a) {
      var etat = a.actif ? '<span class="pill ok">En cours</span>' : a.au < today() ? '<span class="pill">Terminée</span>' : '<span class="pill warn">À venir</span>';
      return '<div class="au-item"><div class="au-h"><span class="au-ic">' + auIcon(a.type) + '</span><div class="au-m"><b>' + esc(a.name) +
        '</b> <span class="muted small">' + esc(a.classe) + ' · N° ' + a.n + '</span><br><span class="small">' + esc(a.type) + ' · ' + auPeriode(a) + '</span>' +
        (a.detail ? '<br><span class="muted small">' + esc(a.detail) + '</span>' : '') + '</div>' + etat + '</div>' +
        '<div class="au-act">' + (a.piece ? '<button type="button" class="btn-outline btn-sm" data-aupiece="' + esc(a.id) + '">📎 Certificat</button>' : '') +
        '<button type="button" class="btn-outline btn-sm" data-auprint="' + esc(a.id) + '">🖨 Billet</button>' +
        '<button type="button" class="btn-outline btn-sm" data-aufiche="' + esc(a.classe) + '|' + a.n + '">Fiche</button>' +
        '<button type="button" class="btn-outline btn-sm danger" data-audel="' + esc(a.id) + '">Supprimer</button></div></div>';
    }).join('') : '<p class="muted center">Aucune autorisation.</p>';
  }

  /** Liste de la classe : chaque élève avec ses autorisations en cours. */
  function renderAuClasse() {
    var c = $('auLClasse').value, t = today();
    var act = {};
    (state.autor || []).forEach(function (a) {
      if (a.classe === c && a.du <= t && t <= a.au) (act[a.n] = act[a.n] || []).push(a);
    });
    var sts = currentStudentsOf(c);
    $('auLOut').innerHTML = sts.length ? '<div class="au-cl">' + sts.map(function (st) {
      var b = (act[st.n] || []).map(function (a) { return '<span class="au-b" title="' + esc(a.type) + '">' + auIcon(a.type) + '</span>'; }).join('');
      return '<button type="button" class="au-st" data-aufiche="' + esc(c) + '|' + st.n + '"><span class="n">' + st.n + '</span> ' + nomHtml(st) + b + '</button>';
    }).join('') + '</div>' : '<p class="muted">Aucun élève.</p>';
  }

  function onAutorSave() {
    var f = $('auFile').files && $('auFile').files[0];
    var body = { classe: $('auClasse').value, n: Number($('auEleve').value), type: $('auType').value,
                 du: $('auDu').value, au: $('auAu').value, detail: $('auDetail').value.trim() };
    if (!body.classe || !body.n) { toast('Choisissez la classe et l\'élève.', 'err'); return; }
    if (body.au < body.du) { toast('La date de fin est avant la date de début.', 'err'); return; }
    var btn = $('auBtn');
    btn.disabled = true;
    btn.textContent = 'Enregistrement…';
    (f ? readCertFile(f) : Promise.resolve(null)).then(function (x) {
      if (x) body.fichier = { type: x.type, name: x.name, data: x.data };
      return api('saveAutorisation', body);
    }).then(function () {
      toast('✅ Autorisation enregistrée', 'ok');
      $('auDetail').value = '';
      $('auFile').value = '';
      return loadAutor();
    }).catch(function (err) { toast(err.network ? 'Connexion nécessaire.' : err.message, 'err', 5000); })
      .then(function () { btn.disabled = false; btn.textContent = 'Enregistrer l\'autorisation'; });
  }

  function printAutor(a) {
    var school = CFG.SCHOOL_FR || 'Lycée Al Baroudi', schoolAr = CFG.SCHOOL_AR || 'ثانوية البارودي';
    var row = function (x, y) { return '<tr><th>' + x + '</th><td>' + (y || '&nbsp;') + '</td></tr>'; };
    var one = '<div class="fiche dep-doc au-doc">' +
      '<div class="c-head"><div><b>' + esc(school) + '</b><br>Surveillance générale</div><div class="ar" dir="rtl"><b>' + esc(schoolAr) + '</b><br>الحراسة العامة</div></div>' +
      '<h2>' + esc(a.type) + '<br><span dir="rtl">رخصة / إعفاء</span></h2><table>' +
      row('Élève · التلميذ(ة)', '<b>' + esc(a.name) + '</b>') + row('Classe · N°', esc(a.classe) + ' · N° ' + a.n) +
      row('Période · المدة', auPeriode(a)) + (a.detail ? row('Précisions', esc(a.detail)) : '') + row('Délivré par', esc(a.par)) + '</table>' +
      '<div class="dep-sig"><div>Le surveillant général<br><span dir="rtl">الحارس العام</span></div><div>Vu, le professeur<br><span dir="rtl">اطلع عليه الأستاذ(ة)</span></div></div></div>';
    $('printArea').innerHTML = one + '<div class="au-cut">✂</div>' + one;
    setTimeout(function () { window.print(); }, 50);
  }

  function onAutorAction(ev) {
    var b = ev.target.closest && ev.target.closest('button');
    if (!b) return;
    var find = function (id) { return (state.autor || []).filter(function (a) { return a.id === id; })[0]; };
    if (b.getAttribute('data-aufiche')) {
      var p = b.getAttribute('data-aufiche').split('|');
      openHist({ classe: p[0], n: p[1], from: schoolYearStart(), to: today() });
    } else if (b.getAttribute('data-auprint')) {
      printAutor(find(b.getAttribute('data-auprint')));
    } else if (b.getAttribute('data-aupiece')) {
      b.disabled = true;
      api('autorisationFichier', { id: b.getAttribute('data-aupiece') }).then(function (r) {
        var bin = atob(r.data), u = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        window.open(URL.createObjectURL(new Blob([u], { type: r.type })), '_blank');
      }).catch(function (err) { toast(err.message, 'err'); }).then(function () { b.disabled = false; });
    } else if (b.getAttribute('data-audel')) {
      if (!confirm('Supprimer cette autorisation (et son certificat) ?')) return;
      api('deleteAutorisation', { id: b.getAttribute('data-audel') }).then(function () {
        toast('Autorisation supprimée', 'ok');
        loadAutor();
      }).catch(function (err) { toast(err.message, 'err'); });
    }
  }

  /* ================================================================ */
  /* Inscriptions et départs                                          */
  /* ================================================================ */

  function classesHtml() {
    var names = ((state.profile && state.profile.classes) || []).map(function (c) { return c.name; });
    return byNiveau(names).map(function (g) {
      return '<optgroup label="' + esc(g.niveau) + '">' + g.classes.map(function (c) {
        return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
  }

  function fillDepEleves() {
    $('depEleve').innerHTML = currentStudentsOf($('depClasse').value).map(function (st) {
      return '<option value="' + st.n + '">' + st.n + '. ' + esc(st.name) + '</option>';
    }).join('');
  }

  function openEleves() {
    $('insCard').classList.toggle('hidden', role() !== 'directeur');
    if (!$('insMotif').options.length) {
      $('insMotif').innerHTML = motifOptions('i', '— Non précisé —');
      $('depMotifSel').innerHTML = motifOptions('o', '— Choisir le motif —');
    }
    var keepI = $('insClasse').value, keepD = $('depClasse').value;
    $('insClasse').innerHTML = classesHtml();
    $('depClasse').innerHTML = classesHtml();
    if (keepI) $('insClasse').value = keepI;
    if (keepD) $('depClasse').value = keepD;
    fillDepEleves();
    if (!$('insDate').value) $('insDate').value = today();
    if (!$('depDate').value) $('depDate').value = today();
    loadMouvements();
  }

  var MV_CLS = { 'Demandé': 'mid', 'Validé': 'ok', 'Refusé': 'ko', 'Annulé': 'ko' };

  /* Motifs de départ / d'arrivée d'un élève (o = départ de chez nous, i = arrivée d'un autre établissement). */
  var MOTIFS = [
    { g: 'Famille', fr: 'Mutation ou travail des parents', ar: 'انتقال عمل الأب أو الأم', o: 1, i: 1 },
    { g: 'Famille', fr: 'Déménagement de la famille', ar: 'تغيير مقر سكن الأسرة', o: 1, i: 1 },
    { g: 'Famille', fr: 'Problèmes familiaux (divorce, décès…)', ar: 'مشاكل عائلية (طلاق، وفاة…)', o: 1, i: 1 },
    { g: 'Famille', fr: 'Difficultés financières', ar: 'صعوبات مادية', o: 1, i: 1 },
    { g: 'Famille', fr: 'Mariage', ar: 'الزواج', o: 1 },
    { g: 'Famille', fr: 'Départ à l\'étranger', ar: 'الهجرة أو السفر إلى الخارج', o: 1 },
    { g: 'Famille', fr: 'Retour de l\'étranger', ar: 'العودة من الخارج', i: 1 },
    { g: 'Distance', fr: 'Éloignement du domicile', ar: 'بعد المؤسسة عن السكن', o: 1, i: 1 },
    { g: 'Distance', fr: 'Transport difficile ou trop cher', ar: 'صعوبة أو غلاء النقل', o: 1, i: 1 },
    { g: 'Distance', fr: 'Internat ou hébergement', ar: 'الداخلية أو السكن', o: 1, i: 1 },
    { g: 'Distance', fr: 'Rapprochement du domicile', ar: 'التقرب من السكن', i: 1 },
    { g: 'Scolarité', fr: 'Échec scolaire ou redoublements', ar: 'التعثر الدراسي أو التكرار', o: 1, i: 1 },
    { g: 'Scolarité', fr: 'Manque de motivation pour les études', ar: 'عدم الرغبة في الدراسة', o: 1 },
    { g: 'Scolarité', fr: 'Filière ou option non disponible', ar: 'الشعبة أو الخيار غير متوفر', o: 1, i: 1 },
    { g: 'Scolarité', fr: 'Formation professionnelle', ar: 'التوجه إلى التكوين المهني', o: 1 },
    { g: 'Scolarité', fr: 'Passage à l\'enseignement privé', ar: 'الانتقال إلى التعليم الخصوصي', o: 1 },
    { g: 'Scolarité', fr: 'Venant de l\'enseignement privé', ar: 'قادم من التعليم الخصوصي', i: 1 },
    { g: 'Scolarité', fr: 'Retour à l\'école après un abandon', ar: 'العودة إلى الدراسة بعد الانقطاع', i: 1 },
    { g: 'Scolarité', fr: 'Exclusion ou conseil de discipline', ar: 'قرار مجلس الانضباط', o: 1, i: 1 },
    { g: 'Personnel', fr: 'Raisons de santé', ar: 'أسباب صحية', o: 1, i: 1 },
    { g: 'Personnel', fr: 'Travail de l\'élève (aider la famille)', ar: 'الالتحاق بسوق الشغل لمساعدة الأسرة', o: 1 },
    { g: 'Personnel', fr: 'Violence, harcèlement ou insécurité', ar: 'العنف أو التحرش أو انعدام الأمن', o: 1, i: 1 },
    { g: 'Personnel', fr: 'Conflit avec l\'établissement', ar: 'خلاف مع المؤسسة', o: 1, i: 1 },
    { g: 'Autre', fr: 'Autre motif', ar: 'سبب آخر', o: 1, i: 1 }
  ];

  function motifOptions(kind, first) {
    var html = '<option value="">' + first + '</option>', groups = [];
    MOTIFS.forEach(function (m) { if (m[kind] && groups.indexOf(m.g) < 0) groups.push(m.g); });
    groups.forEach(function (g) {
      html += '<optgroup label="' + esc(g) + '">' + MOTIFS.filter(function (m) { return m[kind] && m.g === g; }).map(function (m) {
        return '<option value="' + esc(m.fr) + '">' + esc(m.fr) + ' · ' + esc(m.ar) + '</option>';
      }).join('') + '</optgroup>';
    });
    return html;
  }

  /** « Motif — précisions » ; le motif seul sert aux statistiques. */
  function motifText(sel, detail) {
    var a = $(sel).value, b = $(detail).value.trim();
    return a ? a + (b ? ' — ' + b : '') : b;
  }
  function motifAr(txt) {
    var base = String(txt || '').split(' — ')[0];
    var m = MOTIFS.filter(function (x) { return x.fr === base; })[0];
    return m ? m.ar : '';
  }

  function motifStats(list) {
    var bloc = function (title, items) {
      var c = {};
      items.forEach(function (m) { var k = String(m.motif || '').split(' — ')[0] || 'Non précisé'; c[k] = (c[k] || 0) + 1; });
      var keys = Object.keys(c).sort(function (a, b) { return c[b] - c[a]; });
      if (!keys.length) return '';
      var max = c[keys[0]];
      return '<div class="mvs-b"><b>' + title + ' (' + items.length + ')</b>' + keys.map(function (k) {
        return '<div class="mvs-r"><span>' + esc(k) + '</span><i style="width:' + Math.max(6, Math.round(c[k] / max * 100)) + '%"></i><em>' + c[k] + '</em></div>';
      }).join('') + '</div>';
    };
    var out = list.filter(function (m) { return m.type !== 'Inscription' && m.statut !== 'Refusé' && m.statut !== 'Annulé'; });
    var inn = list.filter(function (m) { return m.type === 'Inscription'; });
    var h = bloc('🚪 Motifs des départs', out) + bloc('➕ Motifs des arrivées (ancien établissement)', inn);
    return h ? '<div class="card mvs">' + '<h3>📊 Pourquoi les élèves partent / arrivent</h3>' + h + '</div>' : '';
  }

  function loadMouvements() {
    var box = $('mvList');
    box.innerHTML = '<p class="muted">Chargement…</p>';
    api('mouvements').then(function (res) {
      state.mouvements = res.mouvements;
      $('mvStats').innerHTML = motifStats(res.mouvements);
      var dir = role() === 'directeur';
      box.innerHTML = res.mouvements.length ? res.mouvements.map(function (m) {
        var ins = m.type === 'Inscription';
        return '<div class="mv-item ' + (ins ? 'ins' : 'dep') + '"><div class="ct-h"><b>' + (ins ? '➕ ' : '🚪 ') + esc(m.name) + '</b>' +
          (ins ? ctChip(true, 'Inscrit') : '<span class="ct-chip ' + (MV_CLS[m.statut] || 'mid') + '">' + esc(m.statut === 'Demandé' ? 'En attente' : m.statut) + '</span>') + '</div>' +
          '<div class="small">' + esc(m.type) + ' · ' + esc(m.classe) + ' · N° ' + m.n + (m.massar ? ' · ' + esc(m.massar) : '') + ' · ' + fmtDate(m.date) + '</div>' +
          (m.motif ? '<div class="small">Motif : ' + esc(m.motif) + '</div>' : '') +
          (m.etab ? '<div class="small">' + (ins ? 'Venant de' : 'Vers') + ' : ' + esc(m.etab) + '</div>' : '') +
          (m.demandePar ? '<div class="small">Demandé par : ' + esc(m.demandePar) + '</div>' : '') +
          '<div class="muted small">Saisi par ' + esc(m.par) + (m.decidePar && !ins ? ' · ' + esc(m.statut.toLowerCase()) + ' par ' + esc(m.decidePar) + ' le ' + esc(fmtStamp(m.decideLe)) : '') + '</div>' +
          (ins ? '' : '<div class="mv-actions">' +
            (dir && m.statut === 'Demandé' ? '<button type="button" class="btn-primary" data-mv="Validé" data-id="' + esc(m.id) + '">✔ Accorder l\'autorisation</button>' +
              '<button type="button" class="btn-outline" data-mv="Refusé" data-id="' + esc(m.id) + '">Refuser</button>' : '') +
            (dir && m.statut === 'Validé' ? '<button type="button" class="btn-link" data-mv="Annulé" data-id="' + esc(m.id) + '">Annuler (remettre dans la liste)</button>' : '') +
            '<button type="button" class="btn-outline" data-mvprint="' + esc(m.id) + '">🖨 Imprimer</button></div>') + '</div>';
      }).join('') : '<p class="muted">Aucune inscription ni demande de départ.</p>';
    }).catch(function (err) { dirError(box, err); });
  }

  function onInscrire() {
    var name = $('insName').value.trim();
    if (name.length < 3) { toast('Écrivez le nom et le prénom.', 'warn'); return; }
    var classe = $('insClasse').value;
    if (!confirm('Inscrire « ' + name + ' » en ' + classe + ' ?')) return;
    var btn = $('insBtn');
    btn.disabled = true;
    api('inscrire', { classe: classe, name: name, ar: $('insAr').value.trim(), massar: $('insMassar').value.trim(), date: $('insDate').value, etab: $('insEtab').value.trim(),
      motif: motifText('insMotif', 'insDetail') })
      .then(function (r) {
        toast(r.name + ' inscrit(e) en ' + r.classe + ' · N° ' + r.n + ' ✓', 'ok', 4000);
        $('insName').value = ''; $('insAr').value = ''; $('insMassar').value = ''; $('insEtab').value = ''; $('insMotif').value = ''; $('insDetail').value = '';
        return refreshProfile(false).then(loadMouvements);
      }).catch(function (err) { toast(err.message, 'err', 5000); })
      .finally(function () { btn.disabled = false; });
  }

  function onDemandeDepart() {
    var classe = $('depClasse').value, n = $('depEleve').value, type = $('depType').value;
    if (!n) { toast('Choisissez l\'élève.', 'warn'); return; }
    var motif = motifText('depMotifSel', 'depMotif');
    if (!$('depMotifSel').value) { toast('Choisissez le motif.', 'warn'); return; }
    if ($('depMotifSel').value === 'Autre motif' && !$('depMotif').value.trim()) { toast('Précisez le motif.', 'warn'); return; }
    var btn = $('depBtn');
    btn.disabled = true;
    api('demandeDepart', { classe: classe, n: n, type: type, date: $('depDate').value, motif: motif,
      etab: $('depEtab').value.trim(), demandePar: $('depPar').value.trim() })
      .then(function () {
        toast('Demande enregistrée : accordez ou refusez l\'autorisation ci-dessous.', 'ok', 4000);
        $('depMotif').value = ''; $('depMotifSel').value = ''; $('depEtab').value = ''; $('depPar').value = '';
        loadMouvements();
      }).catch(function (err) { toast(err.message, 'err', 5000); })
      .finally(function () { btn.disabled = false; });
  }

  function onMvClick(ev) {
    var b = ev.target.closest && ev.target.closest('button');
    if (!b) return;
    var pr = b.getAttribute('data-mvprint');
    if (pr) { printDepart((state.mouvements || []).filter(function (m) { return m.id === pr; })[0]); return; }
    var st = b.getAttribute('data-mv');
    if (!st) return;
    var msg = st === 'Validé' ? 'Valider ce départ ? L\'élève sera retiré des listes d\'appel (son historique est conservé).' :
      st === 'Refusé' ? 'Refuser cette demande ?' : 'Annuler ce départ et remettre l\'élève dans la liste de sa classe ?';
    if (!confirm(msg)) return;
    api('deciderDepart', { id: b.getAttribute('data-id'), statut: st }).then(function () {
      toast(st === 'Validé' ? 'Départ validé ✓' : st === 'Refusé' ? 'Demande refusée' : 'Élève remis dans la liste ✓', 'ok');
      return refreshProfile(false).then(loadMouvements);
    }).catch(function (err) { toast(err.message, 'err', 5000); });
  }

  function printDepart(m) {
    if (!m) return;
    var school = CFG.SCHOOL_FR || 'Lycée Al Baroudi', schoolAr = CFG.SCHOOL_AR || 'ثانوية البارودي';
    var row = function (a, b) { return '<tr><th>' + a + '</th><td>' + (b || '&nbsp;') + '</td></tr>'; };
    $('printArea').innerHTML = '<div class="fiche dep-doc">' +
      '<div class="c-head"><div><b>' + esc(school) + '</b><br>Année scolaire ' + esc(CFG.YEAR || '') + '</div>' +
        '<div class="ar" dir="rtl"><b>' + esc(schoolAr) + '</b></div></div>' +
      '<h2>Demande de départ de l\'établissement · <span dir="rtl">طلب مغادرة المؤسسة</span></h2>' +
      '<table>' + row('Élève', '<b>' + esc(m.name) + '</b>') + row('Classe · N°', esc(m.classe) + ' · N° ' + m.n) +
        row('Code Massar', esc(m.massar)) + row('Type', esc(m.type)) + row('Date de la demande', fmtDate(m.date)) +
        row('Motif · السبب', esc(m.motif) + (motifAr(m.motif) ? '<br><span dir="rtl">' + esc(motifAr(m.motif)) + '</span>' : '')) + (m.type === 'Transfert' ? row('Établissement d\'accueil', esc(m.etab)) : '') +
        row('Demandé par', esc(m.demandePar)) +
        row('Décision du directeur', m.statut === 'Demandé' ? '☐ Accordée &nbsp;&nbsp; ☐ Refusée' : esc(m.statut) + (m.decideLe ? ' le ' + esc(fmtStamp(m.decideLe)) : '')) +
      '</table>' +
      '<div class="dep-sig"><div>Signature de l\'élève / du parent<br><span dir="rtl">توقيع التلميذ(ة) / ولي الأمر</span></div>' +
        '<div>La surveillance générale<br><span dir="rtl">الحراسة العامة</span></div>' +
        '<div>Le directeur<br><span dir="rtl">المدير</span></div></div></div>';
    setTimeout(function () { window.print(); }, 50);
  }

  /* ================================================================ */
  /* Recherche d'un élève (personnel) → fiche complète                */
  /* ================================================================ */

  function foldTxt(x) {
    // accents et voyelles arabes ignorés ; أ إ آ = ا, ة = ه, ى = ي (on trouve l'élève même si l'orthographe varie)
    return String(x || '').normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '')
      .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627').replace(/\u0629/g, '\u0647').replace(/\u0649/g, '\u064a')
      .toLowerCase().replace(/\s+/g, ' ').trim();
  }

  /**
   * Squelette de consonnes commun au français et à l'arabe, pour retrouver « benani » → بناني,
   * « khadija » → خديجة, « chaimae » → شيماء. Voyelles, و ي ا ع et les lettres doublées sont ignorées.
   */
  var SK_AR = { 'ب': 'b', 'ت': 't', 'ث': 't', 'ط': 't', 'ج': 'j', 'ح': 'h', 'ه': 'h', 'خ': 'x', 'د': 'd', 'ذ': 'd', 'ض': 'd',
    'ر': 'r', 'ز': 'z', 'ظ': 'z', 'س': 's', 'ص': 's', 'ش': 'S', 'غ': 'g', 'ڭ': 'g', 'گ': 'g', 'ف': 'f', 'ڤ': 'f', 'ق': 'k', 'ك': 'k',
    'ل': 'l', 'م': 'm', 'ن': 'n' };
  function skel(txt) {
    var t = String(txt || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/kh/g, 'x').replace(/[cs]h/g, 'S').replace(/gh/g, 'g').replace(/dj/g, 'j').replace(/th/g, 't').replace(/dh/g, 'd')
      .replace(/ph/g, 'f').replace(/qu/g, 'k').replace(/c/g, 'k').replace(/q/g, 'k').replace(/p/g, 'b').replace(/v/g, 'f');
    var out = '';
    for (var i = 0; i < t.length; i++) {
      var ch = t[i], k = SK_AR[ch] || (/[bdfghjklmnrstxzS]/.test(ch) ? ch : '');
      if (k && out[out.length - 1] !== k) out += k;
    }
    return out;
  }

  /** Nom de famille quand le prénom est connu (listes avec colonnes Nom / Prénom séparées). */
  function nomFamille(st) {
    var p = String(st.prenom || '').trim(), n = String(st.name || '').trim();
    var fp = foldTxt(p), fn = foldTxt(n);
    if (!p || fn.length <= fp.length || fn.slice(-fp.length) !== fp) return '';
    return n.slice(0, n.length - p.length).trim();
  }

  /** « MARMAR Maria » : nom de famille en capitales, puis le prénom. */
  function nomHtml(st) {
    var f = nomFamille(st);
    return f ? '<span class="el-nom">' + esc(f.toUpperCase()) + '</span> ' + esc(st.prenom) : esc(st.name);
  }

  function onElSearch() {
    var q = foldTxt($('elSearch').value), box = $('elResults');
    if (q.length < 2) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    var words = q.split(' ').filter(Boolean), out = [], cq = q.replace(/\s/g, '').toUpperCase();
    var sk = words.map(function (w) { return /[0-9]/.test(w) ? '' : skel(w); });
    ((state.profile && state.profile.classes) || []).forEach(function (c) {
      var wholeClass = c.name.toUpperCase() === cq;
      c.students.forEach(function (st) {
        var hay = foldTxt(st.name + ' ' + (st.ar || '') + ' ' + (st.massar || '') + ' ' + c.name), hsk = null, exact = true;
        var ok = wholeClass || words.every(function (w, i) {
          if (hay.indexOf(w) >= 0) return true;
          if (hsk === null) {
            var f = [st.name, st.ar, st.prenomAr].join(' ').split(/\s+/).map(skel).filter(Boolean);
            hsk = { cat: [skel(st.name), skel(st.ar), skel(st.prenomAr)].join('|'), mots: ' ' + f.join(' ') + ' ' };
          }
          exact = false;
          if (!sk[i]) return words.length > 1;                       // « el », « ben »… : ignoré
          if (sk[i].length < 2) return w.length < 4 ? words.length > 1 : hsk.mots.indexOf(' ' + sk[i] + ' ') >= 0;  // « ayoub » → أيوب
          return hsk.cat.indexOf(sk[i]) >= 0;
        });
        if (ok) {
          // listes officielles : NOM de famille d'abord, puis prénom → « mar » : Marmar avant Maria
          var fam = foldTxt(nomFamille(st) || String(st.name).split(' ')[0]);
          var rank = !exact ? 2 : (fam.indexOf(words[0]) === 0 || foldTxt(st.name).indexOf(words[0]) === 0) ? 0 : 1;
          out.push({ c: c.name, st: st, exact: exact, rank: wholeClass ? 0 : rank });
        }
      });
    });
    out.sort(function (a, b) { return a.rank - b.rank || String(a.st.name).localeCompare(String(b.st.name), 'fr'); });
    var more = out.length > 40, grp = -1, mix = out.length && out[0].rank !== out[Math.min(out.length, 40) - 1].rank;
    var GRP = ['Nom de famille', 'Prénom ou autre partie du nom', 'Orthographe proche (nom en arabe)'];
    box.innerHTML = out.length ? out.slice(0, 40).map(function (x) {
      var h = mix && x.rank !== grp ? '<li class="el-grp">' + GRP[(grp = x.rank)] + '</li>' : '';
      return h + '<li data-c="' + esc(x.c) + '" data-n="' + x.st.n + '"><b>' + nomHtml(x.st) + '</b>' +
        (x.st.ar ? '<b class="el-ar" dir="rtl">' + esc(x.st.ar) + '</b>' : '') + '<span>' + esc(x.c) + ' · N° ' + x.st.n +
        (x.st.massar ? ' · ' + esc(x.st.massar) : '') + '</span></li>';
    }).join('') + (more ? '<li class="muted small">… ' + (out.length - 40) + ' autres : précisez la recherche.</li>' : '')
      : '<li class="muted small">Aucun élève trouvé.</li>';
    box.classList.remove('hidden');
  }

  function onElPick(ev) {
    var li = ev.target.closest && ev.target.closest('li[data-n]');
    if (!li) return;
    $('elResults').classList.add('hidden');
    $('elSearch').value = '';
    openHist({ classe: li.getAttribute('data-c'), n: li.getAttribute('data-n'), from: schoolYearStart(), to: today() });
  }

  /* ================================================================ */
  /* Contrôle du jour (directeur)                                     */
  /* ================================================================ */

  function ctChip(ok, txt) { return '<span class="ct-chip ' + (ok === true ? 'ok' : ok === false ? 'ko' : 'mid') + '">' + txt + '</span>'; }
  function ctKpi(v, l, cls) { return '<div class="ct-kpi ' + (cls || '') + '"><b>' + v + '</b><span>' + l + '</span></div>'; }

  function loadControle() {
    if (!$('ctDate').value) $('ctDate').value = today();
    var box = $('ctOut'), date = $('ctDate').value;
    box.innerHTML = '<p class="muted">Chargement…</p>';
    api('controle', { date: date }).then(function (r) {
      state.controle = r;
      var P = r.profs, S = r.surveillance, C = r.censeur, D = r.direction;
      var head = '<p class="muted small">' + esc(r.jour || 'Dimanche') + ' ' + fmtDate(r.date) + (r.vacance ? ' · 🏖 ' + esc(r.vacance) : '') + '</p>';
      // Professeurs
      var miss = P.manquants.length;
      var profs = '<div class="ct-card" style="--c:var(--t-blue)"><div class="ct-h"><b>👩‍🏫 Professeurs</b>' +
        (P.prevus ? ctChip(miss ? false : P.faits >= P.passes, miss ? miss + ' appel' + (miss > 1 ? 's' : '') + ' manquant' + (miss > 1 ? 's' : '') : 'À jour ✓') : ctChip(null, 'Aucun cours prévu')) + '</div>' +
        '<div class="ct-kpis">' + ctKpi(P.faits + '/' + P.prevus, 'appels faits', miss ? 'ko' : 'ok') + ctKpi(P.cahiers + '/' + P.prevus, 'cahiers remplis', P.cahiers < P.faits ? 'mid' : 'ok') +
          ctKpi(S.absents, 'absences') + ctKpi(S.retards, 'retards') + '</div>' +
        (miss ? '<h4>Appels non faits (cours terminés)</h4><ul class="ct-list">' + P.manquants.map(function (m) {
          return '<li><b>' + esc(m.seance.split('-')[0]) + ' · ' + esc(m.classe) + '</b> — ' + esc(m.prof) + (m.matiere ? ' <span class="muted">(' + esc(m.matiere) + ')</span>' : '') +
            (m.salle ? ' · ' + esc(m.salle) : '') + (m.conge ? ' <span class="ct-tag">congé' + (m.conge.remplacant ? ' → ' + esc(m.conge.remplacant) : '') + '</span>' : '') + '</li>';
        }).join('') + '</ul><button type="button" id="ctRemind" class="btn-primary btn-block">✉ Envoyer un rappel aux professeurs concernés</button>' : '') +
        (P.liste.length ? '<details class="ct-det"><summary>Détail par professeur (' + P.liste.length + ')</summary><table class="table"><tr><th>Professeur</th><th class="num">Appels</th><th class="num">Cahier</th></tr>' +
          P.liste.map(function (x) {
            return '<tr><td>' + esc(x.prof) + '<span class="sub">' + esc(x.matiere) + (x.conge ? ' · ' + esc(x.conge) : '') + '</span></td>' +
              '<td class="num' + (x.manquants ? ' abs' : '') + '">' + x.faits + '/' + x.prevus + '</td><td class="num">' + x.cahier + '/' + x.prevus + '</td></tr>';
          }).join('') + '</table></details>' : '') + '</div>';
      // Surveillance
      var surv = '<div class="ct-card" style="--c:var(--t-orange)"><div class="ct-h"><b>🚪 Surveillance générale</b>' +
        ctChip(S.rapportsATraiter || S.convocAEnvoyer ? null : true, S.rapportsATraiter ? S.rapportsATraiter + ' rapport' + (S.rapportsATraiter > 1 ? 's' : '') + ' à traiter' : S.convocAEnvoyer ? S.convocAEnvoyer + ' convocation(s) à envoyer' : 'À jour ✓') + '</div>' +
        '<div class="ct-kpis">' + ctKpi(S.entrees, 'retards à l\'entrée') + ctKpi(S.billets, 'billets' + (S.billetsNonRecus ? ' (' + S.billetsNonRecus + ' non reçus)' : ''), S.billetsNonRecus ? 'mid' : '') +
          ctKpi(S.convocations, 'convocations du jour') + ctKpi(S.rapportsATraiter, 'rapports à traiter', S.rapportsATraiter ? 'ko' : 'ok') + '</div>' +
        '<p class="small muted">Rapports reçus ce jour : ' + S.rapportsJour + ' · Convocations à envoyer : ' + S.convocAEnvoyer +
        (Object.keys(S.parPersonne).length ? ' · Saisis par : ' + Object.keys(S.parPersonne).map(function (k) { return esc(k) + ' (' + S.parPersonne[k] + ')'; }).join(', ') : '') + '</p></div>';
      // Censeur
      var cens = '<div class="ct-card" style="--c:var(--t-sky)"><div class="ct-h"><b>📘 Censeur</b>' + ctChip(C.visas ? true : null, C.visas + ' visa' + (C.visas > 1 ? 's' : '')) + '</div>' +
        '<div class="ct-kpis">' + ctKpi(C.visas, 'cahiers visés') + ctKpi(C.messages, 'messages envoyés') + ctKpi(C.rappels, 'rappels cahier') + ctKpi(C.absents.length, 'profs absents', C.absents.length ? 'mid' : '') + '</div>' +
        (C.absents.length ? '<ul class="ct-list">' + C.absents.map(function (a) {
          return '<li><b>' + esc(a.prof) + '</b> — ' + esc(a.motif || 'absent') + ' jusqu\'au ' + fmtDate(a.au) + (a.remplacant ? ' · remplacé par ' + esc(a.remplacant) : ' · <span class="warn-text">pas de remplaçant</span>') + '</li>';
        }).join('') + '</ul>' : '') + '</div>';
      // Direction
      var dir = '<div class="ct-card" style="--c:var(--t-pink)"><div class="ct-h"><b>📣 Avis et notes</b>' + ctChip(null, D.actifs.length + ' en cours') + '</div>' +
        (D.actifs.length ? '<ul class="ct-list">' + D.actifs.map(function (a) {
          var all = a.cible && a.lus >= a.cible;
          return '<li><span class="av-kind">' + (AVIS_ICON[a.type] || '📣') + ' ' + esc(a.type) + '</span> ' + esc(a.message) +
            (a.cible ? '<div class="small">' + ctChip(all ? true : a.lus ? null : false, 'Lu ' + a.lus + '/' + a.cible) +
              (a.nonLus.length && !all ? ' <span class="muted">Pas encore lu : ' + a.nonLus.map(esc).join(', ') + '</span>' : '') + '</div>' : '') + '</li>';
        }).join('') + '</ul>' : '<p class="muted small">Aucun avis en cours.</p>') + '</div>';
      box.innerHTML = head + profs + surv + cens + dir;
    }).catch(function (err) {
      if (/Action inconnue|pas à jour/.test(err.message || '')) {
        box.innerHTML = '<div class="notice avis red"><div><b>Apps Script n\'est pas à jour.</b> Copiez le nouveau Code.gs dans Apps Script, ' +
          'puis Implémenter → Gérer les implémentations → Modifier → Nouvelle version.</div></div>';
        return;
      }
      dirError(box, err);
    });
  }

  function onCtRemind() {
    var r = state.controle;
    if (!r || !r.profs.manquants.length) return;
    var by = {};
    r.profs.manquants.forEach(function (m) {
      var who = m.conge && m.conge.remplacant ? m.conge.remplacant : m.prof;
      (by[who] = by[who] || []).push(m.classe + ' (' + m.seance.split('-')[0] + ')');
    });
    var names = Object.keys(by);
    if (!confirm('Envoyer un rappel personnel à ' + names.length + ' professeur(s) ?\n' + names.join(', '))) return;
    Promise.all(names.map(function (n) {
      return sendAvis({ message: 'Merci de faire l\'appel du ' + fmtDate(r.date) + ' : ' + by[n].join(', ') + '.', pour: 'Prof:' + n,
        type: 'Avis', date: today(), jusqua: shiftDate(today(), 2) });
    })).then(function () { toast('Rappel envoyé à ' + names.length + ' professeur(s) ✓', 'ok'); })
      .catch(function (err) { toast(err.message, 'err', 5000); });
  }

  function dirError(box, err) {
    if (err.auth) { logout(true); return; }
    box.innerHTML = '<p class="muted">' + (err.network ? 'Connexion nécessaire.' : esc(err.message)) + '</p>';
  }

  /** Directeur : messages envoyés aux professeurs par le censeur (ou d'autres membres) ces 7 derniers jours. */
  function loadMsgAlert() {
    var box = $('dashMsg');
    if (!box) return;
    if (role() !== 'directeur') { box.innerHTML = ''; return; }
    var depuis = shiftDate(today(), -7), moi = state.profile.name;
    api('avis').then(function (res) {
      var list = res.avis.filter(function (a) { return a.par !== moi && a.date >= depuis; }).slice(0, 8);
      if (!list.length) { box.innerHTML = ''; return; }
      box.innerHTML = '<div class="rc-box msg-box"><div class="rc-box-h"><b>✉ Messages de l\'équipe aux professeurs · رسائل</b>' +
        '<button type="button" class="btn-link" id="dashMsgAll">Tout voir</button></div>' +
        list.map(function (a) {
          var lus = a.lus || [];
          return '<div class="msg-item' + avisClass(a.type || 'Avis') + '"><div><b>' + esc(a.par) + ' → ' + esc(avisPourLabel(a.pour).replace(/^✉ /, '')) + '</b>' +
            '<span class="muted small">' + (AVIS_ICON[a.type] || '📣') + ' ' + esc(a.type || 'Avis') + ' · ' + fmtDate(a.date) + '</span>' +
            '<p>' + esc(a.message) + '</p></div>' +
            '<span class="ct-chip ' + (lus.length ? 'ok' : 'mid') + '">' + (lus.length ? 'Lu' + (lus.length > 1 ? ' ×' + lus.length : '') : 'Non lu') + '</span></div>';
        }).join('') + '</div>';
      $('dashMsgAll').addEventListener('click', function () { setDirPane('Avis'); });
    }).catch(function () { box.innerHTML = ''; });
  }

  function loadDashboard() {
    var date = $('dashDate').value || today();
    var box = $('dashList');
    box.innerHTML = '<p class="muted">Chargement…</p>';
    loadCensAlert();
    loadCertAlert();
    loadMsgAlert();
    api('dashboard', { date: date }).then(function (res) {
      if ($('dashDate').value !== date && $('dashDate').value) return;
      renderDashboard(res);
    }).catch(function (err) { dirError(box, err); });
  }

  function renderDashboard(res) {
    state.dashRes = res;
    var sect = secteur();
    // secteur fixé par le directeur : le serveur n'envoie que ces classes
    $('dashSect').innerHTML = sect.length ? '<p class="notice small" id="dashSectInfo">🔒 Votre secteur : <b>' + sect.map(esc).join(', ') +
      '</b> (' + sect.length + ' classe' + (sect.length > 1 ? 's' : '') + ', choisies par le directeur)</p>' : '';
    if (sect.length) res = Object.assign({}, res, { slots: res.slots.filter(function (x) { return sect.indexOf(x.classe) >= 0; }) });
    renderDashBody(res);
    $('dashInfo').textContent = (res.jour || 'Dimanche') + ' ' + fmtDate(res.date);
  }

  /* ---------- Tableau du jour compact : une séance à la fois, seulement ce qui demande une action ---------- */

  var DJ_PER = { matin: 'Matin', apres: 'Après-midi', jour: 'Journée' };

  function djSeanceNow() {
    var now = nowMinutes();
    return SEANCES.filter(function (se) { return toMin(se.slice(0, 5)) <= now && now < toMin(se.slice(6)); })[0] || '';
  }

  function djInPer(per, se) {
    if (per === 'jour') return true;
    if (per === 'matin') return Number(se.slice(0, 2)) < 13;
    if (per === 'apres') return Number(se.slice(0, 2)) >= 13;
    return se === per;
  }

  /**
   * Tableau mural : une ligne par classe, une case par heure (vert = appel fait, rouge = non fait,
   * gris = à venir, bleu = professeur absent). Toucher une case montre le détail ; rien ne déborde.
   */
  function renderDashBody(res) {
    var isToday = res.date === today(), now = nowMinutes();
    var etat = function (s) {
      if (s.appel) return 'done';
      if (res.vacance) return 'vac';
      if (s.conge) return 'conge';
      var past = res.date < today() || (isToday && now >= toMin(s.seance.slice(6)));
      return past ? 'late' : 'todo';
    };
    if (!state.dashPer || state.dashPerDate !== res.date) {
      state.dashPer = isToday ? (now < 13 * 60 ? 'matin' : 'apres') : 'jour';
      state.dashPerDate = res.date;
      state.djSel = '';
    }
    var per = state.dashPer;
    var cols = SEANCES.filter(function (se) { return djInPer(per, se); });
    var sl = res.slots.filter(function (x) { return djInPer(per, x.seance); });
    var by = { done: [], late: [], todo: [], conge: [], vac: [] }, cell = {}, classes = [];
    sl.forEach(function (x) {
      x.etat = etat(x);
      by[x.etat].push(x);
      cell[x.classe + '|' + x.seance] = x;
      if (classes.indexOf(x.classe) < 0) classes.push(x.classe);
    });
    classes.sort(function (a, b) { return a.localeCompare(b, 'fr', { numeric: true }); });
    var abs = 0, ret = 0;
    by.done.forEach(function (x) { abs += x.appel.absents; ret += x.appel.retards; });
    $('dashDone').textContent = by.done.length;
    $('dashTodo').textContent = by.late.length;
    $('dashAbs').textContent = abs;
    var h = function (x) { return x.seance.slice(0, 2) + 'h'; };
    var pers = Object.keys(DJ_PER).map(function (k) {
      return '<button type="button" class="dj-p' + (per === k ? ' on' : '') + '" data-djper="' + k + '">' + DJ_PER[k] + '</button>';
    }).join('');
    var out = '<div class="dj-bar"><div class="dj-pers">' + pers + '</div></div>';
    // une ligne de résumé, jamais une liste qui remplit l'écran
    out += '<div class="dj-res">' +
      (by.late.length ? '<span class="dj-r late">⚠ ' + by.late.length + ' non fait' + (by.late.length > 1 ? 's' : '') + '</span>' : '') +
      '<span class="dj-r done">✔ ' + by.done.length + ' / ' + (sl.length - by.vac.length - by.conge.length) + ' faits</span>' +
      (by.conge.length ? '<span class="dj-r conge">🤒 ' + by.conge.length + ' prof. absent' + (by.conge.length > 1 ? 's' : '') + '</span>' : '') +
      (state.dashAuto ? '<span class="dj-r auto" title="Mise à jour automatique toutes les 2 minutes">⟳ auto</span>' : '') + '</div>';
    if (classes.length) {
      out += '<div class="dj-mat-wrap"><table class="dj-mat"><thead><tr><th></th>' + cols.map(function (se) {
        return '<th>' + se.slice(0, 2) + 'h</th>';
      }).join('') + '</tr></thead><tbody>' + classes.map(function (c) {
        return '<tr><th>' + esc(c) + '</th>' + cols.map(function (se) {
          var x = cell[c + '|' + se];
          if (!x) return '<td></td>';
          var k = c + '|' + se, txt = '';
          if (x.etat === 'done') txt = canSuivi() && x.appel.absents ? x.appel.absents : '✓';
          else if (x.etat === 'late') txt = '!';
          else if (x.etat === 'conge') txt = 'P';
          return '<td><button type="button" class="dj-c ' + x.etat + (state.djSel === k ? ' sel' : '') + '" data-djc="' + esc(k) + '" title="' +
            esc(c + ' ' + h(x) + ' · ' + (x.prof || '') + (x.salle ? ' · ' + x.salle : '')) + '">' + txt + '</button></td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="dj-leg"><span class="dj-c done">✓</span> fait' + (canSuivi() ? ' (chiffre = absents)' : '') +
        ' <span class="dj-c late">!</span> non fait <span class="dj-c todo"></span> à venir <span class="dj-c conge">P</span> prof absent</p>';
    }
    // détail de la case touchée
    var sel = state.djSel && cell[state.djSel];
    if (sel) {
      var st = sel.etat === 'done' ? '✔ Appel fait' + (sel.appel.savedAt ? ' à ' + esc(String(sel.appel.savedAt).slice(11, 16)) : '') :
        sel.etat === 'late' ? '✖ Appel non fait' : sel.etat === 'conge' ? '🤒 Professeur absent : ' + esc(sel.conge.motif) +
        (sel.conge.remplacant ? ' · Rempl. : ' + esc(sel.conge.remplacant) : '') : 'À venir';
      var els = sel.appel && canSuivi() ? (sel.appel.eleves || []).map(function (e) {
        return '<button type="button" class="dj-el' + (e.statut === 'Retard' ? ' ret' : '') + (e.justif ? ' just' : '') + '" data-djel="' + esc(sel.classe) + '|' + e.n + '">' +
          (e.n ? e.n + '. ' : '') + esc(e.name) + (e.statut === 'Retard' ? ' ⏱' : '') + '</button>';
      }).join('') : '';
      out += '<div class="dj-sec dj-det ' + sel.etat + '"><div class="dj-clh"><b>' + esc(sel.classe) + ' · ' + h(sel) + '</b>' +
        '<button type="button" class="dj-x" data-djc="">✕</button></div>' +
        '<div class="small">' + esc(sel.prof || '—') + (sel.matiere ? ' · ' + esc(sel.matiere) : '') + (sel.salle ? ' · ' + esc(sel.salle) : '') + '</div>' +
        '<div class="small"><b>' + st + '</b>' + (sel.appel && canSuivi() ? ' · ' + sel.appel.absents + ' abs. · ' + sel.appel.retards + ' ret.' : '') + '</div>' +
        (els ? '<div class="dj-els">' + els + '</div>' : '') + '</div>';
    }
    if (canSuivi()) {
      // absents regroupés par classe puis par élève (ses heures) : pour appeler les parents. Replié par classe.
      var cls = {}, ordre = [];
      by.done.forEach(function (x) {
        (x.appel.eleves || []).forEach(function (e) {
          if (!cls[x.classe]) { cls[x.classe] = {}; ordre.push(x.classe); }
          var k = e.n + '|' + e.name, o = cls[x.classe][k] = cls[x.classe][k] || { n: e.n, name: e.name, a: [], r: [], j: true };
          (e.statut === 'Retard' ? o.r : o.a).push(h(x));
          if (!e.justif) o.j = false;
        });
      });
      ordre.sort(function (a, b) { return a.localeCompare(b, 'fr', { numeric: true }); });
      out += '<details class="dj-sec dj-abs"' + (ordre.length <= 4 ? ' open' : '') + '><summary>👥 Absents ' + abs + (ret ? ' · retards ' + ret : '') +
        (ordre.length ? ' <span class="muted small">(' + ordre.length + ' classe' + (ordre.length > 1 ? 's' : '') + ')</span>' : '') + '</summary>' +
        (ordre.length ? ordre.map(function (c) {
          var l = Object.keys(cls[c]).map(function (k) { return cls[c][k]; }).sort(function (a, b) { return a.n - b.n; });
          return '<div class="dj-cl"><div class="dj-clh"><b>' + esc(c) + '</b><span class="dj-n">' + l.length + ' élève' + (l.length > 1 ? 's' : '') + '</span></div>' +
            '<div class="dj-els">' + l.map(function (e) {
              return '<button type="button" class="dj-el' + (!e.a.length ? ' ret' : '') + (e.j && e.a.length ? ' just' : '') + '" data-djel="' + esc(c) + '|' + e.n + '">' +
                (e.n ? e.n + '. ' : '') + esc(e.name) + ' <small>' + e.a.join(' ') + (e.r.length ? ' ⏱' + e.r.join(' ') : '') + '</small></button>';
            }).join('') + '</div></div>';
        }).join('') : '<p class="muted small">Aucun absent' + (by.done.length ? ' : tous présents 👍' : '') + '.</p>') + '</details>';
    }
    if (!sl.length) out += '<p class="muted center">' + (res.vacance ? 'Vacances.' : 'Aucun cours sur cette période.') + '</p>';
    $('dashList').innerHTML = out;
    $('dashVac').innerHTML = res.vacance ? '🏖 <b>' + esc(res.vacance) + '</b> — jour sans cours.' : '';
    $('dashVac').classList.toggle('hidden', !res.vacance);
  }

  /** Mise à jour automatique (toutes les 2 minutes) : un message éclair pour chaque nouvel appel, puis il disparaît. */
  function dashAutoTick() {
    var vis = !$('screenDirection').classList.contains('hidden') && state.dirPane === 'Jour' && !document.hidden;
    if (!vis || !navigator.onLine || ($('dashDate').value && $('dashDate').value !== today())) return;
    var before = {};
    ((state.dashRes && state.dashRes.slots) || []).forEach(function (x) { if (x.appel) before[x.classe + '|' + x.seance] = true; });
    api('dashboard', { date: today() }).then(function (res) {
      var sect = secteur(), nv = res.slots.filter(function (x) {
        return x.appel && !before[x.classe + '|' + x.seance] && (!sect.length || sect.indexOf(x.classe) >= 0);
      });
      renderDashboard(res);
      if (!state.dashRes || !Object.keys(before).length && !nv.length) return;
      var msg = nv.slice(0, 3).map(function (x) {
        return x.classe + ' ' + x.seance.slice(0, 2) + 'h' + (canSuivi() ? ' : ' + (x.appel.absents ? x.appel.absents + ' abs.' : 'tous présents') : '');
      }).join(' · ');
      if (nv.length) toast('✅ Appel' + (nv.length > 1 ? 's' : '') + ' reçu' + (nv.length > 1 ? 's' : '') + ' — ' + msg + (nv.length > 3 ? ' (+' + (nv.length - 3) + ')' : ''), 'ok', 4000);
    }).catch(function () { /* hors ligne : on réessaiera */ });
  }

  function onDashBody(ev) {
    var t = ev.target.closest && ev.target.closest('[data-djper],[data-djel],[data-djc]');
    if (!t || !state.dashRes) return;
    if (t.hasAttribute('data-djper')) {
      state.dashPer = t.getAttribute('data-djper');
      state.djSel = '';
      renderDashboard(state.dashRes);
    } else if (t.hasAttribute('data-djc')) {
      var k = t.getAttribute('data-djc');
      state.djSel = state.djSel === k ? '' : k;
      renderDashboard(state.dashRes);
      var d = document.querySelector('.dj-det');
      if (d && d.scrollIntoView) d.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } else {
      var p = t.getAttribute('data-djel').split('|');
      openHist({ classe: p[0], n: p[1], from: schoolYearStart(), to: today() });
    }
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
      box.innerHTML = (res.vacance ? '<div class="notice vac-hint">🏖 <b>' + esc(res.vacance) + '</b></div>' : '') +
        (res.blocks.map(renderFeuilleBlock).join('') || '<p class="muted center">Aucune classe.</p>') +
        '<p class="muted small">A = absent · J = absence justifiée · R = retard · ? = appel non fait</p>';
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
        return '<th class="fc prof">' + esc(c.prof || '—') + (c.done ? '' : c.conge ?
          '<br><span class="q-err">absent : ' + esc(c.conge) + '</span>' : '<br><span class="q-err">non fait</span>') + '</th>';
      }).join('') + '</tr>';
    var body = b.students.map(function (s) {
      return '<tr><td>' + s.n + '</td><td>' + esc(s.name) + '</td>' + s.cells.map(function (v) {
        return '<td class="fc ' + (v === 'A' ? 'abs' : v === 'R' ? 'ret' : v === 'J' ? 'just' : '') + '">' + esc(v) + '</td>';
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
    var sub = (res.jour || '') + ' ' + fmtDate(res.date) + ' · ' + PERIODE_LABEL[res.periode] +
      (res.vacance ? ' · VACANCES : ' + res.vacance : '');
    var H = function (v) { return { v: v, s: 2 }; };
    var sheets = [];

    // 1) Résumé : tous les élèves absents ou en retard, toutes classes
    var sum = [[{ v: school + ' — Absences du ' + fmtDate(res.date), s: 1 }], [{ v: sub, s: 8 }], [],
      [H('Classe'), H('N°'), H('Code Massar'), H('Nom et prénom'), H('Heures d\'absence (matière)'), H('Heures de retard (matière)'), H('Total A'), H('Total R')]];
    var nonFaits = [];
    res.blocks.forEach(function (b) {
      b.cols.forEach(function (c) { if (!c.done && !c.conge) nonFaits.push(b.classe + ' ' + c.seance + (c.matiere ? ' (' + c.matiere + ')' : '')); });
      b.students.forEach(function (st) {
        if (!st.abs && !st.ret) return;
        var hrs = function (code) {
          return b.cols.filter(function (c, i) { return st.cells[i] === code; })
            .map(function (c) { return c.seance.replace(':00-', 'h-').replace(':00', 'h') + (c.matiere ? ' ' + c.matiere : ''); }).join(' ; ');
        };
        sum.push([{ v: b.classe, s: 3 }, { v: st.n, s: 6 }, { v: st.massar || '', s: 3 }, { v: st.name, s: 3 },
          { v: [hrs('A'), hrs('J') ? 'justifiées : ' + hrs('J') : ''].filter(Boolean).join(' — '), s: 3 }, { v: hrs('R'), s: 3 },
          { v: st.abs || '', s: st.abs ? 4 : 6 }, { v: st.ret || '', s: st.ret ? 5 : 6 }]);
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
          return { v: (c.prof || '—') + (c.done ? '' : c.conge ? ' (absent : ' + c.conge + ')' : ' (appel non fait)'), s: 9 };
        }), [{ v: '', s: 2 }, { v: '', s: 2 }])
      ];
      b.students.forEach(function (st) {
        rows.push([{ v: st.n, s: 6 }, { v: st.massar || '', s: 3 }, { v: st.name, s: 3 }].concat(st.cells.map(function (v) {
          return { v: v, s: v === 'A' ? 4 : v === 'R' ? 5 : v === 'J' ? 10 : v === '?' ? 9 : 6 };
        }), [{ v: st.abs || '', s: st.abs ? 4 : 6 }, { v: st.ret || '', s: st.ret ? 5 : 6 }]));
      });
      if (!n) rows.push([{ v: 'Aucun cours ni appel sur cette période.', s: 8 }]);
      rows.push([]);
      rows.push([{ v: 'A = absent · J = absence justifiée · R = retard · ? = appel non fait', s: 8 }]);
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
      fp.innerHTML = '<option value="">Tous</option>' + res.profs.filter(function (p) { return p.role === 'prof'; })
        .map(function (p) { return '<option value="' + esc(p.name) + '">' + esc(p.name) + '</option>'; }).join('');
      if (cc) fc.value = cc;
      if (cp) fp.value = cp;
      var fs = $('edtFilterSalle'), cs = fs.value;
      fs.innerHTML = '<option value="">Toutes</option>' + edtSalles(res.edt).map(function (x) {
        return '<option value="' + esc(x) + '">' + esc(x) + '</option>';
      }).join('');
      if (cs) fs.value = cs;
      if (!$('ouJour').options.length) {
        $('ouJour').innerHTML = JOURS.map(function (j) { return '<option>' + j + '</option>'; }).join('');
        $('ouSeance').innerHTML = SEANCES.map(function (x) { return '<option>' + x + '</option>'; }).join('');
        $('ouJour').value = jourOf(today()) || 'Lundi';
        $('ouSeance').value = autoSeance();
      }
      renderOu();
      renderEdtAdmin();
      fillGrid();
    }).catch(function (err) { dirError(box, err); });
  }

  /* ---------- Emploi du temps en grille (classe, professeur, salle) ---------- */

  var GR_COLORS = ['#dbeafe', '#dcfce7', '#fef3c7', '#fce7f3', '#ede9fe', '#cffafe', '#ffedd5', '#e0e7ff', '#d1fae5', '#fae8ff', '#f1f5f9', '#fee2e2'];
  function grColor(key) {
    var h = 0;
    String(key || '').split('').forEach(function (c) { h = (h * 31 + c.charCodeAt(0)) >>> 0; });
    return GR_COLORS[h % GR_COLORS.length];
  }

  function grValues(mode) {
    var d = state.edtData;
    if (!d) return [];
    if (mode === 'classe') return d.classes.slice();
    if (mode === 'salle') return edtSalles(d.edt);
    var seen = {};
    d.edt.forEach(function (e) { if (e.prof) seen[e.prof] = true; });
    return Object.keys(seen).sort(function (a, b) { return a.localeCompare(b, 'fr'); });
  }

  function fillGrid() {
    var mode = state.grMode || 'classe', sel = $('grSel'), cur = sel.value, vals = grValues(mode);
    $('grLabel').textContent = { classe: 'Classe', prof: 'Professeur', salle: 'Salle' }[mode];
    sel.innerHTML = vals.map(function (v) { return '<option value="' + esc(v) + '">' + esc(v) + '</option>'; }).join('');
    if (cur && vals.indexOf(cur) >= 0) sel.value = cur;
    renderGrid();
  }

  /** Grille séances × jours pour une classe, un professeur ou une salle. */
  function gridHtml(mode, val, print) {
    var d = state.edtData, edt = (d && d.edt) || [];
    var mine = edt.filter(function (e) { return mode === 'classe' ? e.classe === val : mode === 'salle' ? e.salle === val : e.prof === val; });
    var at = {};
    mine.forEach(function (e) { (at[e.jour + '|' + e.seance] = at[e.jour + '|' + e.seance] || []).push(e); });
    var heures = mine.length;
    var cell = function (list) {
      return list.map(function (e) {
        var main = mode === 'classe' ? (e.matiere || e.prof) : e.classe;
        var sub = mode === 'classe' ? [e.matiere ? e.prof : '', e.salle] : mode === 'prof' ? [e.matiere, e.salle] : [e.prof, e.matiere];
        var vac = /^Poste vacant · /.test(e.prof);
        return '<div class="gr-c' + (vac ? ' gr-vac' : '') + '"' + (print ? '' : ' data-edt="' + e.row + '"') +
          ' style="background:' + (vac ? '#fee2e2' : grColor(mode === 'classe' ? (e.matiere || e.prof) : e.classe)) + '"><b>' + esc(main) + '</b>' +
          sub.filter(Boolean).map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</div>';
      }).join('');
    };
    var title = { classe: 'Classe ', prof: '', salle: 'Salle ' }[mode] + val;
    var who = mode === 'prof' ? mine.filter(function (e) { return e.matiere; })[0] : null;
    var html = '<div class="' + (print ? 'grp' : '') + '">' +
      (print ? '<div class="rel-head"><div><b>' + esc(CFG.SCHOOL_FR || 'Lycée Al Baroudi') + '</b><br>Emploi du temps · Année scolaire ' + esc(CFG.YEAR || '') + '</div>' +
        '<div class="rel-t">' + esc(title) + (who ? '<br><span>' + esc(who.matiere) + '</span>' : '') + '</div></div>' : '') +
      // jours à gauche, heures de 8 h à 18 h de gauche à droite (pause de midi en colonne étroite)
      '<table class="gr-tab gr-hz"><thead><tr><th></th>' + SEANCES.map(function (se, i) {
        var pause = i > 0 && SEANCES[i - 1].slice(6) !== se.slice(0, 5);
        return (pause ? '<th class="gr-pz"></th>' : '') + '<th class="gr-h">' + se.slice(0, 5) + '<small>' + se.slice(6) + '</small></th>';
      }).join('') + '</tr></thead><tbody>' +
      JOURS.map(function (j) {
        return '<tr><th class="gr-j">' + (print ? j : j.slice(0, 3) + '.') + '</th>' + SEANCES.map(function (se, i) {
          var pause = i > 0 && SEANCES[i - 1].slice(6) !== se.slice(0, 5);
          return (pause ? '<td class="gr-pz"></td>' : '') +
            '<td' + (print ? '' : ' data-cell="' + esc(j + '|' + se) + '"') + '>' + cell(at[j + '|' + se] || []) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table>' +
      '<p class="gr-foot">' + heures + ' heure' + (heures > 1 ? 's' : '') + ' par semaine</p></div>';
    return html;
  }

  function renderGrid() {
    var v = $('grSel').value;
    $('grOut').innerHTML = v ? gridHtml(state.grMode || 'classe', v, false) : '<p class="muted">Aucun emploi du temps importé.</p>';
  }

  function printGrid(all) {
    var mode = state.grMode || 'classe', v = $('grSel').value;
    var vals = all ? grValues(mode) : (v ? [v] : []);
    if (!vals.length) return;
    $('printArea').innerHTML = vals.map(function (x) { return gridHtml(mode, x, true); }).join('');
    setTimeout(function () { window.print(); }, 50);
  }

  function edtSalles(edt) {
    var salles = {};
    (edt || []).forEach(function (x) { if (x.salle) salles[x.salle] = true; });
    return Object.keys(salles).sort(function (a, b) { return a.localeCompare(b, 'fr', { numeric: true }); });
  }

  /** « Qui est où ? » : pour un jour et une séance, chaque classe avec son professeur et sa salle. */
  function renderOu() {
    var d = state.edtData;
    if (!d) return;
    var j = $('ouJour').value, se = $('ouSeance').value;
    var now = d.edt.filter(function (e) { return e.jour === j && e.seance === se; })
      .sort(function (a, b) { return a.classe.localeCompare(b.classe, 'fr', { numeric: true }); });
    var busy = {}, withClass = {};
    now.forEach(function (e) { if (e.salle) busy[e.salle] = true; withClass[e.classe] = true; });
    var libres = edtSalles(d.edt).filter(function (x) { return !busy[x]; });
    var sans = d.classes.filter(function (c) { return !withClass[c]; });
    $('ouOut').innerHTML = (now.length ? '<div class="table-wrap"><table class="table ou-table"><tr><th>Classe</th><th>Professeur</th><th>Salle</th></tr>' +
      now.map(function (e) {
        return '<tr><td><b>' + esc(e.classe) + '</b></td><td>' + esc(e.prof) + (e.matiere ? '<span class="sub">' + esc(e.matiere) + '</span>' : '') +
          '</td><td>' + (e.salle ? '<span class="ou-salle">' + esc(e.salle) + '</span>' : '<span class="muted">—</span>') + '</td></tr>';
      }).join('') + '</table></div>' : '<p class="muted">Aucun cours ' + esc(j) + ' à ' + esc(se) + '.</p>') +
      (libres.length ? '<p class="small"><b>Salles libres :</b> ' + libres.map(function (x) { return '<span class="nt-chip ok">' + esc(x) + '</span>'; }).join(' ') + '</p>' : '') +
      (now.length && sans.length ? '<p class="small muted"><b>Classes sans cours :</b> ' + esc(sans.join(', ')) + '</p>' : '');
  }

  function edtKey(e) { return [e.jour, e.seance, e.classe, e.prof].join('|'); }

  function renderEdtAdmin() {
    var d = state.edtData;
    if (!d) return;
    var fc = $('edtFilterClasse').value, fp = $('edtFilterProf').value, fs = $('edtFilterSalle').value;
    var list = d.edt.filter(function (e) {
      return (!fc || e.classe === fc) && (!fp || e.prof.toLowerCase() === fp.toLowerCase()) && (!fs || e.salle === fs);
    });
    $('edtList').innerHTML = JOURS.map(function (j) {
      var day = list.filter(function (e) { return e.jour === j; }).sort(function (a, b) {
        return SEANCES.indexOf(a.seance) - SEANCES.indexOf(b.seance) || a.classe.localeCompare(b.classe);
      });
      if (!day.length) return '';
      return '<p class="edt-day">' + j + '</p>' + day.map(function (e) {
        return '<button type="button" class="edt-item" data-edt="' + e.row + '"><span class="h">' + esc(e.seance.slice(0, 5)) +
          '</span><span class="m"><b>' + esc(e.classe) + ' · ' + esc(e.prof) + '</b><small>' +
          esc(e.seance) + (e.matiere ? ' · ' + esc(e.matiere) : '') + (e.salle ? ' · ' + esc(e.salle) : '') +
          '</small></span><span class="muted">✎</span></button>';
      }).join('');
    }).join('') || '<p class="muted center">Aucun cours. Ajoutez le premier avec « + Ajouter un cours ».</p>';
  }

  function onGridClick(ev) {
    var d = state.edtData;
    if (!d || !ev.target.closest) return;
    var c = ev.target.closest('[data-edt]');
    if (c) {
      var row = Number(c.getAttribute('data-edt'));
      openEdtModal(d.edt.filter(function (e) { return e.row === row; })[0] || null);
      return;
    }
    var td = ev.target.closest('[data-cell]');
    if (!td) return;
    var k = td.getAttribute('data-cell').split('|'), mode = state.grMode || 'classe', v = $('grSel').value;
    var pre = { jour: k[0], seance: k[1] };
    pre[mode] = v;
    openEdtModal(null, pre);
  }

  function openEdtModal(e, pre) {
    var d = state.edtData;
    if (!d) return;
    pre = pre || {};
    state.editEdt = e;
    var opt = function (v, label) { return '<option value="' + esc(v) + '">' + esc(label || v) + '</option>'; };
    $('emJour').innerHTML = JOURS.map(function (j) { return opt(j); }).join('');
    $('emSeance').innerHTML = SEANCES.map(function (s) { return opt(s); }).join('');
    $('emClasse').innerHTML = byNiveau(d.classes).map(function (g) {
      return '<optgroup label="' + esc(g.niveau) + '">' + g.classes.map(function (c) { return opt(c); }).join('') + '</optgroup>';
    }).join('');
    $('emProf').innerHTML = d.profs.filter(function (p) { return p.role === 'prof'; }).map(function (p) {
      return opt(p.name, p.name + (p.matiere ? ' — ' + p.matiere : ''));
    }).join('');
    var vacs = {};
    d.edt.forEach(function (x) { if (/^Poste vacant · /.test(x.prof)) vacs[x.prof] = true; });
    $('emProf').innerHTML += Object.keys(vacs).map(function (v) { return opt(v, '⚠ ' + v); }).join('');
    var fc = $('edtFilterClasse').value, fp = $('edtFilterProf').value;
    $('emJour').value = e ? e.jour : (pre.jour || jourOf(today()) || 'Lundi');
    $('emSeance').value = e ? e.seance : (pre.seance || SEANCES[0]);
    $('emClasse').value = e ? e.classe : (pre.classe || fc || d.classes[0] || '');
    if (e || pre.prof || fp) $('emProf').value = e ? e.prof : (pre.prof || fp);
    $('emSalle').value = e ? (e.salle || '') : (pre.salle || '');
    var salles = {};
    d.edt.forEach(function (x) { if (x.salle) salles[x.salle] = true; });
    $('sallesList').innerHTML = Object.keys(salles).sort().map(function (x) { return '<option value="' + esc(x) + '">'; }).join('');
    $('emTitle').textContent = e ? 'Modifier le cours' : 'Nouveau cours';
    $('emDelete').classList.toggle('hidden', !e);
    $('emError').textContent = '';
    $('edtModal').classList.remove('hidden');
  }

  function onEdtSave(ev) {
    ev.preventDefault();
    var e = state.editEdt;
    if (!$('emProf').value) { $('emError').textContent = 'Ajoutez d\'abord des professeurs (onglet Professeurs).'; return; }
    var body = { jour: $('emJour').value, seance: $('emSeance').value, classe: $('emClasse').value, prof: $('emProf').value,
                 salle: $('emSalle').value.trim() };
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
    bindRoles();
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
    $('hClasse').addEventListener('change', function () { fillHistEleves(); $('hOut').innerHTML = ''; $('hFiche').innerHTML = ''; $('hXlsxBtn').disabled = true; });
    $('hEleve').addEventListener('change', function () { $('hOut').innerHTML = ''; $('hFiche').innerHTML = ''; $('hXlsxBtn').disabled = true; });
    $('hShowBtn').addEventListener('click', onHistShow);
    $('hXlsxBtn').addEventListener('click', onHistExcel);
    $('billetPrint').addEventListener('click', printBilletSheet);
    $('billetClear').addEventListener('click', function () { if (confirm('Vider la feuille de billets ?')) clearBillets(); });
    $('hClose').addEventListener('click', closeHist);
    $('histModal').addEventListener('click', function (ev) { if (ev.target.id === 'histModal') closeHist(); });
    $('refreshBtn').addEventListener('click', function () { refreshProfile(true); });
    $('logoutBtn').addEventListener('click', function () { logout(false); });
    $('changeCodeBtn').addEventListener('click', function () { showCodeScreen(false); });
    $('dashSect').addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-sect]');
      if (!b || !state.dashRes) return;
      state.dashAll = b.getAttribute('data-sect') === 'all';
      renderDashboard(state.dashRes);
    });
    $('profsClasses').addEventListener('click', function (ev) {
      var chip = ev.target.closest && ev.target.closest('[data-rpc]');
      if (chip) { state.rpClasse = chip.getAttribute('data-rpc'); renderRepartition(); }
    });
    $('profsClasses').addEventListener('change', onRepartition);
    $('profSeg').addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-prs]');
      if (b) setProfSeg(b.getAttribute('data-prs'));
    });
    $('newCode1').addEventListener('input', function () { codeRules(this.value); });
    $('codeForm').addEventListener('submit', onCodeSubmit);
    $('codeCancel').addEventListener('click', function () { showScreen('Compte'); });
    var EYE_ON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>', EYE_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M21 3L3 21"/></svg>';
    document.querySelectorAll('.pw-eye').forEach(function (b) {
      b.addEventListener('click', function () {
        var inp = $(b.getAttribute('data-pw')), show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        b.innerHTML = show ? EYE_OFF : EYE_ON;
        b.setAttribute('aria-pressed', String(show));
        b.setAttribute('aria-label', show ? 'Masquer le code' : 'Afficher le code');
        inp.focus();
      });
    });
    $('showCode').addEventListener('change', function () {
      var t = $('showCode').checked ? 'text' : 'password';
      $('newCode1').type = t; $('newCode2').type = t;
    });
    bindImportNotes();
    $('addProfBtn').addEventListener('click', function () { openProfModal(null); });
    $('profList').addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-prof]');
      if (!b || !state.profsData) return;
      var row = Number(b.getAttribute('data-prof'));
      openProfModal(state.profsData.profs.filter(function (p) { return p.row === row; })[0] || null);
    });
    $('profForm').addEventListener('submit', onProfSave);
    document.querySelectorAll('.seg-btn[data-dir]').forEach(function (b) {
      b.addEventListener('click', function () { setDirPane(b.getAttribute('data-dir')); });
    });
    var nav = $('dirNav');
    var arrows = function () {
      var max = nav.scrollWidth - nav.clientWidth;
      $('navPrev').classList.toggle('off', nav.scrollLeft <= 4);
      $('navNext').classList.toggle('off', nav.scrollLeft >= max - 4);
    };
    nav.addEventListener('scroll', arrows, { passive: true });
    window.addEventListener('resize', arrows);
    $('navPrev').addEventListener('click', function () { nav.scrollBy({ left: -nav.clientWidth * 0.8, behavior: 'smooth' }); });
    $('navNext').addEventListener('click', function () { nav.scrollBy({ left: nav.clientWidth * 0.8, behavior: 'smooth' }); });
    state.navArrows = arrows;
    $('dashBtn').addEventListener('click', loadDashboard);
    $('fShowBtn').addEventListener('click', onFeuilleShow);
    $('fSheetBtn').addEventListener('click', onFeuilleSheet);
    $('fXlsxBtn').addEventListener('click', onFeuilleExcel);
    $('dashDate').addEventListener('change', loadDashboard);
    $('edtFilterClasse').addEventListener('change', function () { $('edtFilterProf').value = ''; renderEdtAdmin(); });
    $('edtFilterProf').addEventListener('change', function () { $('edtFilterClasse').value = ''; renderEdtAdmin(); });
    $('edtFilterSalle').addEventListener('change', renderEdtAdmin);
    $('grMode').addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-gr]');
      if (!b) return;
      state.grMode = b.getAttribute('data-gr');
      document.querySelectorAll('#grMode [data-gr]').forEach(function (x) { x.classList.toggle('active', x === b); });
      fillGrid();
    });
    $('grSel').addEventListener('change', renderGrid);
    $('grOut').addEventListener('click', onGridClick);
    $('pmDepart').addEventListener('click', openDepart);
    $('departForm').addEventListener('submit', onDepartSave);
    $('dpCancel').addEventListener('click', function () { $('departModal').classList.add('hidden'); state.editProf = null; });
    $('dpType').addEventListener('change', function () { $('dpEtabWrap').classList.toggle('hidden', $('dpType').value !== 'Mutation'); });
    $('grPrint').addEventListener('click', function () { printGrid(false); });
    $('grPrintAll').addEventListener('click', function () { printGrid(true); });
    $('ouJour').addEventListener('change', renderOu);
    $('ouSeance').addEventListener('change', renderOu);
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
    $('addVacBtn').addEventListener('click', function () { openCalModal('vac', null); });
    $('addCongeBtn').addEventListener('click', function () { openCalModal('conge', null); });
    $('vacList').addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-vac]');
      if (!b || !state.calData) return;
      var row = Number(b.getAttribute('data-vac'));
      openCalModal('vac', state.calData.vacances.filter(function (v) { return v.row === row; })[0] || null);
    });
    $('congeList').addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-conge]');
      if (!b || !state.calData) return;
      var row = Number(b.getAttribute('data-conge'));
      openCalModal('conge', state.calData.conges.filter(function (c) { return c.row === row; })[0] || null);
    });
    $('calForm').addEventListener('submit', onCalSave);
    $('cmCancel').addEventListener('click', function () { $('calModal').classList.add('hidden'); });
    $('cmDelete').addEventListener('click', onCalDelete);
    $('statsOut').addEventListener('change', function (ev) { if (ev.target.id === 'statSeuil') renderStats(); });
    $('statsOut').addEventListener('click', function (ev) {
      var tr = ev.target.closest('tr[data-n]');
      if (!tr || !state.report) return;
      openHist({ classe: tr.getAttribute('data-classe'), n: tr.getAttribute('data-n'),
                 from: state.report.from, to: state.report.to, rows: state.report.rows });
    });
    $('hOut').addEventListener('change', function (ev) {
      if (ev.target.id !== 'jMotif') return;
      $('jAutreWrap').classList.toggle('hidden', ev.target.value !== MOTIF_AUTRE);
      if (ev.target.value === MOTIF_AUTRE) $('jAutre').focus();
    });
    $('hOut').addEventListener('click', function (ev) {
      if (ev.target.id === 'jBtn') {
        var m = chosenMotif();
        if (m == null) { $('hError').textContent = $('jMotif').value === MOTIF_AUTRE ? 'Écrivez le motif.' : 'Choisissez un motif.'; return; }
        onJustify($('jFrom').value, $('jTo').value, m);
      }
      if (ev.target.id === 'jPrint') printBillet($('jFrom').value, $('jTo').value);
      if (ev.target.id === 'jDigital') sendBilletDigital($('jFrom').value, $('jTo').value);
      var bd = ev.target.getAttribute && ev.target.getAttribute('data-bday');
      if (bd) printBillet(bd, bd);
      var d = ev.target.getAttribute && ev.target.getAttribute('data-jday');
      if (d) {
        $('jFrom').value = d; $('jTo').value = d;
        $('justBar').scrollIntoView({ behavior: 'smooth', block: 'center' });
        $('jMotif').focus();
      }
    });
    $('pmCancel').addEventListener('click', closeProfModal);
    $('pmDelete').addEventListener('click', onProfDelete);
    $('pmSuggest').addEventListener('click', function () { $('pmCode').value = suggestCode($('pmName').value); });
    $('pmRole').addEventListener('change', pmRoleSync);
    $('pmSectMode').addEventListener('change', pmRoleSync);
    $('queueList').addEventListener('click', function (ev) {
      var id = ev.target.getAttribute && ev.target.getAttribute('data-del');
      if (!id || !confirm('Supprimer cet envoi en attente ? Il ne sera jamais envoyé.')) return;
      Q.remove(id).then(updatePending).then(function () { if (!state.dirty) loadSession(); });
    });
    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () { showScreen(t.getAttribute('data-tab')); });
    });
    $('mjNow').addEventListener('click', onJourClick);
    $('elSearch').addEventListener('input', onElSearch);
    $('elResults').addEventListener('click', onElPick);
    $('ctBtn').addEventListener('click', loadControle);
    $('insBtn').addEventListener('click', onInscrire);
    $('depBtn').addEventListener('click', onDemandeDepart);
    $('depClasse').addEventListener('change', fillDepEleves);
    $('depType').addEventListener('change', function () { $('depEtabWrap').classList.toggle('hidden', $('depType').value !== 'Transfert'); });
    $('mvList').addEventListener('click', onMvClick);
    $('ctDate').addEventListener('change', loadControle);
    $('ctOut').addEventListener('click', function (ev) { if (ev.target.id === 'ctRemind') onCtRemind(); });
    $('mjList').addEventListener('click', onJourClick);
    $('mjOther').addEventListener('click', function () { showScreen('Appel'); });
    $('mjCert').addEventListener('click', openCertCard);
    $('ceClose').addEventListener('click', function () { $('ceModal').classList.add('hidden'); });
    $('avisBox').addEventListener('click', function (ev) {
      if (ev.target.closest && ev.target.closest('.av-more')) { state.avisOpen = true; renderAvis(); }
    });
    // l'accueil suit l'heure : rafraîchi chaque minute quand il est affiché
    setInterval(function () { if (state.tab === 'Jour' && document.visibilityState === 'visible') renderJour(); }, 60000);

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
  self.Hodor = { billetHtml: billetHtml, computePeriods: computePeriods, periodRange: periodRange, autoSeance: autoSeance, computeReport: computeReport, suggestCode: suggestCode, niveauOf: niveauOf, jourOf: jourOf, computeHist: computeHist, computeStats: computeStats, vacanceOf: vacanceOf, billetData: billetData, elBlocks: elBlocks, elStudents: elStudents, massarFeuille: massarFeuille, classeInfo: classeInfo, skel: skel, version: VERSION };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
