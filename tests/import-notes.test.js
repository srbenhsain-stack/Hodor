/*
 * Import (listes Massar, emploi du temps), archive et notes CC1 / CC2, dans le navigateur.
 *   node tests/import-notes.test.js     (captures dans tests/screenshots/imp-*.png)
 * Données fictives uniquement.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');
const X = require('../js/xlsx.js').HodorXLSX;

const PORT = 8095;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hodor-imp-'));

function shift(d, n) {
  const p = d.split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
}

/** Classeur .xlsx compressé (deflate), comme ceux d'Excel ou de Massar. */
function xlsxFile(name, sheets) {
  const stored = path.join(TMP, 'stored-' + name);
  fs.writeFileSync(stored, X.build(sheets));
  const out = path.join(TMP, name);
  execFileSync('python3', ['-I', '-c',
    'import sys,zipfile\nsrc=zipfile.ZipFile(sys.argv[1])\ndst=zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED)\n' +
    'for i in src.infolist(): dst.writestr(i.filename, src.read(i.filename))\ndst.close()', stored, out]);
  return out;
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const { server, state } = await start(PORT);
  const gas = state.gas;
  const pr = gas.ss.getSheetByName('Professeurs');
  pr.data.push(['surv1', 'Mme Kabbaj', '', '*', 'surveillant', 'Oui'], ['cens1', 'M. Bennis', '', '*', 'censeur', 'Oui']);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca' }).format(new Date());
  // une absence ancienne (à archiver) et une récente (à garder)
  for (const d of [shift(today, -20), today]) {
    const r = call(gas, { action: 'submit', code: 'prof5678', date: d, seance: '08:00-09:00', classe: '2BACL-3',
      id: require('crypto').randomUUID(), createdAt: Date.now(), records: [{ n: 3, statut: 'Absent' }] });
    assert.ok(r.ok, JSON.stringify(r));
  }

  // fichier type « Massar » : en-têtes arabes, classe dans l'en-tête ; 2e feuille en français
  const fake = (n) => ['Nom' + n, 'Prenom' + n];
  const massar = [[{ v: 'Lycée (exemple)' }], [{ v: 'القسم : TCS-1' }], [],
    ['ر.ت', 'رمز التلميذ', 'النسب', 'الاسم'].map(v => ({ v, s: 2 }))];
  for (let n = 1; n <= 12; n++) massar.push([n, 'Z' + (100000000 + n), ...fake(n)]);
  const fr = [['N°', 'Nom', 'Prénom', 'Code Massar'].map(v => ({ v, s: 2 }))];
  for (let n = 1; n <= 9; n++) fr.push([n, 'Famille' + n, 'Eleve' + n, 'Y' + (200000000 + n)]);
  const elFile = xlsxFile('listes.xlsx', [{ name: 'Feuil1', rows: massar }, { name: 'TCS-2', rows: fr }]);
  const edtFile = path.join(TMP, 'edt.csv');
  fs.writeFileSync(edtFile, 'Jour;Heure;Classe;Professeur;Salle\nlundi;8h-9h;TCS-1;MME ESSAI;Salle 3\n' +
    'Lundi;09h00-10h00;tcs-1;M. Test;Salle 3\nmardi;14-15;TCS-2;mme essai;Labo\nMardi;8-9;TCS-2;Prof Inconnu;\n');

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], acceptDownloads: true, locale: 'fr-FR' });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  const shot = (name, full) => page.screenshot({ path: path.join(SHOTS, 'imp-' + name + '.png'), fullPage: !!full });
  const login = async (code) => {
    await page.goto(BASE);
    await page.evaluate(() => localStorage.clear());
    await page.goto(BASE);
    await page.waitForSelector('#screenLogin:not(.hidden)');
    await page.fill('#codeInput', code);
    await page.click('#loginBtn');
  };
  let step = 0;
  const ok = (m) => console.log('✔ ' + (++step) + ' ' + m);

  // 1. directeur : import des listes d'élèves
  await login('admin999');
  await page.waitForSelector('#screenDirection:not(.hidden)');
  await page.click('.seg-btn[data-dir="Import"]');
  await page.waitForSelector('#dirImport:not(.hidden)');
  assert.ok(await page.isVisible('#archCard'));
  await page.setInputFiles('#impElFile', elFile);
  await page.waitForSelector('#impElGo');
  const cls = await page.$$eval('#impElOut [data-cl]', a => a.map(i => i.value));
  assert.deepStrictEqual(cls, ['TCS-1', 'TCS-2']);
  assert.match(await page.textContent('#impElOut'), /12 élèves[\s\S]*9 élèves/);
  assert.match(await page.textContent('#impElOut'), /Z100000001/);
  await shot('1-listes', true);
  await page.click('#impElGo');
  await page.waitForSelector('#impElOut .imp-ok');
  await page.waitForFunction(() => window.Hodor && true);
  const el = gas.ss.getSheetByName('Élèves').data.filter(r => r[0] === 'TCS-1');
  assert.strictEqual(el.length, 12);
  assert.deepStrictEqual(el[0].slice(0, 5).map(String), ['TCS-1', '1', 'Nom1 Prenom1', 'Z100000001', '']);
  ok('listes Massar (.xlsx compressé, en-têtes arabes) importées : TCS-1 (12), TCS-2 (9)');

  // 2. emploi du temps : CSV, jours/heures normalisés, noms de profs approximatifs
  await page.waitForTimeout(500);
  await page.setInputFiles('#impEdtFile', edtFile);
  await page.waitForSelector('#impEdtCheck');
  assert.match(await page.textContent('#impEdtOut'), /4 cours/);
  await page.click('#impEdtCheck');
  await page.waitForSelector('#impEdtRes p');
  const res = await page.textContent('#impEdtRes');
  assert.match(res, /3 cours valides/);
  assert.match(res, /ligne 5 — professeur inconnu/);
  await shot('2-edt', true);
  await page.click('#impEdtGo');
  await page.waitForSelector('#impEdtRes .imp-ok');
  const edt = gas.ss.getSheetByName('Emploi du temps').data.slice(1);
  assert.deepStrictEqual(edt.map(r => r.slice(0, 4).join('|')).sort(),
    ['Lundi|08:00-09:00|TCS-1|Mme Essai', 'Lundi|09:00-10:00|TCS-1|M. Test', 'Mardi|14:00-15:00|TCS-2|Mme Essai']);
  ok('emploi du temps vérifié puis importé (3 cours, 1 ligne refusée)');

  // 3. modèles et exports
  await page.evaluate(() => document.querySelectorAll('#dirImport details').forEach(d => { d.open = true; }));
  for (const id of ['#impElModel', '#impEdtModel', '#expElBtn', '#expEdtBtn']) {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click(id)]);
    const buf = fs.readFileSync(await dl.path());
    assert.strictEqual(buf.slice(0, 2).toString(), 'PK', id);
  }
  // l'export des listes se réimporte tel quel
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#expElBtn')]);
  const back = path.join(TMP, 'export.xlsx');
  fs.copyFileSync(await dl.path(), back);
  await page.setInputFiles('#impElFile', back);
  await page.waitForSelector('#impElGo');
  const back2 = await page.$$eval('#impElOut [data-cl]', a => a.map(i => i.value));
  assert.ok(back2.indexOf('TCS-1') >= 0 && back2.indexOf('2BACL-3') >= 0, back2.join());
  assert.match(await page.textContent('#impElOut'), /remplace la liste actuelle \(12\)/);
  ok('modèles et exports Excel ; l\'export des listes est réimportable');

  // 4. archiver
  await page.fill('#archDate', shift(today, -5));
  await page.click('#archBtn');
  await page.waitForTimeout(200);
  assert.strictEqual(await page.textContent('#archOut'), '');   // sans « ARCHIVER » : rien
  await page.fill('#archConfirm', 'archiver');
  await page.click('#archBtn');
  await page.waitForSelector('#archOut .imp-ok');
  assert.match(await page.textContent('#archOut'), /Absences/);
  const abs = gas.ss.getSheetByName('Absences').data.slice(1);
  assert.ok(abs.length && abs.every(r => String(r[0]) >= shift(today, -5)), JSON.stringify(abs));
  await page.evaluate(() => document.getElementById('archCard').scrollIntoView());
  await shot('3-archive');
  ok('archive : les absences d\'avant la date sont déplacées, les récentes restent');

  // 5. censeur : pas de listes d'élèves ni d'archive
  await login('cens1');
  await page.waitForSelector('#screenDirection:not(.hidden)');
  await page.click('.seg-btn[data-dir="Import"]');
  assert.ok(!(await page.isVisible('#impElCard')) && !(await page.isVisible('#archCard')) && await page.isVisible('#impEdtCard'));
  ok('censeur : import de l\'emploi du temps seulement');

  // 6. professeur : saisie des notes
  await login('prof5678');
  await page.waitForSelector('#screenJour:not(.hidden)'); await page.click('.tab[data-tab="Appel"]');
  await page.click('.tab[data-tab="Notes"]');
  await page.waitForSelector('#nOut input[data-cc]');
  // la classe TCS-1 vient de l'horaire importé : elle apparaît chez Mme Essai
  assert.deepStrictEqual(await page.$$eval('#nClasse option', o => o.map(x => x.value).sort()), ['2BACL-3', 'TCS-1', 'TCS-2']);
  await page.selectOption('#nClasse', '2BACL-3');
  await page.waitForFunction(() => document.querySelectorAll('#nOut input[data-cc]').length === 36);
  assert.match(await page.textContent('#nInfo'), /Arabe.*pas encore remises/);
  const inputs = await page.$$('#nOut input[data-cc]');
  const vals = ['12,5', '14', '8', '', '17.25', '21'];
  for (let i = 0; i < vals.length; i++) await inputs[i].fill(vals[i]);
  await page.click('#nSave');
  await page.waitForTimeout(200);
  assert.ok(await page.$('#nOut input.bad'));
  assert.ok(!gas.ss.getSheetByName('Notes') || gas.ss.getSheetByName('Notes').data.length <= 1);
  await inputs[5].fill('16');
  // les élèves 4 à 18 : importés depuis un fichier Excel du professeur (repérés par le Code Massar)
  const studs = gas.ss.getSheetByName('Élèves').data.filter(r => r[0] === '2BACL-3');
  const nf = [['Code Massar', 'Nom', 'CC1', 'CC2'].map(v => ({ v, s: 2 }))];
  studs.filter(r => Number(r[1]) >= 4).forEach(r => nf.push([String(r[3]), String(r[2]), 10 + (Number(r[1]) * 2 % 7), (10 + (Number(r[1]) * 2 + 1) % 7) + 0.5]));
  await page.setInputFiles('#nFile', xlsxFile('notes-prof.xlsx', [{ name: 'Notes', rows: nf }]));
  await page.waitForFunction(() => document.querySelector('#nOut input[data-n="18"][data-cc="cc2"]').value !== '');
  assert.strictEqual(await page.inputValue('#nOut input[data-n="4"][data-cc="cc2"]'), String((10 + 9 % 7) + 0.5).replace('.', ','));
  await shot('4-prof-notes');
  await page.click('#nSave');
  await page.waitForFunction(() => /remises le/.test(document.getElementById('nInfo').textContent));
  const notes = gas.ss.getSheetByName('Notes').data.slice(1);
  assert.strictEqual(notes.length, 18);
  assert.deepStrictEqual(notes[0].slice(1, 10).map(String).filter((x, i) => [0, 1, 2, 5, 7, 8].indexOf(i) >= 0),
    ['S1', '2BACL-3', '1', 'Arabe', '12.5', '14']);
  assert.strictEqual(String(notes.filter(r => String(r[3]) === '4')[0][9]), '12.5');
  ok('professeur : notes CC1/CC2 contrôlées (0–20), importées d\'Excel par Code Massar, puis remises (18 élèves)');

  // 7. surveillant : suivi des remises, grille de la classe, Excel
  await login('surv1');
  await page.waitForSelector('#screenDirection:not(.hidden)');
  await page.click('.seg-btn[data-dir="Notes"]');
  await page.waitForSelector('#ntOut .nt-class');
  const chip = await page.textContent('.nt-class[data-cl="2BACL-3"]');
  assert.match(chip, /Arabe/);
  assert.match(chip, /CC1 18\/18 · CC2 17\/18/);
  await page.click('.nt-class[data-cl="2BACL-3"]');
  await page.waitForSelector('#ntDetail table');
  assert.match(await page.textContent('#ntDetail'), /12\.5/);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('5-suivi-notes', true);
  const [d2] = await Promise.all([page.waitForEvent('download'), page.click('#ntXlsxBtn')]);
  assert.match(d2.suggestedFilename(), /^Notes_S1_/);
  await page.evaluate(() => { window.print = () => { window.__printed = true; }; });
  await page.click('#ntClassPrint');
  await page.waitForFunction(() => window.__printed);
  const rel = await page.textContent('#printArea');
  assert.match(rel, /Signature du professeur/);
  assert.match(rel, /Arabe\s*Mme Essai\s*\d{2}\/\d{2}\/\d{4}/);
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 1123, height: 794 });
  await page.screenshot({ path: path.join(SHOTS, 'imp-6-releve-signature.png') });
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: 412, height: 846 });
  const [d3] = await Promise.all([page.waitForEvent('download'), page.click('#ntClassXlsx')]);
  assert.match(d3.suggestedFilename(), /Notes_2BACL-3_S1/);
  ok('surveillant : état des remises par classe, grille, Excel');

  await browser.close();
  server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log('\n' + step + ' étapes import / archive / notes OK');
})().catch(e => { console.error(e); process.exit(1); });
