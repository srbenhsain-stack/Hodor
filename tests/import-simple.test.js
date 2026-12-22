/*
 * Importer en 3 étapes : état de chaque étape, modèle d'emploi du temps en grille (une feuille par professeur),
 * relecture de la grille remplie, vérification automatique puis import.
 *   node tests/import-simple.test.js     (capture tests/screenshots/import-simple-*.png)
 * Données fictives uniquement.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');
const X = require('../js/xlsx.js').HodorXLSX;

const PORT = 8123;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hodor-grid-'));

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], acceptDownloads: true, locale: 'fr-FR' });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  let step = 0;
  const ok = m => console.log('✔ ' + (++step) + ' ' + m);
  try {
    await page.goto(BASE);
    await page.fill('#codeInput', 'admin999');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenDirection:not(.hidden)');
    await page.click('.seg-btn[data-dir="Import"]');
    await page.waitForFunction(() => /professeur/.test(document.getElementById('impPrStat').textContent));
    assert.match(await page.textContent('#impElStat'), /✓ 3 classe/);
    assert.match(await page.textContent('#impEdtStat'), /À faire/);
    ok('chaque étape dit ce qui est fait (vert) et ce qui reste (orange)');

    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#impEdtModel')]);
    const b64 = fs.readFileSync(await dl.path()).toString('base64');
    const model = await page.evaluate(b => HodorXLSX.read(Uint8Array.from(atob(b), c => c.charCodeAt(0)).buffer), b64);
    const names = model.map(s => s.name);
    assert.ok(names.includes('M. Test') && names.includes('Mme Essai'), names.join());
    const sh = model.find(s => s.name === 'M. Test');
    assert.match(String(sh.rows[0][0]), /Professeur : M\. Test/);
    assert.deepStrictEqual(sh.rows[3].slice(0, 3).map(String), ['Séance', 'Lundi', 'Mardi']);
    ok('le modèle a une grille par professeur, déjà nommée');

    // le directeur remplit la grille (cases « classe salle »)
    const fill = (s, seance, jour, v) => {
      const r = s.rows.find(x => String(x[0]) === seance);
      r[s.rows[3].map(String).indexOf(jour)] = v;
    };
    fill(sh, '08:00-09:00', 'Lundi', '2BACL-1 / Salle 3');
    fill(sh, '09:00-10:00', 'Mardi', '2BACL-2');
    const sh2 = model.find(s => s.name === 'Mme Essai');
    fill(sh2, '10:00-11:00', 'Jeudi', '2BACL-3 Labo');
    fill(sh2, '11:00-12:00', 'Samedi', '2BACL-1 1');
    const file = path.join(TMP, 'edt-rempli.xlsx');
    fs.writeFileSync(file, X.build(model.map(s => ({ name: s.name, rows: s.rows.map(r => (r || []).map(v => v == null ? '' : v)) }))));
    await page.setInputFiles('#impEdtFile', file);
    await page.waitForSelector('#impEdtRes .imp-ok');
    assert.match(await page.textContent('#impEdtRes'), /4 cours valides/);
    assert.ok(await page.isEnabled('#impEdtGo'));
    await page.evaluate(() => document.getElementById('impEdtCard').scrollIntoView());
    await page.screenshot({ path: path.join(SHOTS, 'import-simple-0-grille.png') });
    ok('grille relue et vérifiée toute seule : 4 cours (« 2BACL-1 1 » = classe 2BACL-1, salle 1)');
    await page.click('#impEdtGo');
    await page.waitForSelector('#impEdtRes .imp-ok >> text=importés');
    const edt = g.ss.getSheetByName('Emploi du temps').data.slice(1).map(r => r.slice(0, 5).join('|')).sort();
    assert.deepStrictEqual(edt, ['Jeudi|10:00-11:00|2BACL-3|Mme Essai|Labo', 'Lundi|08:00-09:00|2BACL-1|M. Test|Salle 3',
      'Mardi|09:00-10:00|2BACL-2|M. Test|', 'Samedi|11:00-12:00|2BACL-1|Mme Essai|1']);
    await page.waitForFunction(() => /4 cours/.test(document.getElementById('impEdtStat').textContent));
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => document.getElementById('dirImport').scrollIntoView());
    await page.screenshot({ path: path.join(SHOTS, 'import-simple-1-etapes.png') });
    ok('importé : salles comprises ; l\'étape 3 passe au vert');

    // PDF d'un horaire (fictif) : grille, nom approximatif du professeur, matière dans les cases
    const pp = await ctx.newPage();
    await pp.setContent('<h2>Emploi du temps — Professeur : Test</h2><table border="1" cellpadding="8" style="border-collapse:collapse;font:14px sans-serif">' +
      '<tr><th>Heure</th><th>Lundi</th><th>Mardi</th><th>Mercredi</th><th>Jeudi</th><th>Vendredi</th><th>Samedi</th></tr>' +
      '<tr><td>08:00-09:00</td><td>Français<br>2BACL-1 Salle 5</td><td></td><td>2BACL-2</td><td></td><td></td><td></td></tr>' +
      '<tr><td>09:00-10:00</td><td></td><td>2BACL-1 Labo</td><td></td><td></td><td></td><td></td></tr></table>');
    const pdf = path.join(TMP, 'horaire-test.pdf');
    await pp.pdf({ path: pdf, format: 'A4', landscape: true });
    await pp.close();
    await page.setInputFiles('#impEdtFile', pdf);
    await page.waitForSelector('#impEdtRes p', { timeout: 30000 });
    assert.strictEqual(await page.$eval('#impEdtOut select[data-gprof]', s => s.value), 'M. Test');
    assert.match(await page.textContent('#impEdtRes'), /3 cours valides/);
    await page.click('#impEdtGo');
    await page.waitForSelector('#impEdtRes .imp-ok >> text=importés');
    const edt2 = g.ss.getSheetByName('Emploi du temps').data.slice(1).map(r => r.slice(0, 5).join('|')).sort();
    assert.deepStrictEqual(edt2, ['Jeudi|10:00-11:00|2BACL-3|Mme Essai|Labo', 'Lundi|08:00-09:00|2BACL-1|M. Test|Salle 5',
      'Mardi|09:00-10:00|2BACL-1|M. Test|Labo', 'Mercredi|08:00-09:00|2BACL-2|M. Test|', 'Samedi|11:00-12:00|2BACL-1|Mme Essai|1']);
    ok('PDF lu : « Test » reconnu comme M. Test, matière ignorée ; Mme Essai n\'a pas bougé');

    // le professeur envoie la photo de son emploi du temps (Compte)
    g.ss.getSheetByName('Professeurs').data.forEach(r => { if (r[1] === 'Mme Essai') r[5] = 'Oui'; });
    const pp2 = await ctx.newPage();
    await pp2.goto(BASE);
    await pp2.evaluate(() => localStorage.clear());
    await pp2.goto(BASE);
    await pp2.fill('#codeInput', 'prof5678');
    await pp2.click('#loginBtn');
    await pp2.waitForSelector('#tabbar:not(.hidden)');
    await pp2.click('.tab[data-tab="Compte"]');
    await pp2.waitForSelector('#myHorCard:not(.hidden)');
    await pp2.waitForFunction(() => /Pas encore/.test(document.getElementById('myHorStat').textContent));
    const png = await pp2.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 300; const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, 600, 300); x.fillStyle = '#000'; x.font = '28px sans-serif';
      x.fillText('Horaire (exemple) : Jeudi 10h 2BACL-3 Labo', 10, 60); return c.toDataURL('image/png').split(',')[1]; });
    await pp2.setInputFiles('#myHorFile', { name: 'horaire.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await pp2.waitForFunction(() => /Envoyé le/.test(document.getElementById('myHorStat').textContent));
    await pp2.screenshot({ path: path.join(SHOTS, 'import-simple-3-prof-envoie.png') });
    await pp2.close();
    assert.strictEqual(g.ss.getSheetByName('Horaires déposés').data.length, 2);
    ok('le professeur envoie la photo de son emploi du temps depuis « Compte »');

    // saisie à la main : la photo du professeur s'affiche toute seule, fixée en haut
    await page.click('#msOpen summary');
    await page.waitForSelector('#msProf option[value="Mme Essai"]', { state: 'attached' });
    assert.match(await page.$eval('#msProf option[value="Mme Essai"]', o => o.textContent), /📎/);
    await page.selectOption('#msProf', 'Mme Essai');
    await page.waitForSelector('#msPhotoBox img');
    assert.match(await page.textContent('#msPhotoBox'), /Envoyé par Mme Essai/);
    assert.strictEqual(await page.$eval('#msPhotoBox', e => getComputedStyle(e).position), 'sticky');
    const cell = (j, se) => '#msGrid select[data-j="' + j + '"][data-s="' + se + '"]';
    const salle = (j, se) => '#msGrid .ms-row:has(select[data-j="' + j + '"][data-s="' + se + '"]) [data-salle]';
    assert.strictEqual(await page.inputValue(cell('Jeudi', '10:00-11:00')), '2BACL-3');
    assert.strictEqual(await page.inputValue(salle('Jeudi', '10:00-11:00')), 'Labo');
    await page.selectOption(cell('Lundi', '08:00-09:00'), '2BACL-1');   // conflit avec M. Test
    await page.click('#msGrid [data-msday="Vendredi"]');
    await page.fill(salle('Vendredi', '14:00-15:00'), '7');               // salle sans classe
    await page.click('#msSave');
    await page.waitForFunction(() => document.querySelectorAll('#msGrid .bad').length === 2);
    assert.strictEqual(await page.$$eval('#msGrid .bad', a => a.length), 2);
    await page.evaluate(() => document.getElementById('msGrid').scrollIntoView()); await page.evaluate(() => window.scrollBy(0, -60));
    await page.screenshot({ path: path.join(SHOTS, 'import-simple-2-saisie.png') });
    await page.selectOption(cell('Lundi', '08:00-09:00'), '');
    await page.click('#msGrid [data-msday="Vendredi"]');
    await page.selectOption(cell('Vendredi', '14:00-15:00'), '2BACL-3');
    await page.click('#msSave');
    await page.waitForSelector('#msRes .imp-ok');
    const edt3 = g.ss.getSheetByName('Emploi du temps').data.slice(1).filter(r => r[3] === 'Mme Essai').map(r => r.slice(0, 5).join('|')).sort();
    assert.deepStrictEqual(edt3, ['Jeudi|10:00-11:00|2BACL-3|Mme Essai|Labo', 'Samedi|11:00-12:00|2BACL-1|Mme Essai|1', 'Vendredi|14:00-15:00|2BACL-3|Mme Essai|7']);
    ok('saisie à la main : cases fausses en rouge, corrigées puis enregistrées');
    console.log('\n' + step + ' étapes import simplifié OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
