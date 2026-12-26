/*
 * Mauvais fichier dans « Emploi du temps » : bouton rouge « Retirer ce fichier », et « Effacer tout l'emploi du temps » (directeur).
 *   node tests/import-retirer.test.js   — données fictives.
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

const PORT = 8130;
(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  assert.ok(call(g, { action: 'saveEdt', code: 'admin999', jour: 'Lundi', seance: '08:00-09:00', classe: '2BACL-1', prof: 'M. Test' }).ok);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hodor-ret-'));
  const file = path.join(tmp, 'liste-eleves.xlsx');
  fs.writeFileSync(file, X.build([{ name: '2BACL-1', rows: [['N°', 'Nom et prénom', 'Code Massar'], [1, 'Élève Fictif', 'A100000001'], [2, 'Autre Fictif', 'A100000002']] }]));
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ ...devices['Galaxy S9+'], locale: 'fr-FR' })).newPage();
  page.on('dialog', d => d.type() === 'prompt' ? d.accept('effacer') : d.accept());
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  let step = 0;
  const ok = m => console.log('✔ ' + (++step) + ' ' + m);
  try {
    await page.goto('http://localhost:' + PORT + '/');
    await page.fill('#codeInput', 'admin999');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenDirection:not(.hidden)');
    await page.click('.seg-btn[data-dir="Import"]');
    await page.waitForFunction(() => /1 cours/.test(document.getElementById('impEdtStat').textContent));
    await page.setInputFiles('#impEdtFile', file);
    await page.waitForSelector('#impEdtOut .imp-clear');
    await page.evaluate(() => document.getElementById('impEdtCard').scrollIntoView());
    await page.screenshot({ path: path.join(__dirname, 'screenshots', 'import-retirer.png') });
    await page.click('#impEdtOut .imp-clear');
    assert.strictEqual((await page.innerHTML('#impEdtOut')).trim(), '');
    assert.strictEqual(g.ss.getSheetByName('Emploi du temps').data.length, 2);
    ok('mauvais fichier retiré d\'un clic, rien d\'importé ni d\'effacé');
    await page.click('#edtVider');
    await page.waitForFunction(() => /vide/.test(document.getElementById('impEdtStat').textContent));
    assert.strictEqual(g.ss.getSheetByName('Emploi du temps').data.length, 1);
    ok('directeur : « Effacer tout l\'emploi du temps » après confirmation EFFACER');
    console.log('\n' + step + ' étapes retirer / effacer OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
