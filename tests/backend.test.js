/* Tests du backend (Code.gs) avec une Google Sheet simulée : node tests/backend.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createGas, seed, call } = require('./mock-gas');

const gas = createGas();
seed(gas);
const abs = () => gas.ss.getSheetByName('Absences').data.slice(1);
let n = 0;
function test(name, fn) { fn(); n++; console.log('✔', name); }

test('setup() crée les 8 feuilles avec en-têtes', () => {
  const names = gas.ss.getSheets().map(s => s.name);
  assert.deepStrictEqual(names, ['Élèves', 'Professeurs', 'Motifs', 'Absences', 'Emploi du temps', 'Vacances', 'Absences profs', 'Journal']);
  assert.strictEqual(gas.ss.getSheetByName('Absences').data[0][9], 'ID envoi');
});

test('code incorrect refusé', () => {
  const r = call(gas, { action: 'login', code: 'mauvais' });
  assert.strictEqual(r.ok, false); assert.strictEqual(r.auth, false);
});

test('login prof : seulement ses classes', () => {
  const r = call(gas, { action: 'login', code: 'prof1234' });
  assert.ok(r.ok);
  assert.deepStrictEqual(r.classes.map(c => c.name), ['2BACL-1', '2BACL-2']);
  assert.strictEqual(r.classes[0].students.length, 18);
});

test('login admin : toutes les classes', () => {
  const r = call(gas, { action: 'login', code: 'admin999' });
  assert.deepStrictEqual(r.classes.map(c => c.name), ['2BACL-1', '2BACL-2', '2BACL-3']);
  assert.strictEqual(r.prof.role, 'directeur');
});

test('classe non autorisée refusée', () => {
  const r = call(gas, { action: 'submit', code: 'prof1234', id: 'abcdefgh1', date: '2026-12-09',
    seance: '08:00-09:00', classe: '2BACL-3', records: [] });
  assert.strictEqual(r.ok, false); assert.match(r.error, /non autorisée/);
});

test('envoi sans absence => « Tous présents »', () => {
  const r = call(gas, { action: 'submit', code: 'prof1234', id: 'id-tp-00001', createdAt: 1,
    date: '2026-12-09', seance: '08:00-09:00', classe: '2BACL-1', records: [] });
  assert.ok(r.ok);
  assert.strictEqual(abs().length, 1);
  assert.strictEqual(abs()[0][6], 'Tous présents');
});

test('correction : remplace sans dupliquer', () => {
  const r = call(gas, { action: 'submit', code: 'prof1234', id: 'id-corr-0002', createdAt: 2,
    date: '2026-12-09', seance: '08:00-09:00', classe: '2BACL-1',
    records: [{ n: 3, statut: 'Absent' }, { n: 7, statut: 'Retard' }] });
  assert.ok(r.ok); assert.strictEqual(r.replaced, 1);
  const rows = abs();
  assert.strictEqual(rows.length, 2);
  assert.deepStrictEqual(rows.map(x => [x[3], x[6]]), [[3, 'Absent'], [7, 'Retard']]);
  assert.strictEqual(rows[0][0], '2026-12-09');
  assert.ok(rows[0][5].startsWith('T')); // Code Massar pris dans la liste officielle
});

test('même ID renvoyé => ignoré (pas de doublon)', () => {
  const r = call(gas, { action: 'submit', code: 'prof1234', id: 'id-corr-0002', createdAt: 2,
    date: '2026-12-09', seance: '08:00-09:00', classe: '2BACL-1', records: [{ n: 1, statut: 'Absent' }] });
  assert.ok(r.duplicate);
  assert.strictEqual(abs().length, 2);
});

test('envoi plus ancien (file hors ligne) => ignoré', () => {
  const r = call(gas, { action: 'submit', code: 'prof1234', id: 'id-old-00003', createdAt: 1,
    date: '2026-12-09', seance: '08:00-09:00', classe: '2BACL-1', records: [{ n: 9, statut: 'Absent' }] });
  assert.ok(r.stale);
  assert.strictEqual(abs().length, 2);
});

test('autres séances non touchées par une correction', () => {
  call(gas, { action: 'submit', code: 'prof1234', id: 'id-s2-000004', createdAt: 3, date: '2026-12-09',
    seance: '09:00-10:00', classe: '2BACL-1', records: [{ n: 3, statut: 'Absent' }] });
  call(gas, { action: 'submit', code: 'prof1234', id: 'id-s3-000005', createdAt: 4, date: '2026-12-08',
    seance: '08:00-09:00', classe: '2BACL-2', records: [] });
  call(gas, { action: 'submit', code: 'prof1234', id: 'id-s1-000006', createdAt: 5, date: '2026-12-09',
    seance: '08:00-09:00', classe: '2BACL-1', records: [{ n: 3, statut: 'Absent' }] });
  const rows = abs();
  assert.strictEqual(rows.length, 3);
  assert.strictEqual(rows.filter(x => x[1] === '09:00-10:00').length, 1);
});

test('session : recharge les absences existantes', () => {
  const r = call(gas, { action: 'session', code: 'prof1234', date: '2026-12-09',
    seance: '08:00-09:00', classe: '2BACL-1' });
  assert.ok(r.exists);
  assert.deepStrictEqual(r.records, [{ n: 3, statut: 'Absent' }]);
  assert.strictEqual(r.info.prof, 'M. Test');
  assert.strictEqual(r.info.matiere, 'Français');
});

test('statut ou élève invalide refusé', () => {
  let r = call(gas, { action: 'submit', code: 'prof1234', id: 'id-bad-00007', date: '2026-12-09',
    seance: '08:00-09:00', classe: '2BACL-1', records: [{ n: 3, statut: 'Malade' }] });
  assert.strictEqual(r.ok, false);
  r = call(gas, { action: 'submit', code: 'prof1234', id: 'id-bad-00008', date: '2026-12-09',
    seance: '08:00-09:00', classe: '2BACL-1', records: [{ n: 99, statut: 'Absent' }] });
  assert.strictEqual(r.ok, false);
  r = call(gas, { action: 'submit', code: 'prof1234', id: 'id-bad-00009', date: '2026-12-09',
    seance: '12:30-13:30', classe: '2BACL-1', records: [] });
  assert.strictEqual(r.ok, false);
});

test('report : prof limité à ses classes, admin voit tout', () => {
  call(gas, { action: 'submit', code: 'prof5678', id: 'id-p2-000010', createdAt: 6, date: '2026-12-07',
    seance: '14:00-15:00', classe: '2BACL-3', records: [{ n: 1, statut: 'Absent' }] });
  let r = call(gas, { action: 'report', code: 'prof1234', from: '2026-12-01', to: '2026-12-31' });
  assert.ok(r.rows.every(x => x.classe !== '2BACL-3'));
  r = call(gas, { action: 'report', code: 'admin999', from: '2026-12-01', to: '2026-12-31' });
  assert.ok(r.rows.some(x => x.classe === '2BACL-3'));
  r = call(gas, { action: 'report', code: 'admin999', from: '2026-12-08', to: '2026-12-08' });
  assert.ok(r.rows.every(x => x.date === '2026-12-08'));
  r = call(gas, { action: 'report', code: 'prof1234', from: '2026-12-01', to: '2026-12-31', classe: '2BACL-3' });
  assert.strictEqual(r.ok, false);
});

test('dates stockées comme objets Date (saisie manuelle) toujours reconnues', () => {
  const sh = gas.ss.getSheetByName('Absences');
  sh.data.push([new Date('2026-12-02T10:00:00Z'), '10:00-11:00', '2BACL-2', 4, 'X', 'T1', 'Absent', 'Manuel', '', '']);
  const r = call(gas, { action: 'report', code: 'prof1234', from: '2026-12-02', to: '2026-12-02' });
  assert.strictEqual(r.rows.length, 1);
  assert.strictEqual(r.rows[0].date, '2026-12-02');
});

test('code insensible aux majuscules ; mustChange tant que le code est provisoire', () => {
  let r = call(gas, { action: 'login', code: '  PROF1234 ' });
  assert.ok(r.ok);
  assert.strictEqual(r.prof.mustChange, true);
  assert.strictEqual(r.prof.matiere, 'Français');
  r = call(gas, { action: 'login', code: 'prof5678' });
  assert.strictEqual(r.prof.mustChange, false);
});

test('la matière est enregistrée avec l\'absence et renvoyée par report', () => {
  const r = call(gas, { action: 'report', code: 'admin999', from: '2026-12-01', to: '2026-12-31' });
  const row = r.rows.find(x => x.prof === 'M. Test' && x.statut === 'Absent');
  assert.strictEqual(row.matiere, 'Français');
  assert.strictEqual(gas.ss.getSheetByName('Absences').data[0][10], 'Matière');
});

test('changeCode : règles, unicité, puis ancien code refusé', () => {
  let r = call(gas, { action: 'changeCode', code: 'prof1234', newCode: 'abc' });
  assert.strictEqual(r.ok, false);
  r = call(gas, { action: 'changeCode', code: 'prof1234', newCode: 'moncode' });
  assert.match(r.error, /chiffre/);
  r = call(gas, { action: 'changeCode', code: 'prof1234', newCode: '123456' });
  assert.match(r.error, /lettre/);
  r = call(gas, { action: 'changeCode', code: 'prof1234', newCode: 'MonCode-77' });
  assert.ok(r.ok, r.error);
  r = call(gas, { action: 'changeCode', code: 'admin999', newCode: 'monCODE-77' });
  assert.match(r.error, /déjà utilisé/);
  assert.strictEqual(call(gas, { action: 'login', code: 'prof1234' }).auth, false);
  r = call(gas, { action: 'login', code: 'moncode-77' });
  assert.ok(r.ok);
  assert.strictEqual(r.prof.mustChange, false);
});

test('gestion des professeurs : réservée à la direction', () => {
  const r = call(gas, { action: 'profs', code: 'MonCode-77' });
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /direction/);
});

test('direction : liste, ajout, modification, réinitialisation, suppression', () => {
  const admin = body => call(gas, Object.assign({ code: 'admin999' }, body));
  let r = admin({ action: 'profs' });
  assert.ok(r.ok);
  assert.strictEqual(r.profs.length, 3);
  assert.ok(r.profs.every(p => p.code === undefined && p.codeKey === undefined), 'codes jamais renvoyés');
  assert.deepStrictEqual(r.classes, ['2BACL-1', '2BACL-2', '2BACL-3']);
  const save = body => admin(Object.assign({ action: 'saveProf' }, body));
  assert.match(save({ name: 'Mohamed Benali', classes: ['2BACL-3'], role: 'prof' }).error, /provisoire/);
  assert.match(save({ name: 'X', classes: ['2BACL-9'], role: 'prof', profCode: 'xxxxxx' }).error, /inconnue/);
  r = save({ name: 'Mohamed Benali', matiere: 'Histoire-Géo', classes: ['2BACL-3'], role: 'prof', profCode: 'mbenali@2027' });
  assert.ok(r.ok, r.error);
  const row = r.row;
  let l = call(gas, { action: 'login', code: 'MBenali@2027' });
  assert.ok(l.ok);
  assert.strictEqual(l.prof.mustChange, true);
  assert.strictEqual(l.prof.matiere, 'Histoire-Géo');
  assert.deepStrictEqual(l.classes.map(c => c.name), ['2BACL-3']);
  r = save({ row, origName: 'Mohamed Benali', name: 'Mohamed Benali', matiere: 'Histoire-Géo', classes: ['2BACL-1', '2BACL-3'], role: 'prof' });
  assert.ok(r.ok, r.error);
  assert.deepStrictEqual(call(gas, { action: 'login', code: 'mbenali@2027' }).classes.map(c => c.name), ['2BACL-1', '2BACL-3']);
  assert.ok(call(gas, { action: 'changeCode', code: 'mbenali@2027', newCode: 'Perso-123' }).ok);
  r = save({ row, origName: 'Mohamed Benali', name: 'Mohamed Benali', classes: ['2BACL-1'], role: 'prof', profCode: 'mbenali@2027' });
  assert.ok(r.ok, r.error);
  l = call(gas, { action: 'login', code: 'mbenali@2027' });
  assert.ok(l.ok);
  assert.strictEqual(l.prof.mustChange, true);
  assert.match(save({ row, origName: 'Autre', name: 'Y', classes: ['2BACL-1'], role: 'prof' }).error, /changé/);
  const me = admin({ action: 'profs' }).profs.find(p => p.self);
  assert.match(admin({ action: 'deleteProf', row: me.row, origName: me.name }).error, /propre/);
  assert.match(save({ row: me.row, origName: me.name, name: me.name, classes: ['2BACL-1'], role: 'prof' }).error, /propre/);
  r = admin({ action: 'deleteProf', row, origName: 'Mohamed Benali' });
  assert.ok(r.ok, r.error);
  assert.strictEqual(call(gas, { action: 'login', code: 'mbenali@2027' }).auth, false);
});

test('feuille Professeurs à l\'ancien format (4 colonnes, autre ordre) toujours lue', () => {
  const g = createGas();
  seed(g);
  const pr = g.ss.getSheetByName('Professeurs');
  pr.data = [['Nom', 'Code (secret)', 'Rôle', 'Classes'], ['Ancien', 'old-code-1', 'prof', '2BACL-2']];
  const r = call(g, { action: 'login', code: 'old-code-1' });
  assert.ok(r.ok, r.error);
  assert.deepStrictEqual(r.classes.map(c => c.name), ['2BACL-2']);
  assert.strictEqual(r.prof.mustChange, true);
  assert.ok(call(g, { action: 'changeCode', code: 'old-code-1', newCode: 'Nouveau-1' }).ok);
  assert.deepStrictEqual(pr.data[0], ['Nom', 'Code (secret)', 'Rôle', 'Classes', 'Matière', 'Code personnel', 'Téléphone', 'E-mail']);
  assert.match(pr.data[1][1], /^h1\$/);                         // code caché : seulement l'empreinte
  assert.ok(call(g, { action: 'login', code: 'Nouveau-1' }).ok);
});

test('codes cachés dans la feuille ; 5 codes faux = téléphone bloqué 15 minutes', () => {
  const g = createGas();
  seed(g);
  const pr = g.ss.getSheetByName('Professeurs');
  assert.ok(pr.data.slice(1).some(r => r[0] === 'prof1234'));      // en clair avant la première connexion
  assert.ok(call(g, { action: 'login', code: 'prof1234' }).ok);
  assert.ok(pr.data.slice(1).every(r => !r[0] || /^h1\$/.test(r[0])), JSON.stringify(pr.data.map(r => r[0])));
  assert.ok(call(g, { action: 'login', code: 'PROF1234 ' }).ok);  // majuscules / espaces toujours ignorés
  const dev = 'telephone-a-1';
  for (let i = 0; i < 4; i++) assert.match(call(g, { action: 'login', code: 'faux-' + i, dev }).error, /essai/);
  assert.match(call(g, { action: 'login', code: 'faux-5', dev }).error, /15 minutes/);
  const b = call(g, { action: 'login', code: 'prof1234', dev });   // même le bon code est refusé pendant le blocage
  assert.ok(b.bloque && /15 minutes/.test(b.error));
  assert.ok(call(g, { action: 'login', code: 'prof1234', dev: 'telephone-b-2' }).ok);   // un autre téléphone n'est pas touché
  // le téléphone qui renvoie en boucle son ANCIEN code (envois en attente) n'est pas bloqué pour autant
  for (let i = 0; i < 12; i++) assert.match(call(g, { action: 'dashboard', code: 'ancien-code-9', dev: 'telephone-c-3' }).error, /4 essais/);
  assert.ok(call(g, { action: 'login', code: 'prof1234', dev: 'telephone-c-3' }).ok);
  // menu de la feuille « Débloquer les téléphones »
  g.ctx.debloquerTelephones();
  assert.ok(call(g, { action: 'login', code: 'prof1234', dev }).ok);
});

test('emploi du temps : ajout, conflits, modification, suppression ; réservé à la direction', () => {
  const admin = body => call(gas, Object.assign({ code: 'admin999' }, body));
  assert.match(call(gas, { action: 'edt', code: 'prof5678' }).error, /direction/);
  let r = admin({ action: 'edt' });
  assert.ok(r.ok, r.error);
  assert.deepStrictEqual(r.edt, []);
  assert.ok(r.profs.some(p => p.name === 'Mme Essai'));
  const save = b => admin(Object.assign({ action: 'saveEdt' }, b));
  r = save({ jour: 'Mercredi', seance: '08:00-09:00', classe: '2BACL-3', prof: 'Mme Essai' });
  assert.ok(r.ok, r.error);
  const row = r.row;
  assert.ok(save({ jour: 'Mercredi', seance: '09:00-10:00', classe: '2BACL-3', prof: 'mme essai' }).ok);
  assert.match(save({ jour: 'Mercredi', seance: '08:00-09:00', classe: '2BACL-3', prof: 'Direction' }).error, /déjà cours/);
  assert.match(save({ jour: 'Mercredi', seance: '08:00-09:00', classe: '2BACL-1', prof: 'Mme Essai' }).error, /déjà cours/);
  assert.match(save({ jour: 'Dimanche', seance: '08:00-09:00', classe: '2BACL-1', prof: 'Mme Essai' }).error, /Jour/);
  assert.match(save({ jour: 'Lundi', seance: '08:30-09:30', classe: '2BACL-1', prof: 'Mme Essai' }).error, /Séance/);
  assert.match(save({ jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-1', prof: 'Inconnu' }).error, /inconnu/);
  // le prof reçoit son emploi du temps à la connexion
  const l = call(gas, { action: 'login', code: 'prof5678' });
  assert.deepStrictEqual(l.edt.map(e => e.seance), ['08:00-09:00', '09:00-10:00']);
  assert.deepStrictEqual(l.seances.slice(0, 2), ['08:00-09:00', '09:00-10:00']);
  // modification puis suppression
  r = save({ row, origKey: 'Mercredi|08:00-09:00|2BACL-3|Mme Essai', jour: 'Mercredi', seance: '10:00-11:00', classe: '2BACL-3', prof: 'Mme Essai' });
  assert.ok(r.ok, r.error);
  assert.match(admin({ action: 'deleteEdt', row, origKey: 'faux' }).error, /changé/);
  assert.ok(admin({ action: 'deleteEdt', row, origKey: 'Mercredi|10:00-11:00|2BACL-3|Mme Essai' }).ok);
  assert.strictEqual(admin({ action: 'edt' }).edt.length, 1);
});

test('tableau de bord : créneaux du jour avec état de l\'appel', () => {
  const admin = body => call(gas, Object.assign({ code: 'admin999' }, body));
  // 2026-12-16 est un mercredi ; créneau 09:00-10:00 2BACL-3 prévu (test précédent)
  assert.ok(call(gas, { action: 'submit', code: 'prof5678', id: 'id-dash-0001', date: '2026-12-16', seance: '09:00-10:00',
    classe: '2BACL-3', records: [{ n: 1, statut: 'Absent' }, { n: 2, statut: 'Retard' }] }).ok);
  assert.ok(admin({ action: 'saveEdt', jour: 'Mercredi', seance: '11:00-12:00', classe: '2BACL-3', prof: 'Mme Essai' }).ok);
  const r = admin({ action: 'dashboard', date: '2026-12-16' });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.jour, 'Mercredi');
  const s1 = r.slots.find(s => s.seance === '09:00-10:00');
  assert.ok(s1.planned);
  assert.deepStrictEqual([s1.appel.absents, s1.appel.retards, s1.matiere], [1, 1, 'Arabe']);
  assert.strictEqual(r.slots.find(s => s.seance === '11:00-12:00').appel, null);
  assert.strictEqual(admin({ action: 'dashboard', date: '2026-12-20' }).jour, ''); // dimanche
  assert.match(call(gas, { action: 'dashboard', code: 'prof5678', date: '2026-12-16' }).error, /direction/);
});

test('feuille d\'absences du jour : élèves × heures avec matière, puis onglet Google Sheets', () => {
  // Mercredi 2026-12-16 : 2BACL-3 a 09:00 (appel fait : n°1 A, n°2 R) et 11:00 (prévu, non fait)
  let r = call(gas, { action: 'feuille', code: 'prof5678', date: '2026-12-16', periode: 'matin' });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.blocks.length, 1); // prof : seulement 2BACL-3
  const b = r.blocks[0];
  assert.strictEqual(b.niveau, '2ème Année Bac');
  assert.deepStrictEqual(b.cols.map(c => [c.seance, c.matiere, c.done]), [['09:00-10:00', 'Arabe', true], ['11:00-12:00', 'Arabe', false]]);
  assert.deepStrictEqual(b.students[0].cells, ['A', '?']);
  assert.deepStrictEqual(b.students[1].cells, ['R', '?']);
  assert.deepStrictEqual(b.students[2].cells, ['', '?']);
  assert.strictEqual(b.students[0].abs, 1);
  r = call(gas, { action: 'feuille', code: 'prof5678', date: '2026-12-16', periode: 'apres' });
  assert.deepStrictEqual(r.blocks[0].cols, []);
  assert.match(call(gas, { action: 'feuilleSheet', code: 'prof5678', date: '2026-12-16', periode: 'matin' }).error, /direction/);
  r = call(gas, { action: 'feuilleSheet', code: 'admin999', date: '2026-12-16', periode: 'matin' });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.sheet, 'Abs 2026-12-16 matin');
  assert.match(r.url, /#gid=\d+$/);
  const sh = gas.ss.getSheetByName('Abs 2026-12-16 matin');
  const flat = sh.data.map(x => x.join('|')).join('\n');
  assert.ok(flat.includes('2BACL-3 · 2ème Année Bac'));
  assert.ok(flat.includes('||Matière|Arabe|Arabe'));
  assert.ok(flat.includes('N°|Nom et prénom|Code Massar|09:00-10:00|11:00-12:00|Total A|Total R'));
  // regénérer remplace l'onglet (pas de doublon)
  assert.ok(call(gas, { action: 'feuilleSheet', code: 'admin999', date: '2026-12-16', periode: 'matin' }).ok);
  assert.strictEqual(gas.ss.getSheets().filter(x => x.name === 'Abs 2026-12-16 matin').length, 1);
});

test('calendrier : jours fériés par défaut, vacances ajoutées, visibles au login', () => {
  let r = call(gas, { action: 'calendrier', code: 'admin999' });
  assert.ok(r.ok, r.error);
  assert.ok(r.vacances.some(v => v.du === '2026-11-18' && /Indépendance/.test(v.label)));
  assert.match(call(gas, { action: 'calendrier', code: 'moncode-77' }).error, /direction/);
  assert.match(call(gas, { action: 'saveVacance', code: 'admin999', du: '2026-12-31', au: '2026-12-20', label: 'X' }).error, /fin/);
  r = call(gas, { action: 'saveVacance', code: 'admin999', du: '2026-12-21', au: '2026-12-27', label: 'Vacances d\'hiver' });
  assert.ok(r.ok, r.error);
  const login = call(gas, { action: 'login', code: 'moncode-77' });
  assert.ok(login.vacances.some(v => v.label === 'Vacances d\'hiver' && v.au === '2026-12-27'));
  const d = call(gas, { action: 'dashboard', code: 'admin999', date: '2026-12-23' });
  assert.strictEqual(d.vacance, 'Vacances d\'hiver');
  const cal = call(gas, { action: 'calendrier', code: 'admin999' });
  const v = cal.vacances.find(x => x.label === 'Vacances d\'hiver');
  assert.match(call(gas, { action: 'deleteVacance', code: 'admin999', row: v.row, origKey: 'faux' }).error, /changé/);
  assert.ok(call(gas, { action: 'deleteVacance', code: 'admin999', row: v.row, origKey: [v.du, v.au, v.label].join('|') }).ok);
  assert.ok(!call(gas, { action: 'calendrier', code: 'admin999' }).vacances.some(x => x.label === 'Vacances d\'hiver'));
  call(gas, { action: 'saveVacance', code: 'admin999', du: '2026-12-21', au: '2026-12-27', label: 'Vacances d\'hiver' });
});

test('salle dans l\'emploi du temps : conflit de salle refusé, salle au login et au tableau du jour', () => {
  let r = call(gas, { action: 'saveEdt', code: 'admin999', jour: 'Jeudi', seance: '14:00-15:00', classe: '2BACL-1', prof: 'M. Test', salle: 'Salle 12' });
  assert.ok(r.ok, r.error);
  r = call(gas, { action: 'saveEdt', code: 'admin999', jour: 'Jeudi', seance: '14:00-15:00', classe: '2BACL-3', prof: 'Mme Essai', salle: 'salle 12' });
  assert.match(r.error, /salle Salle 12|salle salle 12/i);
  r = call(gas, { action: 'saveEdt', code: 'admin999', jour: 'Jeudi', seance: '14:00-15:00', classe: '2BACL-3', prof: 'Mme Essai', salle: 'Labo' });
  assert.ok(r.ok, r.error);
  assert.strictEqual(gas.ss.getSheetByName('Emploi du temps').data[0][4], 'Salle');
  const login = call(gas, { action: 'login', code: 'moncode-77' });
  assert.ok(login.edt.some(e => e.jour === 'Jeudi' && e.salle === 'Salle 12'));
  const d = call(gas, { action: 'dashboard', code: 'admin999', date: '2026-12-17' }); // jeudi
  assert.ok(d.slots.some(s => s.classe === '2BACL-1' && s.salle === 'Salle 12'));
});

test('absence d\'un professeur : signalée au tableau du jour, pas « non fait », remplaçant autorisé', () => {
  const casa = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca' }).format(new Date());
  const add = k => { const [y, m, d] = casa.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + k)).toISOString().slice(0, 10); };
  assert.match(call(gas, { action: 'saveConge', code: 'admin999', prof: 'Inconnu', du: casa, au: casa }).error, /inconnu/);
  assert.match(call(gas, { action: 'saveConge', code: 'admin999', prof: 'M. Test', du: casa, au: casa, remplacant: 'M. Test' }).error, /autre/);
  let r = call(gas, { action: 'saveConge', code: 'admin999', prof: 'M. Test', du: add(-1), au: add(3), motif: 'Maladie', remplacant: 'Mme Essai' });
  assert.ok(r.ok, r.error);
  assert.match(call(gas, { action: 'saveConge', code: 'admin999', prof: 'm. test', du: add(2), au: add(5) }).error, /déjà déclaré/);
  // remplaçante : accès aux classes de M. Test pendant l'absence
  const login = call(gas, { action: 'login', code: 'prof5678' });
  assert.deepStrictEqual(login.classes.map(c => c.name).sort(), ['2BACL-1', '2BACL-2', '2BACL-3']);
  // tableau du jour : créneau Jeudi 14h de M. Test
  const d = call(gas, { action: 'dashboard', code: 'admin999', date: '2026-12-17' });
  const slot = d.slots.find(s => s.classe === '2BACL-1' && s.seance === '14:00-15:00');
  if (add(-1) <= '2026-12-17' && '2026-12-17' <= add(3)) assert.strictEqual(slot.conge.motif, 'Maladie');
  const cal = call(gas, { action: 'calendrier', code: 'admin999' });
  assert.strictEqual(cal.conges.length, 1);
  const c = cal.conges[0];
  assert.ok(call(gas, { action: 'deleteConge', code: 'admin999', row: c.row, origKey: [c.prof, c.du, c.au].join('|') }).ok);
  assert.deepStrictEqual(call(gas, { action: 'login', code: 'prof5678' }).classes.map(c => c.name), ['2BACL-3']);
  // absence le 17/12 (fixe) pour la feuille
  assert.ok(call(gas, { action: 'saveConge', code: 'admin999', prof: 'M. Test', du: '2026-12-17', au: '2026-12-17', motif: 'Formation' }).ok);
  const f = call(gas, { action: 'feuille', code: 'admin999', date: '2026-12-17', periode: 'apres', classe: '2BACL-1' });
  const col = f.blocks[0].cols.find(x => x.seance === '14:00-15:00');
  assert.strictEqual(col.conge, 'Formation');
  assert.strictEqual(f.blocks[0].students[0].cells[f.blocks[0].cols.indexOf(col)], '');
});

test('justification : absences d\'un élève justifiées sur une période, conservées après correction', () => {
  call(gas, { action: 'submit', code: 'moncode-77', id: 'id-just-0001', createdAt: 50, date: '2026-12-14',
    seance: '08:00-09:00', classe: '2BACL-1', records: [{ n: 4, statut: 'Absent' }, { n: 5, statut: 'Absent' }] });
  call(gas, { action: 'submit', code: 'moncode-77', id: 'id-just-0002', createdAt: 51, date: '2026-12-14',
    seance: '09:00-10:00', classe: '2BACL-1', records: [{ n: 4, statut: 'Retard' }] });
  assert.match(call(gas, { action: 'justify', code: 'moncode-77', classe: '2BACL-1', n: 4, from: '2026-12-14', to: '2026-12-14', motif: 'X' }).error, /direction/);
  let r = call(gas, { action: 'justify', code: 'admin999', classe: '2BACL-1', n: 4, from: '2026-12-14', to: '2026-12-14', motif: 'Certificat médical' });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.count, 2);
  const rep = call(gas, { action: 'report', code: 'admin999', from: '2026-12-14', to: '2026-12-14', classe: '2BACL-1' });
  assert.deepStrictEqual(rep.rows.filter(x => x.n === 4).map(x => x.justif), ['Certificat médical', 'Certificat médical']);
  assert.strictEqual(rep.rows.find(x => x.n === 5).justif, '');
  // correction de la séance par le professeur : la justification reste
  call(gas, { action: 'submit', code: 'moncode-77', id: 'id-just-0003', createdAt: 52, date: '2026-12-14',
    seance: '08:00-09:00', classe: '2BACL-1', records: [{ n: 4, statut: 'Absent' }] });
  const rep2 = call(gas, { action: 'report', code: 'admin999', from: '2026-12-14', to: '2026-12-14', classe: '2BACL-1' });
  assert.strictEqual(rep2.rows.find(x => x.n === 4 && x.seance === '08:00-09:00').justif, 'Certificat médical');
  const f = call(gas, { action: 'feuille', code: 'admin999', date: '2026-12-14', periode: 'matin', classe: '2BACL-1' });
  const st = f.blocks[0].students.find(x => x.n === 4);
  assert.ok(st.cells.includes('J'));
  assert.strictEqual(st.nj, 0);
  // retirer la justification
  assert.strictEqual(call(gas, { action: 'justify', code: 'admin999', classe: '2BACL-1', n: 4, from: '2026-12-14', to: '2026-12-14', motif: '' }).count, 2);
});

test('statistiques : appels faits / prévus par professeur, hors vacances', () => {
  assert.match(call(gas, { action: 'stats', code: 'moncode-77', from: '2026-12-01', to: '2026-12-16' }).error, /direction/);
  const v = call(gas, { action: 'stats', code: 'admin999', from: '2026-11-16', to: '2026-11-20' });
  assert.strictEqual(v.vacJours, 1); // 18/11 : fête de l'Indépendance
  assert.strictEqual(v.jours, 4);
  const r = call(gas, { action: 'stats', code: 'admin999', from: '2026-12-14', to: '2026-12-27' });
  assert.ok(r.ok, r.error);
  r.profs.forEach(p => assert.ok(p.faits <= p.prevus));
  assert.ok(r.profs.some(p => p.name === 'M. Test'));
});

test('motifs : liste par défaut, puis colonne « Motif » modifiée dans la feuille', () => {
  const r = call(gas, { action: 'login', code: 'admin999' });
  assert.ok(r.motifs.includes('Certificat médical'));
  assert.ok(r.motifs.includes('Problème de transport'));
  const sh = gas.ss.getSheetByName('Motifs');
  assert.strictEqual(sh.data[0][0], 'Motif');
  sh.data = [['Motif'], ['Certificat médical'], [''], ['Retard du bus'], ['Retard du bus']];
  assert.deepStrictEqual(call(gas, { action: 'login', code: 'admin999' }).motifs, ['Certificat médical', 'Retard du bus']);
});

test('rôles : censeur et surveillant général ont chacun leur périmètre', () => {
  const pr = gas.ss.getSheetByName('Professeurs');
  pr.data.push(['cens111', 'M. Censeur', '', '*', 'Censeur', 'Oui'], ['surv222', 'Mme Surv', '', '*', 'Surveillant général', 'Oui']);
  assert.strictEqual(call(gas, { action: 'login', code: 'cens111' }).prof.role, 'censeur');
  pr.data.push(['ancien333', 'Mme Ancienne', '', '*', 'Nadira', 'Oui']);
  assert.strictEqual(call(gas, { action: 'login', code: 'ancien333' }).prof.role, 'censeur');
  const s = call(gas, { action: 'login', code: 'surv222' });
  assert.strictEqual(s.prof.role, 'surveillant');
  assert.strictEqual(s.classes.length, 3);
  // censeur : professeurs, horaire, calendrier — pas de justification
  assert.ok(call(gas, { action: 'profs', code: 'cens111' }).ok);
  assert.match(call(gas, { action: 'justify', code: 'cens111', classe: '2BACL-1', n: 1, from: '2026-12-14', to: '2026-12-14', motif: 'x' }).error, /direction/);
  assert.match(call(gas, { action: 'saveProf', code: 'cens111', name: 'X', role: 'directeur', profCode: 'xx-2027-ab' }).error, /directeur/);
  // censeur : jamais de code (mot de passe) — seul le directeur en donne
  assert.match(call(gas, { action: 'saveProf', code: 'cens111', name: 'M. Code', role: 'prof', classes: [], profCode: 'mcode@01' }).error, /Seul le directeur.*code/);
  const pt = call(gas, { action: 'profs', code: 'admin999' }).profs.filter(x => x.name === 'M. Test')[0];
  assert.match(call(gas, { action: 'saveProf', code: 'cens111', row: pt.row, origName: 'M. Test', name: 'M. Test', matiere: 'Français', role: 'prof', classes: ['2BACL-1'], profCode: 'pirate@99' }).error, /Seul le directeur/);
  assert.strictEqual(call(gas, { action: 'login', code: 'pirate@99' }).auth, false);
  const sc = call(gas, { action: 'saveProf', code: 'cens111', name: 'M. Sanscode', role: 'prof', classes: [] });
  assert.ok(sc.ok, sc.error);
  assert.strictEqual(call(gas, { action: 'profs', code: 'cens111' }).profs.filter(x => x.name === 'M. Sanscode')[0].sansCode, true);
  assert.match(call(gas, { action: 'saveProf', code: 'admin999', name: 'M. Autre', role: 'prof', classes: [] }).error, /code provisoire/);
  // surveillant : justification, pas la gestion des professeurs
  assert.ok(call(gas, { action: 'justify', code: 'surv222', classe: '2BACL-1', n: 1, from: '2026-12-14', to: '2026-12-14', motif: 'Certificat médical' }).ok);
  assert.match(call(gas, { action: 'profs', code: 'surv222' }).error, /direction/);
  assert.match(call(gas, { action: 'saveEdt', code: 'surv222', jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-1', prof: 'M. Test' }).error, /direction/);
  assert.ok(call(gas, { action: 'dashboard', code: 'surv222', date: '2026-12-14' }).ok);
  // le directeur attribue les rôles
  const r = call(gas, { action: 'saveProf', code: 'admin999', name: 'Mme Nouvelle', role: 'surveillant', profCode: 'nouv-2027-x' });
  assert.ok(r.ok, r.error);
  assert.strictEqual(pr.data[r.row - 1][4], 'surveillant');
});

test('rapport de comportement : envoi par le prof, suivi par le surveillant', () => {
  const base = { action: 'saveRapport', code: 'moncode-77', classe: '2BACL-1', n: 3, date: '2026-12-15', heure: '10:20',
    type: 'Téléphone', gravite: 'Moyen', description: 'Téléphone malgré deux avertissements', mesure: 'Avertissement oral', id: 'rap-000000001' };
  assert.ok(call(gas, base).ok);
  assert.ok(call(gas, base).duplicate);
  assert.match(call(gas, Object.assign({}, base, { id: 'rap-000000002', classe: '2BACL-3' })).error, /classe/i);
  assert.match(call(gas, Object.assign({}, base, { id: 'rap-000000003', gravite: '' })).error, /gravité/);
  assert.ok(call(gas, Object.assign({}, base, { id: 'rap-000000004', type: 'Positif', gravite: '', description: 'Aide ses camarades' })).ok);
  const mine = call(gas, { action: 'rapports', code: 'moncode-77' }).rapports;
  assert.strictEqual(mine.length, 2);
  assert.strictEqual(mine.filter(r => r.type === 'Positif')[0].gravite, 'Positif');
  assert.strictEqual(call(gas, { action: 'rapports', code: 'prof5678' }).rapports.length, 0);
  const all = call(gas, { action: 'rapports', code: 'surv222', classe: '2BACL-1' }).rapports;
  assert.strictEqual(all.length, 2);
  assert.match(call(gas, { action: 'traiterRapport', code: 'moncode-77', id: 'rap-000000001', statut: 'Traité' }).error, /direction/);
  assert.ok(call(gas, { action: 'traiterRapport', code: 'surv222', id: 'rap-000000001', statut: 'Traité', suivi: 'Parents informés' }).ok);
  const r1 = call(gas, { action: 'rapports', code: 'admin999', n: 3, classe: '2BACL-1' }).rapports.filter(r => r.id === 'rap-000000001')[0];
  assert.strictEqual(r1.statut, 'Traité');
  assert.strictEqual(r1.suivi, 'Parents informés');
});

test('cahier de textes : saisi avec l\'appel, relu, taux par prof pour le censeur', () => {
  const sub = (id, cahier) => call(gas, { action: 'submit', code: 'moncode-77', id, date: '2026-12-16', seance: '11:00-12:00',
    classe: '2BACL-2', records: [], cahier });
  assert.ok(sub('cah-00000001', 'Ch. 3 : les fonctions').ok);
  assert.ok(sub('cah-00000002', 'Ch. 3 : les fonctions (suite)').ok);
  const ses = call(gas, { action: 'session', code: 'moncode-77', date: '2026-12-16', seance: '11:00-12:00', classe: '2BACL-2' });
  assert.strictEqual(ses.cahier, 'Ch. 3 : les fonctions (suite)');
  assert.strictEqual(gas.ss.getSheetByName('Cahier de textes').data.length, 2); // remplacé, pas dupliqué
  assert.match(call(gas, { action: 'cahier', code: 'surv222', from: '2026-12-01', to: '2026-12-31' }).error, /direction/);
  const c = call(gas, { action: 'cahier', code: 'cens111', from: '2026-12-16', to: '2026-12-16' });
  assert.strictEqual(c.entries.length, 1);
  const t = c.profs.filter(p => p.name === 'M. Test')[0];
  assert.ok(t.appels >= 1 && t.remplis === 1);
});

test('cahier de textes : visa du censeur (visé / non visé), remarque, séances non remplies', () => {
  const q = { date: '2026-12-16', seance: '11:00-12:00', classe: '2BACL-2' };
  assert.match(call(gas, Object.assign({ action: 'viserCahier', code: 'moncode-77' }, q)).error, /direction/);
  const v = call(gas, Object.assign({ action: 'viserCahier', code: 'cens111', remarque: 'Bien, préciser les exercices' }, q));
  assert.ok(v.ok && v.n === 1 && v.vise);
  const ses = call(gas, Object.assign({ action: 'session', code: 'moncode-77' }, q));
  assert.ok(ses.cahierVisa.vise && ses.cahierVisa.remarque === 'Bien, préciser les exercices');
  let c = call(gas, { action: 'cahier', code: 'cens111', from: '2026-12-16', to: '2026-12-16' });
  assert.ok(c.entries[0].vise && c.entries[0].visePar);
  assert.strictEqual(c.profs.filter(p => p.name === 'M. Test')[0].vises, 1);
  assert.ok(Array.isArray(c.missing));
  // même texte renvoyé : le visa reste ; texte modifié : à reviser
  call(gas, { action: 'submit', code: 'moncode-77', id: 'cah-00000003', records: [], cahier: 'Ch. 3 : les fonctions (suite)', ...q });
  assert.ok(call(gas, Object.assign({ action: 'session', code: 'moncode-77' }, q)).cahierVisa.vise);
  call(gas, { action: 'submit', code: 'moncode-77', id: 'cah-00000004', records: [], cahier: 'Ch. 4', ...q });
  c = call(gas, { action: 'cahier', code: 'cens111', from: '2026-12-16', to: '2026-12-16' });
  assert.ok(!c.entries[0].vise);
  const nv = call(gas, { action: 'viserCahier', code: 'cens111', vise: false, items: [q] });
  assert.ok(nv.ok && nv.vise === false);
});

test('seuls les professeurs font l\'appel', () => {
  ['admin999', 'cens111', 'surv222'].forEach(code => {
    const r = call(gas, { action: 'submit', code, id: 'staff-' + code, date: '2026-12-16', seance: '08:00-09:00', classe: '2BACL-1', records: [] });
    assert.match(r.error, /Seuls les professeurs/);
  });
});

test('bilan du jour (directeur) : appels, cahier, visa, entrées, export Sheets', () => {
  assert.match(call(gas, { action: 'bilan', code: 'cens111', date: '2026-12-16' }).error, /direction/);
  call(gas, { action: 'viserCahier', code: 'cens111', items: [{ date: '2026-12-16', seance: '11:00-12:00', classe: '2BACL-2' }] });
  const vis = gas.ss.getSheetByName('Cahier de textes').data.filter(r => String(r[7]).indexOf('Visé') === 0);
  assert.ok(vis.length && /مؤشَّر عليه/.test(vis[0][7]));
  const b = call(gas, { action: 'bilan', code: 'admin999', date: '2026-12-16' });
  assert.ok(b.ok, b.error);
  assert.deepStrictEqual(b.tables.map(t => t.key), ['profs', 'eleves', 'entrees', 'billets', 'convocations', 'rapports', 'visas']);
  assert.ok(b.summary.appels >= 1 && b.summary.cahiersVises === 1);
  const row = b.tables[0].rows.filter(r => r[1] === '2BACL-2' && r[0] === '11:00-12:00')[0];
  assert.ok(row && /مؤشَّر/.test(row[10]));
  const sh = call(gas, { action: 'bilanSheet', code: 'admin999', date: '2026-12-16' });
  assert.ok(sh.ok && sh.sheet === 'Bilan 2026-12-16', sh.error);
});

test('retard à l\'entrée : enregistré par le surveillant, pré-coché dans l\'appel', () => {
  assert.match(call(gas, { action: 'retardEntree', code: 'cens111', classe: '2BACL-1', n: 5, date: '2026-12-17', heure: '08:12' }).error, /direction/);
  const r = call(gas, { action: 'retardEntree', code: 'surv222', classe: '2BACL-1', n: 5, date: '2026-12-17', heure: '08:12', motif: 'Bus' });
  assert.ok(r.ok, r.error);
  call(gas, { action: 'retardEntree', code: 'surv222', classe: '2BACL-1', n: 6, date: '2026-12-17', heure: '09:40' });
  const s = call(gas, { action: 'session', code: 'moncode-77', date: '2026-12-17', seance: '08:00-09:00', classe: '2BACL-1' });
  assert.deepStrictEqual(s.entree, [5]);
  assert.strictEqual(call(gas, { action: 'entrees', code: 'surv222', date: '2026-12-17' }).entrees.length, 2);
  assert.ok(call(gas, { action: 'deleteEntree', code: 'surv222', id: r.entree.id }).ok);
  assert.strictEqual(call(gas, { action: 'entrees', code: 'surv222', date: '2026-12-17' }).entrees.length, 1);
});

test('convocations des parents et fiche élève', () => {
  assert.match(call(gas, { action: 'saveConvocation', code: 'moncode-77', classe: '2BACL-1', n: 3, motif: 'x' }).error, /direction/);
  const c = call(gas, { action: 'saveConvocation', code: 'surv222', classe: '2BACL-1', n: 3, motif: 'Comportement',
    detail: 'Téléphone en classe', dateRdv: '2026-12-21', heureRdv: '10:00' });
  assert.ok(c.ok, c.error);
  assert.ok(call(gas, { action: 'saveConvocation', code: 'surv222', id: c.id, motif: 'Comportement', statut: 'Venu', note: 'Père venu' }).ok);
  const l = call(gas, { action: 'convocations', code: 'admin999' }).convocations;
  assert.strictEqual(l[0].statut, 'Venu');
  assert.strictEqual(l[0].note, 'Père venu');
  const f = call(gas, { action: 'fiche', code: 'surv222', classe: '2BACL-1', n: 3 });
  assert.strictEqual(f.rapports.length, 2);
  assert.strictEqual(f.convocations.length, 1);
  assert.match(call(gas, { action: 'fiche', code: 'moncode-77', classe: '2BACL-1', n: 3 }).error, /direction/);
});

test('billets digitaux : la surveillance envoie, le professeur reçoit dans l\'appel', () => {
  const T = gas.today ? gas.today() : null;
  assert.match(call(gas, { action: 'billetDigital', code: 'moncode-77', classe: '2BACL-2', n: 3 }).error, /direction/);
  const b = call(gas, { action: 'billetDigital', code: 'surv222', classe: '2BACL-2', n: 3, type: 'Absence',
    periode: 'Absent le 15/12/2026 (2 h)', motif: 'Certificat médical', heure: '08:05' });
  assert.ok(b.ok, b.error);
  const date = b.billet.date;
  const ses = call(gas, { action: 'session', code: 'moncode-77', date, seance: '08:00-09:00', classe: '2BACL-2' });
  const mine = ses.billets.filter(x => x.id === b.billet.id)[0];
  assert.ok(mine && mine.type === 'Absence' && mine.motif === 'Certificat médical' && !mine.recuPar);
  const r = call(gas, { action: 'recuBillet', code: 'moncode-77', id: b.billet.id });
  assert.ok(r.ok && r.recuPar === 'M. Test', JSON.stringify(r));
  const again = call(gas, { action: 'recuBillet', code: 'moncode-77', id: b.billet.id });
  assert.strictEqual(again.recuLe, r.recuLe); // pas écrasé
  // retard à l'entrée => billet d'entrée automatique, supprimé avec le retard
  const e = call(gas, { action: 'retardEntree', code: 'surv222', classe: '2BACL-2', n: 4, date, heure: '08:20', motif: 'Bus' });
  let ses2 = call(gas, { action: 'session', code: 'moncode-77', date, seance: '08:00-09:00', classe: '2BACL-2' });
  assert.ok(ses2.billets.some(x => x.id === e.entree.id && x.type === 'Retard' && /08:20/.test(x.periode)));
  call(gas, { action: 'deleteEntree', code: 'surv222', id: e.entree.id });
  ses2 = call(gas, { action: 'session', code: 'moncode-77', date, seance: '08:00-09:00', classe: '2BACL-2' });
  assert.ok(!ses2.billets.some(x => x.id === e.entree.id));
  const bil = call(gas, { action: 'bilan', code: 'admin999', date });
  assert.ok(bil.summary.billets >= 1 && bil.summary.billetsRecus >= 1);
});

test('billet : matière enregistrée, billet papier seul sans billet digital', () => {
  const date = call(gas, { action: 'billetDigital', code: 'surv222', classe: '2BACL-1', n: 1, type: 'Retard', matiere: 'Philosophie' }).billet.date;
  const p = call(gas, { action: 'retardEntree', code: 'surv222', classe: '2BACL-1', n: 6, date, heure: '10:11', matiere: 'Philosophie', digital: false });
  assert.ok(p.ok && p.entree.matiere === 'Philosophie' && p.entree.digital === false);
  const ses = call(gas, { action: 'session', code: 'surv222', date, seance: '10:00-11:00', classe: '2BACL-1' });
  assert.ok(!ses.billets.some(b => b.id === p.entree.id));
  assert.ok(ses.billets.some(b => b.matiere === 'Philosophie'));
  const e = call(gas, { action: 'entrees', code: 'surv222', date }).entrees.filter(x => x.id === p.entree.id)[0];
  assert.strictEqual(e.matiere, 'Philosophie');
  assert.match(call(gas, { action: 'retardEntree', code: 'surv222', classe: '2BACL-1', n: 6, date: '2099-01-01' }).error, /futur/);
});

test('import : listes d\'élèves (Massar) et emploi du temps', () => {
  assert.match(call(gas, { action: 'importEleves', code: 'cens111', classes: [] }).error, /direction/);
  const r = call(gas, { action: 'importEleves', code: 'admin999', classes: [
    { classe: 'TCS-9', students: [{ n: 1, name: 'Amrani  Sara', massar: 'r130000001', ar: 'سارة  العمراني' }, { n: 2, name: 'Bennani Ali', massar: 'R130000002' }] }] });
  assert.ok(r.ok && r.eleves === 2 && r.nouvelles[0] === 'TCS-9', JSON.stringify(r));
  const el = gas.ss.getSheetByName('Élèves').data.filter(x => x[0] === 'TCS-9');
  assert.deepStrictEqual(el[0].slice(0, 5), ['TCS-9', '1', 'Amrani Sara', 'R130000001', 'سارة العمراني']);
  assert.strictEqual(gas.ss.getSheetByName('Élèves').data[0][4], 'Nom (arabe)');
  const tcs = call(gas, { action: 'login', code: 'admin999' }).classes.filter(c => c.name === 'TCS-9')[0].students;
  assert.strictEqual(tcs[0].ar, 'سارة العمراني');
  assert.strictEqual(tcs[1].ar, undefined);
  // réimport : remplace la classe, ne touche pas aux autres
  const before = gas.ss.getSheetByName('Élèves').data.filter(x => x[0] === '2BACL-1').length;
  call(gas, { action: 'importEleves', code: 'admin999', classes: [{ classe: 'TCS-9', students: [{ n: 1, name: 'Amrani Sara', massar: '' }] }] });
  assert.strictEqual(gas.ss.getSheetByName('Élèves').data.filter(x => x[0] === 'TCS-9').length, 1);
  assert.strictEqual(gas.ss.getSheetByName('Élèves').data.filter(x => x[0] === '2BACL-1').length, before);
  assert.match(call(gas, { action: 'importEleves', code: 'admin999', classes: [{ classe: 'X1', students: [{ n: 1, name: 'A' }, { n: 1, name: 'B' }] }] }).error, /deux fois/);
  // horaire : vérification puis import
  const rows = [{ jour: 'Lundi', seance: '08:00-09:00', classe: 'TCS-9', prof: 'm. test', salle: 'S1' },
                { jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-1', prof: 'M. Test' },
                { jour: 'Lunday', seance: '08:00-09:00', classe: 'TCS-9', prof: 'M. Test' }];
  const chk = call(gas, { action: 'importEdt', code: 'cens111', rows, check: true, mode: 'ajouter' });
  assert.ok(chk.ok && chk.nbErrors >= 2, JSON.stringify(chk));
  const imp = call(gas, { action: 'importEdt', code: 'cens111', rows: rows.slice(0, 1), mode: 'ajouter' });
  assert.ok(imp.ok && imp.imported === 1, JSON.stringify(imp));
  assert.match(call(gas, { action: 'importEdt', code: 'surv222', rows }).error, /direction/);
});

test('notes CC1 / CC2 : le prof remet, la surveillance suit', () => {
  const q = { classe: '2BACL-2', semestre: 'S1' };
  assert.match(call(gas, Object.assign({ action: 'saveNotes', code: 'surv222', notes: [] }, q)).error, /professeurs/);
  assert.match(call(gas, Object.assign({ action: 'saveNotes', code: 'moncode-77', notes: [{ n: 1, cc1: '25' }] }, q)).error, /invalide/);
  const s1 = call(gas, Object.assign({ action: 'saveNotes', code: 'moncode-77', 
    notes: [{ n: 1, cc1: '12,5', cc2: '14' }, { n: 2, cc1: '9' }, { n: 3 }] }, q));
  assert.ok(s1.ok && s1.saved === 2, JSON.stringify(s1));
  const s2 = call(gas, Object.assign({ action: 'saveNotes', code: 'moncode-77', 
    notes: [{ n: 1, cc1: '13', cc2: '14' }, { n: 2, cc1: '9', cc2: '10' }] }, q));
  assert.ok(s2.ok);
  const mine = call(gas, Object.assign({ action: 'notesClasse', code: 'moncode-77' }, q));
  assert.strictEqual(mine.notes.length, 2); // remplacé, pas dupliqué
  assert.strictEqual(mine.notes.filter(x => x.n === 1)[0].cc1, '13');
  const suivi = call(gas, { action: 'notesSuivi', code: 'surv222', semestre: 'S1', withNotes: true });
  const c = suivi.classes.filter(x => x.classe === '2BACL-2')[0];
  const m = c.matieres.filter(x => x.matiere === 'Français')[0];
  assert.ok(m && m.cc1 === 2 && m.cc2 === 2, JSON.stringify(c));
  assert.ok(suivi.notes.length >= 2);
});

test('effacer la liste d\'une classe (directeur, confirmation par le nom)', () => {
  const g = createGas();
  seed(g);
  assert.match(call(g, { action: 'effacerClasse', code: 'admin999', classe: '2BACL-3' }).error, /Confirmation/);
  const r = call(g, { action: 'effacerClasse', code: 'admin999', classe: '2BACL-3', confirm: '2BACL-3' });
  assert.ok(r.ok && r.eleves > 0, JSON.stringify(r));
  const cl = call(g, { action: 'login', code: 'admin999' }).classes.map(c => c.name);
  assert.ok(cl.indexOf('2BACL-1') >= 0 && !call(g, { action: 'login', code: 'admin999' }).classes.some(c => c.name === '2BACL-3' && c.students.length));
});

test('sauvegarde : copie de la feuille, chaque dimanche, 8 copies gardées (directeur seul)', () => {
  const g = createGas();
  seed(g);
  assert.match(call(g, { action: 'sauvegarde', code: 'prof1234' }).error, /direction/);
  let r = call(g, { action: 'sauvegarde', code: 'admin999' });
  assert.ok(r.ok && !r.actif && !r.derniere, JSON.stringify(r));
  r = call(g, { action: 'sauvegarde', code: 'admin999', activer: true });
  assert.ok(r.actif && r.derniere && r.faite && r.dossier, JSON.stringify(r));
  r = call(g, { action: 'sauvegarde', code: 'admin999', activer: true });   // pas de déclencheur en double
  assert.strictEqual(g.ctx.ScriptApp.getProjectTriggers().length, 1);
  const files = g.ctx.DriveApp.__files;
  let k = 0;
  Object.values(files).forEach(f => { f.name = 'Hodor – Sauvegarde 2026-01-0' + (k++) + ' 20-00'; });
  for (let i = 0; i < 9; i++) g.ctx.sauvegardeHebdo();
  assert.strictEqual(Object.values(files).filter(f => !f.trashed).length, 8);
});

test('copie du semestre : nouveau fichier, rien effacé', () => {
  assert.match(call(gas, { action: 'copieSemestre', code: 'cens111', semestre: 'S1', du: '2026-09-01', au: '2027-01-31' }).error, /direction/);
  assert.match(call(gas, { action: 'copieSemestre', code: 'admin999', semestre: 'S1', du: '2027-01-31', au: '2026-09-01' }).error, /après/);
  const n0 = gas.ss.getSheetByName('Absences').data.length;
  const r = call(gas, { action: 'copieSemestre', code: 'admin999', semestre: 'S1', du: '2026-09-01', au: '2027-01-31' });
  assert.ok(r.ok && r.total > 0 && r.counts.Absences > 0, JSON.stringify(r));
  assert.strictEqual(gas.ss.getSheetByName('Absences').data.length, n0);
});

test('archiver l\'année : les lignes anciennes partent dans un autre fichier', () => {
  assert.match(call(gas, { action: 'archiver', code: 'cens111', avant: '2026-12-10', confirm: 'ARCHIVER' }).error, /direction/);
  assert.match(call(gas, { action: 'archiver', code: 'admin999', avant: '2026-12-10' }).error, /Confirmation/);
  const n0 = gas.ss.getSheetByName('Absences').data.length;
  const r = call(gas, { action: 'archiver', code: 'admin999', avant: '2026-12-10', confirm: 'ARCHIVER' });
  assert.ok(r.ok && r.total > 0 && r.counts.Absences > 0, JSON.stringify(r));
  const left = gas.ss.getSheetByName('Absences').data.filter(x => x[0] !== '' && x[0] != null);
  const bad = left.filter(x => !(x[0] instanceof Date) && String(x[0]) < '2026-12-10');
  assert.ok(left.length < n0 && !bad.length, 'reste ' + JSON.stringify(bad.slice(0, 3)));
});

test('avis internes : par destinataire et période', () => {
  assert.match(call(gas, { action: 'saveAvis', code: 'surv222', message: 'x' }).error, /direction/);
  const today = call(gas, { action: 'login', code: 'admin999' }).today;
  assert.ok(call(gas, { action: 'saveAvis', code: 'cens111', message: 'Conseil de classe lundi 14h', pour: 'Professeurs', date: today }).ok);
  assert.ok(call(gas, { action: 'saveAvis', code: 'admin999', message: 'Réunion administration', pour: 'Administration', date: today }).ok);
  assert.ok(call(gas, { action: 'saveAvis', code: 'admin999', message: 'Ancien', pour: 'Tous', date: '2026-01-01', jusqua: '2026-01-02' }).ok);
  assert.deepStrictEqual(call(gas, { action: 'login', code: 'moncode-77' }).avis.map(a => a.message), ['Conseil de classe lundi 14h']);
  assert.deepStrictEqual(call(gas, { action: 'login', code: 'surv222' }).avis.map(a => a.message), ['Réunion administration']);
  const all = call(gas, { action: 'avis', code: 'cens111' }).avis;
  assert.strictEqual(all.length, 3);
  assert.ok(call(gas, { action: 'deleteAvis', code: 'cens111', id: all[0].id }).ok);
  assert.strictEqual(call(gas, { action: 'avis', code: 'cens111' }).avis.length, 2);
});

test('les classes de l\'emploi du temps sont données au professeur', () => {
  const g = createGas();
  seed(g);
  assert.deepStrictEqual(call(g, { action: 'login', code: 'prof5678' }).classes.map(c => c.name), ['2BACL-3']);
  assert.ok(call(g, { action: 'importEdt', code: 'admin999', mode: 'remplacer',
    rows: [{ jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-1', prof: 'mme essai', salle: 'Salle 4' }] }).ok);
  assert.deepStrictEqual(call(g, { action: 'login', code: 'prof5678' }).classes.map(c => c.name).sort(), ['2BACL-1', '2BACL-3']);
  assert.ok(call(g, { action: 'submit', code: 'prof5678', id: 'id-edt-000001', date: '2026-12-14', seance: '08:00-09:00',
    classe: '2BACL-1', records: [] }).ok);
  const p = call(g, { action: 'profs', code: 'admin999' }).profs.filter(x => x.name === 'Mme Essai')[0];
  assert.deepStrictEqual(p.edtClasses, ['2BACL-1']);
});

test('avis : types, message personnel, accusés de lecture ; suivi de l\'équipe', () => {
  const g = createGas();
  seed(g);
  const today = call(g, { action: 'login', code: 'admin999' }).today;
  assert.ok(call(g, { action: 'saveAvis', code: 'admin999', message: 'Note 12/2026 : examens', pour: 'Professeurs', type: 'Note ministérielle', date: today }).ok);
  assert.ok(call(g, { action: 'saveAvis', code: 'admin999', message: 'Apportez le cahier', pour: 'Prof:mme essai', type: 'Rappel cahier', date: today }).ok);
  assert.match(call(g, { action: 'saveAvis', code: 'admin999', message: 'x', pour: 'Prof:Personne' }).error, /inconnu/);
  const a1 = call(g, { action: 'login', code: 'prof5678' }).avis;
  assert.deepStrictEqual(a1.map(a => a.type).sort(), ['Note ministérielle', 'Rappel cahier']);
  assert.strictEqual(a1.filter(a => a.type === 'Rappel cahier')[0].pour, 'Prof:Mme Essai');
  assert.deepStrictEqual(call(g, { action: 'login', code: 'prof1234' }).avis.map(a => a.type), ['Note ministérielle']);
  const note = a1.filter(a => a.type === 'Note ministérielle')[0];
  assert.ok(call(g, { action: 'avisLu', code: 'prof5678', id: note.id }).ok);
  assert.ok(call(g, { action: 'avisLu', code: 'prof5678', id: note.id }).ok);
  const lst = call(g, { action: 'avis', code: 'admin999' }).avis.filter(a => a.id === note.id)[0];
  assert.deepStrictEqual(lst.lus.map(l => l.prof), ['Mme Essai']);
  call(g, { action: 'saveEdt', code: 'admin999', jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-3', prof: 'Mme Essai', salle: 'Salle 7' });
  call(g, { action: 'submit', code: 'prof5678', id: 'id-eq-0000001', date: today, seance: '08:00-09:00', classe: '2BACL-3', records: [], cahier: 'Leçon 1' });
  call(g, { action: 'submit', code: 'prof5678', id: 'id-eq-0000002', date: today, seance: '09:00-10:00', classe: '2BACL-3', records: [] });
  const eq = call(g, { action: 'equipe', code: 'admin999', from: '2026-09-01', to: today });
  const e = eq.profs.filter(p => p.name === 'Mme Essai')[0];
  assert.deepStrictEqual([e.matiere, e.salles.join(), e.heures, e.appels, e.remplis, e.vises], ['Arabe', 'Salle 7', 1, 2, 1, 0]);
  assert.match(call(g, { action: 'equipe', code: 'prof5678', from: '2026-09-01', to: today }).error, /direction/);
});

test('avis : note ministérielle jointe (PDF ou photo), ouverte par les destinataires seulement', () => {
  const g = createGas();
  seed(g);
  const today = call(g, { action: 'login', code: 'admin999' }).today;
  const pdf = Buffer.from('%PDF-1.4 note').toString('base64');
  assert.match(call(g, { action: 'saveAvis', code: 'admin999', message: 'x', pour: 'Professeurs', fichier: { type: 'text/html', name: 'a.html', data: pdf } }).error, /PDF ou photo/);
  assert.ok(call(g, { action: 'saveAvis', code: 'admin999', message: 'Note 45/26 : examens normalisés', pour: 'Professeurs',
    type: 'Note ministérielle', date: today, fichier: { type: 'application/pdf', name: 'Note 45-26.pdf', data: pdf } }).ok);
  assert.ok(call(g, { action: 'saveAvis', code: 'admin999', message: 'Réunion', pour: 'Prof:M. Test', date: today,
    fichier: { type: 'image/jpeg', name: 'photo.jpg', data: pdf } }).ok);
  const av = call(g, { action: 'login', code: 'prof5678' }).avis;
  const note = av.filter(a => a.type === 'Note ministérielle')[0];
  assert.strictEqual(note.fichier, 'Note 45-26.pdf');
  assert.strictEqual(note.fid, undefined);
  const f = call(g, { action: 'avisFichier', code: 'prof5678', id: note.id });
  assert.strictEqual(f.type, 'application/pdf');
  assert.strictEqual(Buffer.from(f.data, 'base64').toString(), '%PDF-1.4 note');
  const perso = call(g, { action: 'avis', code: 'admin999' }).avis.filter(a => a.pour === 'Prof:M. Test')[0];
  assert.strictEqual(perso.fichier, 'photo.jpg');
  assert.match(call(g, { action: 'avisFichier', code: 'prof5678', id: perso.id }).error, /destinée/);
  assert.ok(call(g, { action: 'avisFichier', code: 'prof1234', id: perso.id }).ok);
  const fid = g.ss.getSheetByName('Avis').data.filter(r => r[0] === note.id)[0][8];
  assert.ok(call(g, { action: 'deleteAvis', code: 'admin999', id: note.id }).ok);
  assert.strictEqual(g.ctx.DriveApp.__files[fid].trashed, true);
});

test('deux surveillants généraux : secteur de classes attribué par le directeur', () => {
  const g = createGas();
  seed(g);
  assert.ok(call(g, { action: 'saveProf', code: 'admin999', name: 'Surveillant Un', role: 'surveillant', classes: ['2BACL-1', '2BACL-2'], profCode: 'surv1-2027' }).ok);
  assert.ok(call(g, { action: 'saveProf', code: 'admin999', name: 'Surveillant Deux', role: 'surveillant', classes: ['2BACL-3'], profCode: 'surv2-2027' }).ok);
  assert.ok(call(g, { action: 'saveProf', code: 'admin999', name: 'Surveillant Trois', role: 'surveillant', classes: [], profCode: 'surv3-2027' }).ok);
  const s1 = call(g, { action: 'login', code: 'surv1-2027' }), s2 = call(g, { action: 'login', code: 'surv2-2027' });
  assert.deepStrictEqual(s1.prof.secteur, ['2BACL-1', '2BACL-2']);
  assert.deepStrictEqual(s2.prof.secteur, ['2BACL-3']);
  assert.deepStrictEqual(call(g, { action: 'login', code: 'surv3-2027' }).prof.secteur, []);
  // chacun ne reçoit que son secteur ; sans secteur : tout le lycée
  assert.deepStrictEqual(s1.classes.map(c => c.name), ['2BACL-1', '2BACL-2']);
  assert.deepStrictEqual(s2.classes.map(c => c.name), ['2BACL-3']);
  assert.ok(call(g, { action: 'login', code: 'surv3-2027' }).classes.length >= 3);
  assert.match(call(g, { action: 'retardEntree', code: 'surv2-2027', classe: '2BACL-1', n: 1 }).error, /secteur/);
  const lst = call(g, { action: 'profs', code: 'admin999' }).profs.filter(p => p.name === 'Surveillant Deux')[0];
  assert.deepStrictEqual(lst.classes, ['2BACL-3']);
  assert.deepStrictEqual(call(g, { action: 'login', code: 'admin999' }).prof.secteur, []);
});

test('import de la liste des professeurs : codes provisoires initiale + nom @ 01, 02…', () => {
  const g = createGas();
  seed(g);
  const r = call(g, { action: 'importProfs', code: 'admin999', profs: [
    { nom: 'Benali', prenom: 'Mohamed', matiere: 'Mathématiques', classes: '2BACL-1, 2BACL-2' },
    { nom: 'El Idrissi', prenom: 'Salma', matiere: 'Français', classes: '2BACL-3; 9ZZ-9' },
    { nom: 'Test', prenom: 'M.', matiere: 'x' },
    { nom: 'Amrani', prenom: 'Karim', role: 'Surveillant général', classes: '2BACL-1' },
    { nom: 'Bennis', prenom: 'Fatima', role: 'Directeur' }
  ] });
  assert.ok(r.ok, r.error);
  assert.deepStrictEqual(r.ajoutes.map(p => [p.name, p.code, p.role]), [
    ['Mohamed Benali', 'mbenali@01', 'prof'], ['Salma El Idrissi', 'selidrissi@02', 'prof'],
    ['Karim Amrani', 'kamrani@03', 'surveillant'], ['Fatima Bennis', 'fbennis@04', 'prof']]);
  assert.deepStrictEqual(r.ignores, ['M. Test']); // déjà dans Hodor
  assert.deepStrictEqual(r.ajoutes[0].classes, ['2BACL-1', '2BACL-2']);
  assert.match(r.alertes.join(), /9ZZ-9/);
  const l = call(g, { action: 'login', code: 'mbenali@01' });
  assert.strictEqual(l.prof.mustChange, true);
  assert.deepStrictEqual(l.classes.map(c => c.name), ['2BACL-1', '2BACL-2']);
  assert.deepStrictEqual(call(g, { action: 'login', code: 'kamrani@03' }).prof.secteur, ['2BACL-1']);
  // déjà présents : ignorés ; code jamais en double
  const r2 = call(g, { action: 'importProfs', code: 'admin999', profs: [{ nom: 'Benali', prenom: 'Mohamed' }, { nom: 'Benali', prenom: 'Meryem' }] });
  assert.deepStrictEqual(r2.ignores, ['Mohamed Benali']);
  assert.strictEqual(r2.ajoutes[0].code, 'mbenali@02');
  assert.match(call(g, { action: 'importProfs', code: 'prof1234', profs: [{ nom: 'X' }] }).error, /direction/i);
});

test('contrôle du jour : tâches des professeurs, de la surveillance, du censeur et de la direction', () => {
  const g = createGas();
  seed(g);
  const D = '2026-12-14'; // lundi passé : tous les cours sont terminés
  g.ss.getSheetByName('Professeurs').data.push(['surv222', 'Mme Surv', '', '*', 'Surveillant général', 'Oui']);
  call(g, { action: 'saveEdt', code: 'admin999', jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-3', prof: 'Mme Essai', salle: 'Salle 7' });
  call(g, { action: 'saveEdt', code: 'admin999', jour: 'Lundi', seance: '09:00-10:00', classe: '2BACL-1', prof: 'M. Test' });
  call(g, { action: 'saveEdt', code: 'admin999', jour: 'Lundi', seance: '10:00-11:00', classe: '2BACL-2', prof: 'M. Test' });
  call(g, { action: 'submit', code: 'prof5678', id: 'id-ct-0000001', date: D, seance: '08:00-09:00', classe: '2BACL-3',
    records: [{ n: 1, statut: 'Absent' }], cahier: 'Leçon 3' });
  call(g, { action: 'saveConge', code: 'admin999', prof: 'M. Test', du: D, au: D, motif: 'Formation', remplacant: 'Mme Essai' });
  assert.ok(call(g, { action: 'retardEntree', code: 'surv222', classe: '2BACL-1', n: 2, date: D, heure: '08:10' }).ok);
  const av = call(g, { action: 'saveAvis', code: 'admin999', message: 'Note interne : réunion', pour: 'Professeurs', type: 'Note interne', date: D });
  assert.ok(av.ok);
  const r = call(g, { action: 'controle', code: 'admin999', date: D });
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepStrictEqual([r.profs.prevus, r.profs.faits, r.profs.cahiers, r.profs.manquants.length], [3, 1, 1, 2]);
  assert.strictEqual(r.profs.manquants[0].conge.remplacant, 'Mme Essai');
  assert.strictEqual(r.profs.liste[0].prof, 'M. Test');
  assert.deepStrictEqual([r.surveillance.entrees, r.surveillance.absents], [1, 1]);
  assert.strictEqual(r.censeur.absents[0].prof, 'M. Test');
  const a = r.direction.actifs.filter(x => x.type === 'Note interne')[0];
  assert.ok(a.cible >= 2 && a.lus === 0 && a.nonLus.indexOf('Mme Essai') >= 0);
  assert.match(call(g, { action: 'controle', code: 'surv222', date: D }).error, /direction/);
  assert.match(call(g, { action: 'controle', code: 'prof1234', date: D }).error, /direction/);
});

test('inscription d\'un élève et autorisation de départ : réservées au directeur', () => {
  const g = createGas();
  seed(g);
  g.ss.getSheetByName('Professeurs').data.push(['surv222', 'Mme Surv', '', '*', 'Surveillant général', 'Oui']);
  const before = call(g, { action: 'login', code: 'prof1234' }).classes.filter(c => c.name === '2BACL-1')[0].students;
  const max = Math.max(...before.map(s => s.n));
  assert.match(call(g, { action: 'inscrire', code: 'surv222', classe: '2BACL-1', name: 'Nouvel Eleve' }).error, /direction/);
  const r = call(g, { action: 'inscrire', code: 'admin999', classe: '2BACL-1', name: 'Nouvel  Eleve', massar: 'k123456789', etab: 'Collège X' });
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.n, max + 1);
  assert.match(call(g, { action: 'inscrire', code: 'admin999', classe: '2BACL-2', name: 'Autre', massar: 'K123456789' }).error, /déjà inscrit/);
  assert.match(call(g, { action: 'inscrire', code: 'admin999', classe: 'XX', name: 'Autre Eleve' }).error, /inconnue/);
  let st = call(g, { action: 'login', code: 'prof1234' }).classes.filter(c => c.name === '2BACL-1')[0].students;
  assert.strictEqual(st[st.length - 1].name, 'Nouvel Eleve');
  // départ : demandé par la surveillance, validé par le directeur
  assert.match(call(g, { action: 'demandeDepart', code: 'surv222', classe: '2BACL-1', n: 2, type: 'Abandon', motif: 'x' }).error, /direction/);
  assert.match(call(g, { action: 'demandeDepart', code: 'admin999', classe: '2BACL-1', n: 2, type: 'Transfert', motif: 'Déménagement' }).error, /accueil/);
  const d = call(g, { action: 'demandeDepart', code: 'admin999', classe: '2BACL-1', n: 2, type: 'Transfert', motif: 'Déménagement', etab: 'Lycée Y', demandePar: 'Le père' });
  assert.ok(d.ok, JSON.stringify(d));
  assert.match(call(g, { action: 'demandeDepart', code: 'admin999', classe: '2BACL-1', n: 2, type: 'Abandon', motif: 'x' }).error, /déjà en attente/);
  assert.match(call(g, { action: 'deciderDepart', code: 'surv222', id: d.id, statut: 'Validé' }).error, /direction/);
  assert.ok(call(g, { action: 'deciderDepart', code: 'admin999', id: d.id, statut: 'Validé' }).ok);
  st = call(g, { action: 'login', code: 'prof1234' }).classes.filter(c => c.name === '2BACL-1')[0].students;
  assert.ok(!st.some(s => s.n === 2), 'élève parti retiré de la liste');
  assert.match(call(g, { action: 'submit', code: 'prof1234', id: 'id-dep-000001', date: '2026-12-15', seance: '08:00-09:00', classe: '2BACL-1',
    records: [{ n: 2, statut: 'Absent' }] }).error, /introuvable/);
  assert.match(call(g, { action: 'mouvements', code: 'surv222' }).error, /direction/);
  const mv = call(g, { action: 'mouvements', code: 'admin999' }).mouvements;
  assert.deepStrictEqual(mv.map(m => m.type + ':' + m.statut).sort(), ['Inscription:Validé', 'Transfert:Validé']);
  assert.match(call(g, { action: 'mouvements', code: 'prof1234' }).error, /direction/);
  assert.ok(call(g, { action: 'deciderDepart', code: 'admin999', id: d.id, statut: 'Annulé' }).ok);
  st = call(g, { action: 'login', code: 'prof1234' }).classes.filter(c => c.name === '2BACL-1')[0].students;
  assert.ok(st.some(s => s.n === 2), 'annulation : remis dans la liste');
});

test('professeur muté / nouveau : cours repris par un remplaçant ou en poste vacant, arrivée', () => {
  const g = createGas();
  seed(g);
  g.ss.getSheetByName('Professeurs').data.push(['cens111', 'M. Censeur', '', '*', 'Censeur', 'Oui']);
  call(g, { action: 'saveEdt', code: 'admin999', jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-3', prof: 'Mme Essai', salle: 'Salle 7' });
  call(g, { action: 'saveEdt', code: 'admin999', jour: 'Mardi', seance: '09:00-10:00', classe: '2BACL-1', prof: 'Mme Essai' });
  const P = () => call(g, { action: 'profs', code: 'admin999' });
  const essai = P().profs.filter(x => x.name === 'Mme Essai')[0];
  assert.strictEqual(essai.cours, 2);
  assert.match(call(g, { action: 'departProf', code: 'prof1234', row: essai.row, origName: essai.name, type: 'Mutation' }).error, /direction/);
  assert.match(call(g, { action: 'departProf', code: 'admin999', row: essai.row, origName: essai.name, type: 'X' }).error, /invalide/);
  // mutation sans remplaçant : poste vacant
  const r = call(g, { action: 'departProf', code: 'cens111', row: essai.row, origName: essai.name, type: 'Mutation', date: '2026-12-15', etab: 'Lycée Z' });
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepStrictEqual([r.cours, r.vacant], [2, 'Poste vacant · Mme Essai']);
  assert.strictEqual(call(g, { action: 'login', code: 'prof5678' }).ok, false, 'son code ne fonctionne plus');
  let l = P();
  assert.ok(!l.profs.some(x => x.name === 'Mme Essai'));
  assert.deepStrictEqual(l.vacants, [{ name: 'Poste vacant · Mme Essai', cours: 2 }]);
  assert.deepStrictEqual([l.mouvements[0].type, l.mouvements[0].etab, l.mouvements[0].remplacant], ['Mutation', 'Lycée Z', '']);
  // l'horaire d'un poste vacant reste modifiable
  const ed = call(g, { action: 'edt', code: 'admin999' });
  const vrow = (ed.edt || []).filter(e => e.jour === 'Mardi')[0];
  assert.ok(vrow && /^Poste vacant/.test(vrow.prof), JSON.stringify(ed).slice(0, 300));
  const sv = (call(g, { action: 'saveEdt', code: 'admin999', row: vrow.row, origKey: [vrow.jour, vrow.seance, vrow.classe, vrow.prof].join('|'),
    jour: 'Mardi', seance: '10:00-11:00', classe: '2BACL-1', prof: vrow.prof, salle: 'Salle 2' }));
  assert.ok(sv.ok, JSON.stringify(sv));
  // nouveau professeur qui reprend le poste vacant
  assert.match(call(g, { action: 'saveProf', code: 'admin999', name: 'm. test', role: 'prof', profCode: 'nouveau@27' }).error, /existe déjà/);
  const n = call(g, { action: 'saveProf', code: 'admin999', name: 'Mme Nouvelle', matiere: 'Arabe', role: 'prof', classes: ['2BACL-3'],
    profCode: 'nouvelle@27', etab: 'Lycée Z', date: '2026-12-16', reprend: 'Poste vacant · Mme Essai' });
  assert.ok(n.ok, JSON.stringify(n));
  assert.strictEqual(n.repris, 2);
  const lg = call(g, { action: 'login', code: 'nouvelle@27' });
  assert.deepStrictEqual(lg.classes.map(c => c.name).sort(), ['2BACL-1', '2BACL-3']);
  l = P();
  assert.deepStrictEqual(l.vacants, []);
  assert.deepStrictEqual([l.mouvements[0].type, l.mouvements[0].prof, l.mouvements[0].remplacant], ['Arrivée', 'Mme Nouvelle', 'Mme Essai']);
  // mutation avec remplaçant : les cours passent directement
  const nv = l.profs.filter(x => x.name === 'Mme Nouvelle')[0];
  const r2 = call(g, { action: 'departProf', code: 'admin999', row: nv.row, origName: nv.name, type: 'Retraite', remplacant: 'M. Test' });
  assert.ok(r2.ok && r2.cours === 2 && r2.vacant === '', JSON.stringify(r2));
  const t = call(g, { action: 'login', code: 'prof1234' }).classes.map(c => c.name).sort();
  assert.deepStrictEqual(t, ['2BACL-1', '2BACL-2', '2BACL-3']);
  assert.match(call(g, { action: 'departProf', code: 'admin999', row: P().profs.filter(x => x.self)[0].row, origName: 'Direction', type: 'Autre' }).error, /propre|professeurs/);
});

test('cahier de textes : visa daté, complet / incomplet, vu par le professeur', () => {
  const g = createGas();
  seed(g);
  const D = '2026-12-14';
  call(g, { action: 'submit', code: 'prof1234', id: 'id-ce-0000001', date: D, seance: '08:00-09:00', classe: '2BACL-1', records: [], cahier: 'Leçon 1' });
  const it = [{ date: D, seance: '08:00-09:00', classe: '2BACL-1' }];
  assert.match(call(g, { action: 'viserCahier', code: 'admin999', items: it, etat: 'Bof' }).error, /invalide/);
  assert.ok(call(g, { action: 'viserCahier', code: 'admin999', items: it, vise: false, etat: 'Incomplet', remarque: 'Ajouter les exercices' }).ok);
  let c = call(g, { action: 'cahier', code: 'admin999', from: D, to: D });
  assert.deepStrictEqual([c.entries[0].etat, c.entries[0].vise, c.profs[0].incomplets, c.profs[0].matiere], ['Incomplet', false, 1, 'Français']);
  const v = call(g, { action: 'session', code: 'prof1234', date: D, seance: '08:00-09:00', classe: '2BACL-1' });
  assert.strictEqual(v.cahierVisa.etat, 'Incomplet', JSON.stringify(v).slice(0, 200));
  assert.ok(call(g, { action: 'viserCahier', code: 'admin999', items: it, vise: true, etat: 'Complet' }).ok);
  c = call(g, { action: 'cahier', code: 'admin999', from: D, to: D }).entries[0];
  assert.deepStrictEqual([c.vise, c.etat, c.remarque], [true, 'Complet', 'Ajouter les exercices']);
  assert.ok(/^\d{4}-\d{2}-\d{2}/.test(c.viseLe));
  const le = c.viseLe;
  assert.ok(call(g, { action: 'viserCahier', code: 'admin999', items: it, vise: true, remarque: 'ok' }).ok);
  assert.strictEqual(call(g, { action: 'cahier', code: 'admin999', from: D, to: D }).entries[0].viseLe, le, 'la date du visa ne change pas');
});

test('rapport du censeur au directeur : état du cahier par professeur, lu par le directeur', () => {
  const g = createGas();
  seed(g);
  g.ss.getSheetByName('Professeurs').data.push(['cens111', 'M. Censeur', '', '*', 'Censeur', 'Oui']);
  const D = '2026-12-14';
  call(g, { action: 'submit', code: 'prof1234', id: 'id-rc-0000001', date: D, seance: '08:00-09:00', classe: '2BACL-1', records: [], cahier: 'Leçon 1' });
  call(g, { action: 'submit', code: 'prof5678', id: 'id-rc-0000002', date: D, seance: '08:00-09:00', classe: '2BACL-3', records: [], cahier: 'Leçon 2' });
  call(g, { action: 'submit', code: 'prof5678', id: 'id-rc-0000003', date: D, seance: '09:00-10:00', classe: '2BACL-3', records: [] });
  assert.match(call(g, { action: 'rapportCahier', code: 'prof1234', from: D, to: D }).error, /censeur|direction/i);
  assert.match(call(g, { action: 'rapportCahier', code: 'admin999', from: D, to: D }).error, /censeur|réservé/i);
  const r = call(g, { action: 'rapportCahier', code: 'cens111', from: D, to: D, commentaire: 'Semaine correcte', notes: { 'Mme Essai': 'Relancée' } });
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepStrictEqual([r.n, r.enRetard], [2, 1]);
  let l = call(g, { action: 'rapportsCenseur', code: 'admin999' });
  assert.strictEqual(l.nonLus, 1);
  const x = l.rapports[0];
  assert.deepStrictEqual(x.profs.map(p => [p.name, p.etat, p.nonRemplis, p.note]), [['Mme Essai', 'En retard', 1, 'Relancée'], ['M. Test', 'À jour', 0, '']]);
  assert.deepStrictEqual([x.par, x.commentaire], ['M. Censeur', 'Semaine correcte']);
  assert.match(call(g, { action: 'lireRapportCenseur', code: 'cens111', id: x.id }).error, /direction|réservé/i);
  assert.ok(call(g, { action: 'lireRapportCenseur', code: 'admin999', id: x.id }).ok);
  l = call(g, { action: 'rapportsCenseur', code: 'cens111' });
  assert.ok(l.rapports[0].lu && l.nonLus === 0);
});

test('contacts des parents : surveillance et directeur seulement, import collé, fiche et convocations', () => {
  const g = createGas();
  seed(g);
  g.ss.getSheetByName('Professeurs').data.push(['surv222', 'Mme Surv', '', '*', 'Surveillant général', 'Oui']);
  g.ss.getSheetByName('Professeurs').data.push(['cens111', 'M. Censeur', '', '*', 'Censeur', 'Oui']);
  assert.match(call(g, { action: 'contacts', code: 'prof1234', classe: '2BACL-1' }).error, /direction/);
  assert.match(call(g, { action: 'contacts', code: 'cens111', classe: '2BACL-1' }).error, /direction/);
  assert.match(call(g, { action: 'saveContact', code: 'surv222', classe: '2BACL-1', n: 3, parent: 'X', tel1: '12ab' }).error, /invalide/);
  const r = call(g, { action: 'saveContact', code: 'surv222', classe: '2BACL-1', n: 3, parent: 'Père exemple', lien: 'Père', tel1: '06 12 34 56 78' });
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.contact.tel1, '0612345678');
  // modification : pas de doublon
  assert.ok(call(g, { action: 'saveContact', code: 'admin999', classe: '2BACL-1', n: 3, parent: 'Père exemple', lien: 'Père', tel1: '0612345678', tel2: '0522000000' }).ok);
  assert.strictEqual(g.ss.getSheetByName('Contacts parents').data.length, 2);
  const st = call(g, { action: 'login', code: 'admin999' }).classes.filter(c => c.name === '2BACL-2')[0].students;
  const imp = call(g, { action: 'importContacts', code: 'surv222', rows: [
    { massar: st[0].massar, parent: 'Mère A', lien: 'Mère', tel1: '0661000001' },
    { classe: '2BACL-2', n: st[1].n, parent: 'Tuteur B', tel1: '+212 670 000 002' },
    { massar: 'ZZ999', parent: 'Inconnu', tel1: '0600000000' },
    { classe: '2BACL-2', n: st[2].n, parent: '', tel1: '' }] });
  assert.deepStrictEqual([imp.n, imp.ignores], [2, [3, 4]]);
  const l = call(g, { action: 'contacts', code: 'surv222', classe: '2BACL-2' });
  assert.strictEqual(l.avec, 2);
  assert.strictEqual(l.eleves[1].contact.tel1, '+212670000002');
  assert.strictEqual(call(g, { action: 'fiche', code: 'surv222', classe: '2BACL-1', n: 3 }).contact.tel2, '0522000000');
  assert.strictEqual(call(g, { action: 'fiche', code: 'cens111', classe: '2BACL-1', n: 3 }).contact, null, 'le censeur ne voit pas les téléphones');
  call(g, { action: 'saveConvocation', code: 'surv222', classe: '2BACL-1', n: 3, motif: 'Absences non justifiées' });
  assert.strictEqual(call(g, { action: 'convocations', code: 'surv222' }).convocations[0].contact.parent, 'Père exemple');
});

test('certificat médical : dépôt par le professeur (Drive), validation par la direction → absence au calendrier', () => {
  const g = createGas();
  seed(g);
  g.ss.getSheetByName('Professeurs').data.push(['cens111', 'M. Censeur', '', '*', 'Censeur', 'Oui']);
  const data = Buffer.from('%PDF-1.4 exemple').toString('base64');
  assert.match(call(g, { action: 'deposerCertificat', code: 'prof5678', du: '2026-12-21', au: '2026-12-23', fichier: { type: 'text/html', data } }).error, /Format/);
  assert.match(call(g, { action: 'deposerCertificat', code: 'prof5678', du: '2026-12-23', au: '2026-12-21', fichier: { type: 'application/pdf', data } }).error, /fin/);
  const d = call(g, { action: 'deposerCertificat', code: 'prof5678', du: '2026-12-21', au: '2026-12-23', motif: 'Certificat médical',
    fichier: { type: 'application/pdf', name: 'x.pdf', data } });
  assert.ok(d.ok, JSON.stringify(d));
  // le professeur voit le sien (sans lien Drive), pas ceux des autres
  let mine = call(g, { action: 'certificats', code: 'prof5678' });
  assert.deepStrictEqual([mine.certificats.length, mine.certificats[0].statut, mine.certificats[0].url], [1, 'Reçu', undefined]);
  assert.strictEqual(call(g, { action: 'certificats', code: 'prof1234' }).certificats.length, 0);
  assert.match(call(g, { action: 'certificatFichier', code: 'prof1234', id: d.id }).error, /direction/);
  const all = call(g, { action: 'certificats', code: 'cens111' });
  assert.deepStrictEqual([all.nouveaux, all.certificats[0].prof], [1, 'Mme Essai']);
  assert.ok(/drive\.google\.com/.test(all.certificats[0].url));
  const f = call(g, { action: 'certificatFichier', code: 'admin999', id: d.id });
  assert.deepStrictEqual([f.type, Buffer.from(f.data, 'base64').toString()], ['application/pdf', '%PDF-1.4 exemple']);
  assert.match(call(g, { action: 'traiterCertificat', code: 'prof5678', id: d.id, statut: 'Validé' }).error, /direction/);
  const v = call(g, { action: 'traiterCertificat', code: 'admin999', id: d.id, statut: 'Validé', remplacant: 'M. Test' });
  assert.ok(v.ok && v.conge, JSON.stringify(v));
  const cg = call(g, { action: 'calendrier', code: 'admin999' });
  const c = (cg.conges || []).filter(x => x.prof === 'Mme Essai')[0];
  assert.ok(c && c.du === '2026-12-21' && c.au === '2026-12-23' && c.remplacant === 'M. Test', JSON.stringify(cg).slice(0, 300));
  mine = call(g, { action: 'certificats', code: 'prof5678' });
  assert.deepStrictEqual([mine.certificats[0].statut, mine.certificats[0].par], ['Validé', 'Direction']);
  // second certificat sur la même période : validé sans doublon d'absence
  const d2 = call(g, { action: 'deposerCertificat', code: 'prof5678', du: '2026-12-22', au: '2026-12-22', fichier: { type: 'image/jpeg', data } });
  const v2 = call(g, { action: 'traiterCertificat', code: 'cens111', id: d2.id, statut: 'Validé' });
  assert.ok(v2.ok && !v2.conge && /déjà/.test(v2.info));
});

test('projet autonome (non lié) : setup() crée la feuille et l\'API fonctionne', () => {
  const g = createGas({ standalone: true });
  seed(g);
  assert.deepStrictEqual(g.ss.getSheets().map(s => s.name), ['Élèves', 'Professeurs', 'Motifs', 'Absences', 'Emploi du temps', 'Vacances', 'Absences profs', 'Journal']);
  const r = call(g, { action: 'login', code: 'prof1234' });
  assert.ok(r.ok);
  assert.strictEqual(r.classes.length, 2);
  const s = call(g, { action: 'submit', code: 'prof1234', id: 'id-sa-000001', date: '2026-12-15',
    seance: '08:00-09:00', classe: '2BACL-1', records: [{ n: 2, statut: 'Absent' }] });
  assert.ok(s.ok);
});

test('importEdt : par défaut, seuls les professeurs du fichier sont remplacés (réimport sans rien effacer)', () => {
  const g = createGas(); seed(g);
  const imp = (rows, extra) => call(g, Object.assign({ action: 'importEdt', code: 'admin999', rows }, extra || {}));
  let r = imp([{ jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-1', prof: 'M. Test', salle: 'S1' },
               { jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-3', prof: 'Mme Essai', salle: 'S2' }]);
  assert.strictEqual(r.imported, 2);
  // M. Test corrigé et réimporté seul : Mme Essai reste, pas de « a déjà cours »
  r = imp([{ jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-2', prof: 'M. Test', salle: 'S4' },
           { jour: 'Mardi', seance: '09:00-10:00', classe: '2BACL-1', prof: 'M. Test', salle: '' }]);
  assert.ok(r.ok && r.imported === 2 && r.skipped === 0, JSON.stringify(r));
  const edt = () => g.ss.getSheetByName('Emploi du temps').data.slice(1).map(x => x.slice(0, 4).join('|')).sort();
  assert.deepStrictEqual(edt(), ['Lundi|08:00-09:00|2BACL-2|M. Test', 'Lundi|08:00-09:00|2BACL-3|Mme Essai', 'Mardi|09:00-10:00|2BACL-1|M. Test']);
  // conflit avec un autre professeur toujours signalé
  r = imp([{ jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-3', prof: 'M. Test' }], { check: true });
  assert.strictEqual(r.nbErrors, 1);
  // grille vidée : l'emploi du temps du professeur est effacé
  r = imp([{ jour: '-', seance: '-', classe: '-', prof: 'M. Test' }], { vider: true });
  assert.ok(r.ok);
  assert.deepStrictEqual(edt(), ['Lundi|08:00-09:00|2BACL-3|Mme Essai']);
});

test('emploi du temps envoyé par le professeur ; professeur supprimé = ses cours retirés', () => {
  const g = createGas();
  seed(g);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64').toString('base64');
  assert.match(call(g, { action: 'deposerHoraire', code: 'prof5678', fichier: { type: 'text/html', data: 'AA' } }).error, /Format/);
  assert.ok(call(g, { action: 'deposerHoraire', code: 'prof5678', fichier: { type: 'image/png', name: 'h.png', data: png } }).ok);
  assert.ok(call(g, { action: 'deposerHoraire', code: 'prof5678', fichier: { type: 'image/png', name: 'h2.png', data: png } }).ok);
  assert.strictEqual(g.ss.getSheetByName('Horaires déposés').data.length, 2);   // remplacé, pas doublé
  assert.strictEqual(call(g, { action: 'horaireFichier', code: 'prof5678' }).data, png);
  assert.ok(call(g, { action: 'horaireFichier', code: 'admin999', prof: 'Mme Essai' }).data);
  assert.ok(call(g, { action: 'horaireFichier', code: 'prof1234', prof: 'Mme Essai' }).error);   // pas un autre prof
  assert.ok(call(g, { action: 'importEdt', code: 'admin999', mode: 'remplacer', rows: [
    { jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-3', prof: 'Mme Essai' },
    { jour: 'Mardi', seance: '08:00-09:00', classe: '2BACL-1', prof: 'M. Test' }] }).ok);
  const t = call(g, { action: 'profs', code: 'admin999' }).profs.find(p => p.name === 'Mme Essai');
  const r = call(g, { action: 'deleteProf', code: 'admin999', row: t.row, origName: t.name });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.cours, 1);
  assert.deepStrictEqual(g.ss.getSheetByName('Emploi du temps').data.slice(1).map(x => x[3]), ['M. Test']);
});

test('autorisations et dispenses : surveillant, fiche, appel du professeur, tableau du jour', () => {
  const g = createGas();
  seed(g);
  g.ss.getSheetByName('Professeurs').data.push(['surv222', 'Mme Surv', '', '2BACL-1', 'Surveillant général', 'Oui']);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64').toString('base64');
  const auj = call(g, { action: 'login', code: 'admin999' }).today;
  // le professeur ne peut pas en accorder
  assert.ok(call(g, { action: 'saveAutorisation', code: 'prof1234', classe: '2BACL-1', n: 1, type: 'Autre', du: auj, au: auj }).error);
  assert.match(call(g, { action: 'saveAutorisation', code: 'surv222', classe: '2BACL-1', n: 1, type: 'Bidon', du: auj, au: auj }).error, /Type/);
  // hors secteur
  assert.match(call(g, { action: 'saveAutorisation', code: 'surv222', classe: '2BACL-3', n: 1, type: 'Autre', du: auj, au: auj }).error, /secteur/);
  const r = call(g, { action: 'saveAutorisation', code: 'surv222', classe: '2BACL-1', n: 2, type: "Dispense d'EPS (certificat médical)",
    du: auj, au: '2099-01-01', detail: 'Certificat Dr X', fichier: { type: 'image/png', name: 'c.png', data: png } });
  assert.ok(r.ok, r.error);
  const l = call(g, { action: 'autorisations', code: 'surv222' });
  assert.strictEqual(l.autorisations.length, 1);
  assert.ok(l.autorisations[0].actif && l.autorisations[0].piece);
  assert.ok(l.types.length >= 5);
  assert.strictEqual(call(g, { action: 'autorisationFichier', code: 'surv222', id: r.id }).data, png);
  // le professeur voit la dispense à l'appel (sans pièce jointe)
  const pr = call(g, { action: 'login', code: 'prof1234' });
  assert.deepStrictEqual(pr.autorisations.map(a => a.classe + '|' + a.n), ['2BACL-1|2']);
  assert.strictEqual(pr.autorisations[0].piece, undefined);
  // fiche de l'élève
  assert.strictEqual(call(g, { action: 'fiche', code: 'admin999', classe: '2BACL-1', n: 2 }).autorisations.length, 1);
  // tableau du jour : noms des absents pour la surveillance, pas pour le censeur
  g.ss.getSheetByName('Professeurs').data.push(['cens111', 'M. Censeur', '', '*', 'Censeur', 'Oui']);
  const sub = call(g, { action: 'submit', code: 'prof1234', id: 'id-autor-0001', createdAt: 1, date: auj, seance: '08:00-09:00', classe: '2BACL-1', records: [{ n: 1, statut: 'Absent' }] });
  assert.ok(sub.ok, sub.error);
  const slot = c => call(g, { action: 'dashboard', code: c, date: auj }).slots.find(s => s.appel && s.classe === '2BACL-1');
  assert.strictEqual(slot('surv222').appel.eleves.length, 1);
  assert.strictEqual(slot('cens111').appel.eleves.length, 0);
  assert.ok(call(g, { action: 'deleteAutorisation', code: 'surv222', id: r.id }).ok);
  assert.strictEqual(call(g, { action: 'autorisations', code: 'admin999', tout: true }).autorisations.length, 0);
});

test('emplois du temps en grille dans Google Sheets (jours à gauche, heures en colonnes)', () => {
  const g = createGas();
  seed(g);
  assert.ok(call(g, { action: 'importEdt', code: 'admin999', mode: 'remplacer', rows: [
    { jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-3', prof: 'Mme Essai', salle: 'Salle 4' },
    { jour: 'Mardi', seance: '10:00-11:00', classe: '2BACL-1', prof: 'M. Test', salle: 'Labo' }] }).ok);
  assert.ok(call(g, { action: 'edtGrilleSheet', code: 'prof1234', mode: 'prof' }).error);
  const r = call(g, { action: 'edtGrilleSheet', code: 'admin999', mode: 'prof' });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.blocs, 2);
  const d = g.ss.getSheetByName('EDT grilles professeurs').data;
  const head = d.findIndex(x => x[0] === 'Jour');
  assert.strictEqual(d[head][1], '08:00 – 09:00');
  assert.strictEqual(d[head + 1][0], 'Lundi');
  assert.ok(d.some(x => x[0] === 'Lundi' && x[1] === '2BACL-3\nSalle 4'));
  assert.ok(d.some(x => /Mme Essai · Arabe/.test(x[0])));
  assert.strictEqual(call(g, { action: 'edtGrilleSheet', code: 'admin999', mode: 'classe' }).sheet, 'EDT grilles classes');
});

test('fiche professeur : téléphone et e-mail, visibles et modifiables par le directeur seul', () => {
  const g = createGas();
  seed(g);
  const pt = call(g, { action: 'profs', code: 'admin999' }).profs.filter(x => x.name === 'M. Test')[0];
  const base = { action: 'saveProf', row: pt.row, origName: 'M. Test', name: 'M. Test', matiere: 'Français', role: 'prof', classes: ['2BACL-1'] };
  assert.match(call(g, Object.assign({ code: 'admin999', tel: '12' }, base)).error, /téléphone invalide/);
  assert.match(call(g, Object.assign({ code: 'admin999', tel: '0600000001', email: 'pas-un-mail' }, base)).error, /e-mail invalide/);
  const r = call(g, Object.assign({ code: 'admin999', tel: '06 00 00 00 01', email: 'test@exemple.ma' }, base));
  assert.ok(r.ok, r.error);
  const p = call(g, { action: 'profs', code: 'admin999' }).profs.filter(x => x.name === 'M. Test')[0];
  assert.deepStrictEqual([p.tel, p.email], ['06 00 00 00 01', 'test@exemple.ma']);
  const head = g.ss.getSheetByName('Professeurs').data[0];
  assert.ok(head.indexOf('Téléphone') >= 0 && head.indexOf('E-mail') >= 0);
  // censeur : ne voit pas le téléphone, et sa modification ne l'efface pas
  g.ss.getSheetByName('Professeurs').data.push(['cens111', 'M. Censeur', '', '*', 'Censeur', 'Oui']);
  const pc = call(g, { action: 'profs', code: 'cens111' }).profs.filter(x => x.name === 'M. Test')[0];
  assert.strictEqual(pc.tel, undefined);
  assert.ok(call(g, Object.assign({ code: 'cens111', tel: '' }, base)).ok);
  assert.strictEqual(call(g, { action: 'profs', code: 'admin999' }).profs.filter(x => x.name === 'M. Test')[0].tel, '06 00 00 00 01');
});

test('vider l\'emploi du temps : directeur seul, avec confirmation', () => {
  const g = createGas();
  seed(g);
  assert.ok(call(g, { action: 'saveEdt', code: 'admin999', jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-1', prof: 'M. Test' }).ok);
  assert.match(call(g, { action: 'viderEdt', code: 'prof1234', confirm: 'EFFACER' }).error, /direction/);
  assert.match(call(g, { action: 'viderEdt', code: 'admin999' }).error, /Confirmation/);
  const r = call(g, { action: 'viderEdt', code: 'admin999', confirm: 'EFFACER' });
  assert.ok(r.ok, r.error);
  assert.ok(r.cours >= 1);
  assert.strictEqual(call(g, { action: 'edt', code: 'admin999' }).edt.length, 0);
});

test('version : Code.gs annonce la même version que l\'application', () => {
  const appVer = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8').match(/var VERSION = '([\d.]+)'/)[1];
  assert.strictEqual(call(gas, { action: 'login', code: 'admin999' }).api, appVer);
});

console.log(`\n${n} tests backend OK`);
