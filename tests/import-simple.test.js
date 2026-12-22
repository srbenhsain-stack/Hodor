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
    fill(sh, '08:00-09:00', 'Lundi', '2BACL-1 Salle 3');
    fill(sh, '09:00-10:00', 'Mardi', '2BACL-2');
    const sh2 = model.find(s => s.name === 'Mme Essai');
    fill(sh2, '10:00-11:00', 'Jeudi', '2BACL-3 Labo');
    const file = path.join(TMP, 'edt-rempli.xlsx');
    fs.writeFileSync(file, X.build(model.map(s => ({ name: s.name, rows: s.rows.map(r => (r || []).map(v => v == null ? '' : v)) }))));
    await page.setInputFiles('#impEdtFile', file);
    await page.waitForSelector('#impEdtRes .imp-ok');
    assert.match(await page.textContent('#impEdtRes'), /3 cours valides/);
    assert.ok(await page.isEnabled('#impEdtGo'));
    await page.evaluate(() => document.getElementById('impEdtCard').scrollIntoView());
    await page.screenshot({ path: path.join(SHOTS, 'import-simple-0-grille.png') });
    ok('grille relue et vérifiée toute seule : 3 cours');
    await page.click('#impEdtGo');
    await page.waitForSelector('#impEdtRes .imp-ok >> text=importés');
    const edt = g.ss.getSheetByName('Emploi du temps').data.slice(1).map(r => r.slice(0, 5).join('|')).sort();
    assert.deepStrictEqual(edt, ['Jeudi|10:00-11:00|2BACL-3|Mme Essai|Labo', 'Lundi|08:00-09:00|2BACL-1|M. Test|Salle 3',
      'Mardi|09:00-10:00|2BACL-2|M. Test|']);
    await page.waitForFunction(() => /3 cours/.test(document.getElementById('impEdtStat').textContent));
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => document.getElementById('dirImport').scrollIntoView());
    await page.screenshot({ path: path.join(SHOTS, 'import-simple-1-etapes.png') });
    ok('importé : salles comprises ; l\'étape 3 passe au vert');
    console.log('\n' + step + ' étapes import simplifié OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
