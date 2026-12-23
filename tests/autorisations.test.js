/*
 * Fenêtre « Élèves » de la surveillance : dispense d'EPS avec certificat, billet imprimable,
 * liste de la classe, et marque visible par le professeur à l'appel.
 *   node tests/autorisations.test.js     (captures tests/screenshots/autor-*.png)
 * Données fictives uniquement.
 */
'use strict';
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8126;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');
const PNG = path.join(__dirname, '..', 'icons', 'icon-192.png');

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  g.ss.getSheetByName('Professeurs').data.push(['surv222', 'Mme Surv', '', '2BACL-3', 'Surveillant général', 'Oui']);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], locale: 'fr-FR' });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  let step = 0;
  const ok = m => console.log('✔ ' + (++step) + ' ' + m);
  try {
    await page.goto(BASE);
    await page.fill('#codeInput', 'surv222');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenDirection:not(.hidden)');
    assert.ok(await page.isVisible('.seg-btn[data-dir="Autor"]'));
    await page.click('.seg-btn[data-dir="Autor"]');
    await page.waitForSelector('#auType option', { state: 'attached' });
    assert.deepStrictEqual(await page.$$eval('#auClasse option', o => o.map(x => x.value)), ['2BACL-3']);   // secteur
    await page.selectOption('#auEleve', '2');
    await page.selectOption('#auType', { index: 0 });
    await page.fill('#auAu', '2099-06-30');
    await page.fill('#auDetail', 'Certificat du Dr Exemple');
    await page.setInputFiles('#auFile', PNG);
    await page.click('#auBtn');
    await page.waitForSelector('#auList .au-item');
    assert.match(await page.textContent('#auList'), /Dispense d'EPS/);
    assert.ok(await page.isVisible('#auList [data-aupiece]'));
    assert.strictEqual(await page.$$eval('#auLOut .au-st .au-b', b => b.length), 1);
    await page.screenshot({ path: path.join(SHOTS, 'autor-1.png'), fullPage: true });
    ok('surveillant : dispense d\'EPS enregistrée avec le certificat, visible dans la liste de la classe');

    await page.click('#auList [data-auprint]');
    await page.waitForFunction(() => document.querySelectorAll('#printArea .au-doc').length === 2);
    await page.click('#auLOut .au-st:nth-child(2)');
    await page.waitForSelector('#hFiche .hist-t');
    assert.match(await page.textContent('#hFiche'), /Autorisations et dispenses \(1\)/);
    await page.evaluate(() => document.getElementById('histModal').classList.add('hidden'));
    ok('billet imprimable en 2 exemplaires ; la fiche de l\'élève montre la dispense');

    const ctx2 = await browser.newContext({ ...devices['Galaxy S9+'], locale: 'fr-FR' });
    const p2 = await ctx2.newPage();
    await p2.goto(BASE);
    await p2.fill('#codeInput', 'prof5678');
    await p2.click('#loginBtn');
    await p2.waitForSelector('#screenJour:not(.hidden)'); await p2.click('.tab[data-tab="Appel"]');
    await p2.selectOption('#selClasse', '2BACL-3');
    await p2.waitForSelector('#studentList .student');
    assert.match(await p2.textContent('#studentList .student[data-n="2"]'), /Dispensé EPS/);
    assert.strictEqual(await p2.$$eval('#studentList .st-autor', b => b.length), 1);
    await p2.screenshot({ path: path.join(SHOTS, 'autor-2-appel.png') });
    await ctx2.close();
    ok('professeur : l\'élève est marqué « 🩺 Dispensé EPS » à l\'appel');

    await page.click('#auList [data-audel]');
    await page.waitForSelector('#auList p.center');
    ok('suppression');
    console.log('\n' + step + ' étapes autorisations OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
