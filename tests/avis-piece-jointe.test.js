/*
 * La direction publie une note ministérielle avec sa pièce jointe (PDF) ; le professeur l'ouvre depuis l'accueil.
 *   node tests/avis-piece-jointe.test.js     (captures dans tests/screenshots/avis-pj-*.png)
 * Données fictives uniquement.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');

const PORT = 8113;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');

(async () => {
  const { server } = await start(PORT);
  const pdf = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hodor-')), 'Note-ministerielle-45-26.pdf');
  fs.writeFileSync(pdf, '%PDF-1.4\n% note fictive\n');
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], locale: 'fr-FR' });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  let step = 0;
  const ok = m => console.log('✔ ' + (++step) + ' ' + m);
  const login = async code => {
    await page.goto(BASE);
    await page.evaluate(() => localStorage.clear());
    await page.goto(BASE);
    await page.fill('#codeInput', code);
    await page.click('#loginBtn');
  };
  try {
    await login('admin999');
    await page.waitForSelector('#screenDirection:not(.hidden)');
    await page.click('.seg-btn[data-dir="Avis"]');
    await page.fill('#avMsg', 'Note ministérielle 45/26 : organisation des examens normalisés. Lire la pièce jointe.');
    await page.click('#avTypes [data-avt="Note ministérielle"]');
    await page.selectOption('#avPour', 'Professeurs');
    await page.setInputFiles('#avFile', pdf);
    await page.waitForSelector('#avFileDel');
    assert.match(await page.textContent('#avFileLbl'), /PDF joint/);
    await page.evaluate(() => document.getElementById('avMsg').scrollIntoView());
    await page.evaluate(() => window.scrollBy(0, -120));
    await page.screenshot({ path: path.join(SHOTS, 'avis-pj-0-direction.png') });
    await page.click('#avBtn');
    await page.waitForSelector('#avList [data-avfile]');
    assert.match(await page.textContent('#avList [data-avfile]'), /45-26\.pdf/);
    assert.match(await page.textContent('#avFileLbl'), /Joindre la note/);
    ok('la direction publie la note ministérielle avec son PDF');

    await login('prof5678');
    await page.waitForSelector('#avisBox .av-more, #avisBox [data-avfile]');
    if (await page.$('#avisBox .av-more')) await page.click('#avisBox .av-more');
    await page.waitForSelector('#avisBox [data-avfile]');
    await page.evaluate(() => document.getElementById('avisBox').scrollIntoView());
    await page.evaluate(() => window.scrollBy(0, -90));
    await page.screenshot({ path: path.join(SHOTS, 'avis-pj-1-prof.png') });
    ok('le professeur voit la note avec « Ouvrir la note jointe »');

    await page.click('#avisBox [data-avfile]');
    await page.waitForSelector('#certModal:not(.hidden) .cm-open');
    assert.match(await page.textContent('#cmBody'), /45-26\.pdf/);
    assert.match(await page.textContent('#cmTitle'), /Note ministérielle/);
    await page.screenshot({ path: path.join(SHOTS, 'avis-pj-2-ouverte.png') });
    ok('le professeur ouvre le PDF dans l\'application');
    console.log('\n' + step + ' étapes pièce jointe des avis OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
