/*
 * Le directeur importe la liste des professeurs (Excel) : comptes créés avec codes provisoires, fiches à découper.
 *   node tests/import-profs.test.js     (captures dans tests/screenshots/import-profs-*.png)
 * Données fictives uniquement.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8117;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  const csv = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hodor-')), 'profs.csv');
  fs.writeFileSync(csv, 'Nom;Prénom;Matière;Classes;Rôle\nBenali;Mohamed;Mathématiques;2BACL-1, 2BACL-2;\n' +
    'El Idrissi;Salma;Français;2BACL-3;\nAmrani;Karim;;2BACL-1;Surveillant général\n');
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], locale: 'fr-FR' });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  let printed = 0;
  await page.exposeFunction('__printed', () => { printed++; });
  await ctx.addInitScript(() => { window.print = () => window.__printed(); });
  let step = 0;
  const ok = m => console.log('✔ ' + (++step) + ' ' + m);
  try {
    await page.goto(BASE);
    await page.fill('#codeInput', 'admin999');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenDirection:not(.hidden)');
    await page.click('.seg-btn[data-dir="Import"]');
    await page.waitForSelector('#impPrCard:not(.hidden)');
    await page.setInputFiles('#impPrFile', csv);
    await page.waitForSelector('#impPrGo');
    assert.match(await page.textContent('#impPrOut'), /3 personnes/);
    await page.click('#impPrGo');
    await page.waitForSelector('#impPrPrint');
    const txt = await page.textContent('#impPrRes');
    assert.match(txt, /mbenali@01/);
    assert.match(txt, /selidrissi@02/);
    assert.match(txt, /kamrani@03/);
    await page.evaluate(() => document.getElementById('impPrCard').scrollIntoView());
    await page.screenshot({ path: path.join(SHOTS, 'import-profs-0-codes.png') });
    ok('3 comptes créés avec les codes initiale + nom @ 01, 02, 03');
    await page.click('#impPrPrint');
    await page.waitForFunction(() => document.querySelectorAll('#printArea .pr-fiche').length === 3);
    for (let i = 0; i < 20 && !printed; i++) await page.waitForTimeout(100);
    assert.strictEqual(printed, 1);
    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize({ width: 794, height: 1123 });
    await page.screenshot({ path: path.join(SHOTS, 'import-profs-1-fiches.png') });
    await page.emulateMedia({ media: 'screen' });
    ok('fiches à découper imprimées');
    const l = call(g, { action: 'login', code: 'mbenali@01' });
    assert.strictEqual(l.prof.mustChange, true);
    assert.deepStrictEqual(l.classes.map(c => c.name), ['2BACL-1', '2BACL-2']);
    ok('le professeur se connecte avec son code provisoire');
    console.log('\n' + step + ' étapes import des professeurs OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
