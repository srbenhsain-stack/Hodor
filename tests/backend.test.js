/* Tests du backend (Code.gs) avec une Google Sheet simulée : node tests/backend.test.js */
'use strict';
const assert = require('assert');
const { createGas, seed, call } = require('./mock-gas');

const gas = createGas();
seed(gas);
const abs = () => gas.ss.getSheetByName('Absences').data.slice(1);
let n = 0;
function test(name, fn) { fn(); n++; console.log('✔', name); }

test('setup() crée les 4 feuilles avec en-têtes', () => {
  const names = gas.ss.getSheets().map(s => s.name);
  assert.deepStrictEqual(names, ['Élèves', 'Professeurs', 'Absences', 'Journal']);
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
  assert.strictEqual(r.prof.role, 'admin');
});

test('classe non autorisée refusée', () => {
  const r = call(gas, { action: 'submit', code: 'prof1234', id: 'abcdefgh1', date: '2026-12-09',
    seance: '08:30-09:30', classe: '2BACL-3', records: [] });
  assert.strictEqual(r.ok, false); assert.match(r.error, /non autorisée/);
});

test('envoi sans absence => « Tous présents »', () => {
  const r = call(gas, { action: 'submit', code: 'prof1234', id: 'id-tp-00001', createdAt: 1,
    date: '2026-12-09', seance: '08:30-09:30', classe: '2BACL-1', records: [] });
  assert.ok(r.ok);
  assert.strictEqual(abs().length, 1);
  assert.strictEqual(abs()[0][6], 'Tous présents');
});

test('correction : remplace sans dupliquer', () => {
  const r = call(gas, { action: 'submit', code: 'prof1234', id: 'id-corr-0002', createdAt: 2,
    date: '2026-12-09', seance: '08:30-09:30', classe: '2BACL-1',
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
    date: '2026-12-09', seance: '08:30-09:30', classe: '2BACL-1', records: [{ n: 1, statut: 'Absent' }] });
  assert.ok(r.duplicate);
  assert.strictEqual(abs().length, 2);
});

test('envoi plus ancien (file hors ligne) => ignoré', () => {
  const r = call(gas, { action: 'submit', code: 'prof1234', id: 'id-old-00003', createdAt: 1,
    date: '2026-12-09', seance: '08:30-09:30', classe: '2BACL-1', records: [{ n: 9, statut: 'Absent' }] });
  assert.ok(r.stale);
  assert.strictEqual(abs().length, 2);
});

test('autres séances non touchées par une correction', () => {
  call(gas, { action: 'submit', code: 'prof1234', id: 'id-s2-000004', createdAt: 3, date: '2026-12-09',
    seance: '09:30-10:30', classe: '2BACL-1', records: [{ n: 3, statut: 'Absent' }] });
  call(gas, { action: 'submit', code: 'prof1234', id: 'id-s3-000005', createdAt: 4, date: '2026-12-08',
    seance: '08:30-09:30', classe: '2BACL-2', records: [] });
  call(gas, { action: 'submit', code: 'prof1234', id: 'id-s1-000006', createdAt: 5, date: '2026-12-09',
    seance: '08:30-09:30', classe: '2BACL-1', records: [{ n: 3, statut: 'Absent' }] });
  const rows = abs();
  assert.strictEqual(rows.length, 3);
  assert.strictEqual(rows.filter(x => x[1] === '09:30-10:30').length, 1);
});

test('session : recharge les absences existantes', () => {
  const r = call(gas, { action: 'session', code: 'prof1234', date: '2026-12-09',
    seance: '08:30-09:30', classe: '2BACL-1' });
  assert.ok(r.exists);
  assert.deepStrictEqual(r.records, [{ n: 3, statut: 'Absent' }]);
  assert.strictEqual(r.info.prof, 'M. Test');
  assert.strictEqual(r.info.matiere, 'Français');
});

test('statut ou élève invalide refusé', () => {
  let r = call(gas, { action: 'submit', code: 'prof1234', id: 'id-bad-00007', date: '2026-12-09',
    seance: '08:30-09:30', classe: '2BACL-1', records: [{ n: 3, statut: 'Malade' }] });
  assert.strictEqual(r.ok, false);
  r = call(gas, { action: 'submit', code: 'prof1234', id: 'id-bad-00008', date: '2026-12-09',
    seance: '08:30-09:30', classe: '2BACL-1', records: [{ n: 99, statut: 'Absent' }] });
  assert.strictEqual(r.ok, false);
  r = call(gas, { action: 'submit', code: 'prof1234', id: 'id-bad-00009', date: '2026-12-09',
    seance: '12:30-13:30', classe: '2BACL-1', records: [] });
  assert.strictEqual(r.ok, false);
});

test('report : prof limité à ses classes, admin voit tout', () => {
  call(gas, { action: 'submit', code: 'prof5678', id: 'id-p2-000010', createdAt: 6, date: '2026-12-07',
    seance: '14:30-15:30', classe: '2BACL-3', records: [{ n: 1, statut: 'Absent' }] });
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
  sh.data.push([new Date('2026-12-02T10:00:00Z'), '10:30-11:30', '2BACL-2', 4, 'X', 'T1', 'Absent', 'Manuel', '', '']);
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
  r = call(gas, { action: 'changeCode', code: 'prof1234', newCode: 'ADMIN999' });
  assert.match(r.error, /déjà utilisé/);
  r = call(gas, { action: 'changeCode', code: 'prof1234', newCode: 'MonCode-77' });
  assert.ok(r.ok, r.error);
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
  assert.ok(call(gas, { action: 'changeCode', code: 'mbenali@2027', newCode: 'perso-123' }).ok);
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
  assert.ok(call(g, { action: 'changeCode', code: 'old-code-1', newCode: 'nouveau-1' }).ok);
  assert.deepStrictEqual(pr.data[0], ['Nom', 'Code (secret)', 'Rôle', 'Classes', 'Matière', 'Code personnel']);
  assert.strictEqual(pr.data[1][1], 'nouveau-1');
});

test('projet autonome (non lié) : setup() crée la feuille et l\'API fonctionne', () => {
  const g = createGas({ standalone: true });
  seed(g);
  assert.deepStrictEqual(g.ss.getSheets().map(s => s.name), ['Élèves', 'Professeurs', 'Absences', 'Journal']);
  const r = call(g, { action: 'login', code: 'prof1234' });
  assert.ok(r.ok);
  assert.strictEqual(r.classes.length, 2);
  const s = call(g, { action: 'submit', code: 'prof1234', id: 'id-sa-000001', date: '2026-12-15',
    seance: '08:30-09:30', classe: '2BACL-1', records: [{ n: 2, statut: 'Absent' }] });
  assert.ok(s.ok);
});

console.log(`\n${n} tests backend OK`);
