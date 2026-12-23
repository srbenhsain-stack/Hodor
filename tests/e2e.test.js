/*
 * Test de bout en bout sur un Samsung Galaxy simulé (Playwright + Chromium).
 *   node tests/e2e.test.js            (captures dans tests/screenshots/)
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8091;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const { server, state } = await start(PORT);
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices['Galaxy S9+'], acceptDownloads: true, locale: 'fr-FR' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  const shot = name => page.screenshot({ path: path.join(SHOTS, name + '.png') });
  const absRows = () => state.gas.ss.getSheetByName('Absences').data.slice(1);
  let step = 0;
  const ok = msg => console.log('✔', ++step, msg);

  // --- Séance automatique ---
  await page.goto(BASE);
  const seances = await page.evaluate(() => [8 * 60, 9 * 60 + 45, 12 * 60 + 40, 13 * 60 + 30, 14 * 60 + 35, 19 * 60]
    .map(m => self.Hodor.autoSeance(m)));
  assert.deepStrictEqual(seances, ['08:00-09:00', '09:00-10:00', '14:00-15:00', '14:00-15:00', '14:00-15:00', '17:00-18:00']);
  ok('séance proposée selon l\'heure');

  // --- Connexion ---
  await page.waitForSelector('#screenLogin:not(.hidden)');
  await shot('01-connexion');
  await page.fill('#codeInput', 'faux-code');
  await page.click('#loginBtn');
  await page.waitForFunction(() => document.getElementById('loginError').textContent.includes('incorrect'));
  ok('code incorrect refusé');
  await page.fill('#codeInput', 'PROF1234');
  await page.click('#loginBtn');
  // première connexion : code provisoire => changement obligatoire
  await page.waitForSelector('#screenCode:not(.hidden)');
  assert.ok(await page.$eval('#tabbar', t => t.classList.contains('hidden')));
  await page.fill('#newCode1', 'moncode');
  await page.fill('#newCode2', 'moncode');
  await page.click('#codeBtn');
  await page.waitForFunction(() => document.getElementById('codeError').textContent.includes('chiffre'));
  assert.strictEqual(await page.$$eval('#codeRules li.ok', l => l.length), 2);
  await page.fill('#newCode1', 'Mon-Code-1');
  await page.fill('#newCode2', 'Mon-Code-2');
  await page.click('#codeBtn');
  await page.waitForFunction(() => document.getElementById('codeError').textContent.includes('identiques'));
  await page.fill('#newCode2', 'Mon-Code-1');
  assert.strictEqual(await page.$$eval('#codeRules li.ok', l => l.length), 3);
  await shot('01b-code-personnel');
  await page.click('#codeBtn');
  await page.waitForSelector('#screenJour:not(.hidden)'); await page.click('.tab[data-tab="Appel"]');
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('hodor.code')), 'Mon-Code-1');
  ok('première connexion : code personnel obligatoire');
  const classes = await page.$$eval('#selClasse option', o => o.map(x => x.value));
  assert.deepStrictEqual(classes, ['2BACL-1', '2BACL-2']);
  assert.strictEqual(await page.$$eval('.student', s => s.length), 18);
  assert.strictEqual(await page.textContent('#cntPresent'), '18');
  assert.ok(state.requests.every(r => r.contentType.startsWith('text/plain')), 'requêtes en text/plain');
  ok('connexion, classes du professeur, tous présents par défaut, POST en text/plain');

  // Séance fixe pour un test reproductible
  await page.selectOption('#selSeance', '08:00-09:00');
  await page.waitForTimeout(300);

  // --- Appel : 1 toque = Absent, 2 = Retard, 3 = Présent ---
  await page.click('.student[data-n="3"]');
  await page.click('.student[data-n="5"]');
  await page.click('.student[data-n="5"]');
  await page.click('.student[data-n="8"]');
  await page.click('.student[data-n="8"]');
  await page.click('.student[data-n="8"]');
  assert.strictEqual(await page.textContent('#cntAbsent'), '1');
  assert.strictEqual(await page.textContent('#cntRetard'), '1');
  assert.strictEqual(await page.textContent('#cntPresent'), '16');
  assert.ok(await page.$eval('.student[data-n="3"]', b => b.classList.contains('absent')));
  assert.ok(await page.$eval('.student[data-n="5"]', b => b.classList.contains('retard')));
  await shot('02-appel');
  ok('toques : Absent → Retard → Présent, compteurs');

  await page.click('#sendBtn');
  await page.waitForFunction(() => document.getElementById('toast').textContent.startsWith('Envoyé'));
  let rows = absRows();
  assert.deepStrictEqual(rows.map(r => [r[2], r[1], r[3], r[6]]),
    [['2BACL-1', '08:00-09:00', 3, 'Absent'], ['2BACL-1', '08:00-09:00', 5, 'Retard']]);
  await shot('03-envoye');
  ok('envoi enregistré dans la feuille Absences');

  // --- Recharger : l'appel existant est chargé ; correction = remplacement ---
  await page.reload();
  await page.waitForSelector('#screenJour:not(.hidden)'); await page.click('.tab[data-tab="Appel"]');
  await page.selectOption('#selSeance', '08:00-09:00');
  // la liste est rechargée en arrière-plan au démarrage : attendre l'état final
  await page.waitForFunction(() => document.getElementById('sessionInfo').textContent.includes('déjà enregistré') &&
    document.querySelector('.student[data-n="3"]') && document.querySelector('.student[data-n="3"]').classList.contains('absent'));
  await page.click('.student[data-n="3"]'); // → Retard
  await page.click('.student[data-n="3"]'); // → Présent
  await page.click('.student[data-n="10"]'); // → Absent
  await page.click('#sendBtn');
  await page.waitForFunction(() => document.getElementById('toast').textContent.startsWith('Envoyé'));
  rows = absRows();
  assert.deepStrictEqual(rows.map(r => [r[3], r[6]]), [[5, 'Retard'], [10, 'Absent']]);
  ok('appel existant rechargé ; correction sans doublon');

  // --- Tous présents ---
  await page.selectOption('#selSeance', '09:00-10:00');
  await page.waitForTimeout(400);
  assert.match(await page.textContent('#sendBtn'), /Tous présents/);
  await page.click('#sendBtn');
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('Tous présents'));
  assert.ok(absRows().some(r => r[1] === '09:00-10:00' && r[6] === 'Tous présents'));
  ok('aucune absence => « Tous présents »');

  // --- Hors ligne : file d'attente + application en cache ---
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // la page est maintenant contrôlée par le service worker
  await page.waitForSelector('#screenJour:not(.hidden)'); await page.click('.tab[data-tab="Appel"]');
  await context.setOffline(true);
  await page.waitForFunction(() => document.getElementById('netStatus').textContent === 'Hors ligne');
  await page.selectOption('#selClasse', '2BACL-2');
  await page.selectOption('#selSeance', '10:00-11:00');
  await page.waitForTimeout(300);
  await page.click('.student[data-n="1"]');
  await page.click('.student[data-n="2"]');
  await page.click('#sendBtn');
  await page.waitForFunction(() => !document.getElementById('pendingBar').classList.contains('hidden'));
  assert.match(await page.textContent('#pendingBar'), /En attente : 1 envoi/);
  await shot('04-hors-ligne');
  // Deuxième séance hors ligne
  await page.selectOption('#selSeance', '11:00-12:00');
  await page.waitForTimeout(300);
  await page.click('.student[data-n="4"]');
  await page.click('.student[data-n="4"]');
  await page.click('#sendBtn');
  await page.waitForFunction(() => document.getElementById('pendingCount').textContent === '2');
  // Correction hors ligne de la même séance : remplace dans la file (toujours 2)
  await page.click('.student[data-n="6"]');
  await page.click('#sendBtn');
  await page.waitForTimeout(400);
  assert.strictEqual(await page.textContent('#pendingCount'), '2');
  ok('hors ligne : envois en file (IndexedDB), « En attente : N envois »');

  await page.reload(); // l'application s'ouvre sans réseau grâce au cache
  await page.waitForSelector('#screenJour:not(.hidden)'); await page.click('.tab[data-tab="Appel"]');
  assert.strictEqual(await page.$$eval('.student', s => s.length) > 0, true);
  assert.strictEqual(await page.textContent('#pendingCount'), '2');
  ok('application ouverte hors ligne (service worker) avec listes en mémoire');

  const before = state.requests.length;
  await context.setOffline(false);
  await page.waitForFunction(() => document.getElementById('pendingBar').classList.contains('hidden'), null, { timeout: 15000 });
  rows = absRows().filter(r => r[2] === '2BACL-2');
  assert.deepStrictEqual(rows.map(r => [r[1], r[3], r[6]]).sort(),
    [['10:00-11:00', 1, 'Absent'], ['10:00-11:00', 2, 'Absent'], ['11:00-12:00', 4, 'Retard'], ['11:00-12:00', 6, 'Absent']]);
  assert.ok(state.requests.length > before);
  ok('retour du réseau : synchronisation automatique, sans doublon');

  // --- Serveur en panne : l'envoi reste en file ---
  state.down = true;
  await page.selectOption('#selClasse', '2BACL-1');
  await page.selectOption('#selSeance', '14:00-15:00');
  await page.waitForTimeout(300);
  await page.click('.student[data-n="2"]');
  await page.click('#sendBtn');
  await page.waitForFunction(() => document.getElementById('pendingCount').textContent === '1');
  state.down = false;
  await page.click('#syncBtn');
  await page.waitForFunction(() => document.getElementById('pendingBar').classList.contains('hidden'));
  assert.ok(absRows().some(r => r[1] === '14:00-15:00' && r[3] === 2));
  ok('serveur injoignable : envoi conservé puis synchronisé');

  // le professeur ne fait pas le décompte des absences (travail de la surveillance)
  assert.ok(await page.$eval('.tab[data-tab="Suivi"]', t => t.classList.contains('hidden')));
  ok('professeur : pas d\'onglet Suivi (décompte réservé à la surveillance)');

  // --- Admin voit toutes les classes ---
  await page.click('.tab[data-tab="Compte"]');
  await shot('06-compte');
  await page.click('#logoutBtn');
  await page.waitForSelector('#screenLogin:not(.hidden)');
  await page.fill('#codeInput', 'admin999');
  await page.click('#loginBtn');
  await page.waitForSelector('#screenDirection:not(.hidden)');
  assert.ok(await page.$eval('.tab[data-tab="Appel"]', t => t.classList.contains('hidden')));
  assert.deepStrictEqual(await page.$$eval('#selClasse option', o => o.map(x => x.value)), ['2BACL-1', '2BACL-2', '2BACL-3']);
  ok('admin : pas d\'onglet Appel, arrive sur le tableau du jour, toutes les classes');

  // --- Suivi ---
  await page.click('.tab[data-tab="Suivi"]');
  assert.strictEqual(await page.inputValue('#fromDate'), await page.evaluate(() => {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca' }).format(new Date());
    return p.slice(0, 8) + '01';
  }));
  await page.click('#reportBtn');
  await page.waitForSelector('#reportOut:not(.hidden)');
  const tot = await page.$$eval('#totTable tbody tr', trs => trs.map(t => [...t.children].map(c => c.textContent)));
  assert.ok(tot.length >= 5);
  for (let i = 1; i < tot.length; i++) assert.ok(Number(tot[i - 1][2]) >= Number(tot[i][2]), 'tri décroissant');
  assert.strictEqual(await page.textContent('#sumAbs'), '5');
  assert.strictEqual(await page.textContent('#sumRet'), '2');
  await shot('05-suivi');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  assert.ok(csv.startsWith('﻿'), 'BOM UTF-8');
  assert.ok(csv.split('\r\n')[0].includes('Date;Séance;Niveau;Classe;N°;Nom et prénom;Code Massar;Statut;Professeur;Matière'));
  assert.ok(csv.includes(';M. Test;Français'));
  assert.ok(csv.includes(';2ème Année Bac;2BACL-1;'));
  assert.deepStrictEqual(await page.evaluate(() => ['TC-S1', '1BACL-2', '2BACL-1', '2BAC SH 3', 'Prépa'].map(self.Hodor.niveauOf)),
    ['Tronc Commun', '1ère Année Bac', '2ème Année Bac', '2ème Année Bac', 'Autre']);
  assert.strictEqual(csv.trim().split('\r\n').length, 1 + 7);
  assert.match(dl.suggestedFilename(), /^hodor_absences_toutes_\d{4}-\d{2}-01_\d{4}-\d{2}-\d{2}\.csv$/);
  ok('suivi : totaux triés, détail, export CSV (BOM, « ; »)');

  // --- Historique d'un élève ---
  const first = tot[0];
  await page.click('#totTable tbody tr:first-child');
  await page.waitForSelector('#histModal:not(.hidden) .hist-head');
  assert.ok((await page.textContent('#hOut .hist-head')).includes(first[0].replace(/N° .*/, '').trim()));
  assert.strictEqual(await page.textContent('#hOut .counter.c-absent b'), first[2]);
  assert.strictEqual(await page.$$eval('#hOut .hist-item .chip.absent', x => x.length), Number(first[2]));
  assert.ok((await page.textContent('#hOut')).includes('Français'));
  await shot('05b-historique-eleve');
  const [hdl] = await Promise.all([page.waitForEvent('download'), page.click('#hXlsxBtn')]);
  assert.match(hdl.suggestedFilename(), /^Historique_2BACL-\d_\d+_.+\.xlsx$/);
  const hPath = path.join(SHOTS, 'historique.xlsx');
  await hdl.saveAs(hPath);
  const hx = require('child_process').execFileSync('python3', ['-c', `
import openpyxl, sys
ws = openpyxl.load_workbook(sys.argv[1])['Historique']
print(ws['A5'].value, ws['F5'].value, sum(1 for r in ws.iter_rows(min_row=6, values_only=True) if r[5] == 'Absent'))
`, hPath]).toString().trim();
  assert.strictEqual(hx, 'Date Statut ' + first[2], hx);
  await page.click('#hClose');
  // depuis le bouton : choisir classe + élève, depuis la rentrée
  await page.click('#histBtn');
  await page.selectOption('#hClasse', '2BACL-2');
  await page.selectOption('#hEleve', '1');
  await page.click('#hShowBtn');
  await page.waitForSelector('#hOut .hist-head');
  assert.match(await page.inputValue('#hFrom'), /^\d{4}-09-01$/);
  await page.click('#hClose');
  ok('suivi : historique des absences d\'un élève (par matière, détail, Excel)');


  // --- Direction : gestion des professeurs ---
  assert.ok(await page.$eval('#tabDirection', t => !t.classList.contains('hidden')));
  await page.click('.tab[data-tab="Direction"]');
  await page.waitForSelector('#dashList .dj-bar, #dashList p.center');
  await page.click('.seg-btn[data-dir="Profs"]');
  await page.waitForSelector('#profList .prof-item');
  assert.strictEqual(await page.$$eval('#profList .prof-item', x => x.length), 3);
  await page.click('#addProfBtn');
  await page.fill('#pmName', 'Mohamed Ben Ali');
  await page.selectOption('#pmMatiere', 'Histoire-Géographie');
  await page.check('#pmClasses input[value="2BACL-3"]');
  await page.click('#pmSuggest');
  assert.match(await page.inputValue('#pmCode'), /^mbenali@\d{4}$/);
  await shot('07-ajout-professeur');
  await page.click('#pmSave');
  await page.waitForFunction(() => document.querySelectorAll('#profList .prof-item').length === 4);
  const tempCode = await page.evaluate(() => self.Hodor.suggestCode('Mohamed Ben Ali'));
  const newProf = state.gas.ss.getSheetByName('Professeurs').data.find(r => r[1] === 'Mohamed Ben Ali');
  assert.deepStrictEqual(newProf.slice(1, 5), ['Mohamed Ben Ali', 'Histoire-Géographie', '2BACL-3', 'prof']);
  assert.match(newProf[0], /^h1\$/);   // code caché dans la feuille
  assert.ok(call(state.gas, { action: 'login', code: tempCode }).ok);
  await shot('08-professeurs');
  // modifier : ajouter une classe
  await page.click('#profList [data-prof="' + (state.gas.ss.getSheetByName('Professeurs').data.indexOf(newProf) + 1) + '"]');
  await page.check('#pmClasses input[value="2BACL-1"]');
  await page.click('#pmSave');
  await page.waitForSelector('#profModal.hidden', { state: 'attached' });
  await page.waitForFunction(() => document.getElementById('profList').textContent.includes('2BACL-1, 2BACL-3'));
  ok('direction : ajout et modification d\'un professeur (matière, classes, code provisoire)');

  // --- Direction : emploi du temps ---
  await page.click('.seg-btn[data-dir="Edt"]');
  await page.evaluate(() => { document.getElementById('edtListeBox').open = true; });
  await page.waitForSelector('#edtList p, #edtList .edt-item');
  await page.waitForSelector('#edtList p, #edtList .edt-item');
  const jourAuj = await page.evaluate(() => self.Hodor.jourOf(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca' }).format(new Date())));
  const jourTest = jourAuj || 'Lundi';
  await page.click('#addEdtBtn');
  await page.selectOption('#emJour', jourTest);
  await page.selectOption('#emSeance', '08:00-09:00');
  await page.selectOption('#emClasse', '2BACL-1');
  await page.selectOption('#emProf', 'M. Test');
  await page.click('#emSave');
  await page.waitForSelector('#edtList .edt-item');
  // conflit : même classe, même heure
  await page.click('#addEdtBtn');
  await page.selectOption('#emJour', jourTest);
  await page.selectOption('#emSeance', '08:00-09:00');
  await page.selectOption('#emClasse', '2BACL-1');
  await page.selectOption('#emProf', 'Mme Essai');
  await page.click('#emSave');
  await page.waitForFunction(() => document.getElementById('emError').textContent.includes('déjà cours'));
  await page.click('#emCancel');
  await page.selectOption('#emProf', 'Mme Essai').catch(() => {});
  await page.click('#addEdtBtn');
  await page.selectOption('#emJour', jourTest);
  await page.selectOption('#emSeance', '09:00-10:00');
  await page.selectOption('#emClasse', '2BACL-1');
  await page.selectOption('#emProf', 'Mme Essai');
  await page.click('#emSave');
  await page.waitForFunction(() => document.querySelectorAll('#edtList .edt-item').length === 2);
  await shot('09-emploi-du-temps');
  ok('direction : emploi du temps (ajout, conflit refusé)');

  // --- Direction : tableau du jour et feuille d'absences ---
  await page.click('.seg-btn[data-dir="Jour"]');
  if (jourAuj) {
    await page.waitForSelector('#dashList .dj-bar');
    await page.click('#dashList [data-djper="jour"]');
    await page.waitForFunction(() => document.querySelectorAll('#dashList .dj-mat .dj-c').length >= 2);
    // toucher une case : détail (professeur, salle, absents)
    await page.click('#dashList .dj-mat .dj-c.done');
    await page.waitForSelector('#dashList .dj-det');
    assert.match(await page.textContent('#dashList .dj-det'), /Appel fait/);
    await page.selectOption('#fPeriode', 'matin');
    await page.selectOption('#fClasse', '2BACL-1');
    await page.click('#fShowBtn');
    await page.waitForSelector('#feuilleOut table');
    const heads = await page.$$eval('#feuilleOut th.mat', t => t.map(x => x.textContent));
    assert.ok(heads.includes('Français'), heads.join(','));
    await page.evaluate(() => document.getElementById('feuilleOut').scrollIntoView());
    await shot('10-feuille-absences');
    const [popup] = await Promise.all([context.waitForEvent('page'), page.click('#fSheetBtn')]);
    await page.waitForFunction(() => document.getElementById('toast').textContent.includes('créée'));
    assert.ok(state.gas.ss.getSheets().some(x => x.name.startsWith('Abs ')));
    await popup.close();
    // fichier Excel (.xlsx) : résumé + un onglet par classe
    await page.selectOption('#fClasse', '');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#fXlsxBtn')]);
    assert.match(dl.suggestedFilename(), /^Absences_\d{4}-\d{2}-\d{2}_matin\.xlsx$/);
    const xlsxPath = path.join(SHOTS, 'feuille.xlsx');
    await dl.saveAs(xlsxPath);
    const check = require('child_process').execFileSync('python3', ['-c', `
import openpyxl, sys
wb = openpyxl.load_workbook(sys.argv[1])
print('|'.join(wb.sheetnames))
ws = wb['2BACL-1']
print(ws['D4'].value, ws['D5'].value, ws['D6'].value)
print(sum(1 for r in ws.iter_rows(min_row=7, values_only=True) if 'R' in r or 'A' in r))
`, xlsxPath]).toString().trim().split('\n');
    assert.strictEqual(check[0], 'Résumé|2BACL-1|2BACL-2|2BACL-3', check[0]);
    assert.match(check[1], /^08:00-09:00 Français M\. Test/, check[1]);
    assert.ok(Number(check[2]) >= 1, check[2]);
    ok('direction : tableau du jour, feuille d\'absences (matières), onglet Google Sheets et fichier Excel');
  } else {
    console.log('  (dimanche : tableau du jour non testé)');
  }

  // --- Professeur : la classe est proposée par l'emploi du temps ---
  if (jourAuj) {
    await page.click('.tab[data-tab="Compte"]');
    await page.click('#logoutBtn');
    await page.waitForSelector('#screenLogin:not(.hidden)');
    await page.fill('#codeInput', 'mon-code-1');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenJour:not(.hidden)'); await page.click('.tab[data-tab="Appel"]');
    await page.selectOption('#selClasse', '2BACL-2');
    await page.selectOption('#selSeance', '08:00-09:00');
    await page.waitForFunction(() => document.getElementById('selClasse').value === '2BACL-1');
    assert.match(await page.textContent('#edtHint'), /Emploi du temps : 2BACL-1/);
    await page.click('.tab[data-tab="Compte"]');
    await page.waitForSelector('#myEdtCard:not(.hidden)');
    ok('professeur : classe proposée selon l\'emploi du temps ; « Mon emploi du temps »');
  }

  // --- Manifest / installabilité ---
  const manifest = await (await page.request.get(BASE + 'manifest.json')).json();
  assert.strictEqual(manifest.display, 'standalone');
  assert.ok(manifest.icons.some(i => i.sizes === '512x512') && manifest.icons.some(i => i.sizes === '192x192'));
  ok('manifest valide (icônes 192/512, standalone)');

  assert.deepStrictEqual(errors, [], 'aucune erreur JavaScript');
  await browser.close();
  server.close();
  console.log(`\n${step} étapes E2E OK — captures dans tests/screenshots/`);
})().catch(e => { console.error('✘', e); process.exit(1); });
