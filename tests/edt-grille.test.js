/*
 * Emploi du temps en grille (classe, professeur, salle) pour la direction, et impression.
 *   node tests/edt-grille.test.js     (captures dans tests/screenshots/edt-grille-*.png)
 * Données fictives uniquement.
 */
'use strict';
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8099;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  const add = (jour, seance, classe, prof, salle) => assert.ok(call(g, { action: 'saveEdt', code: 'admin999', jour, seance, classe, prof, salle }).ok);
  add('Lundi', '08:00-09:00', '2BACL-1', 'M. Test', 'Salle 4');
  add('Lundi', '09:00-10:00', '2BACL-1', 'Mme Essai', 'Salle 9');
  add('Mardi', '14:00-15:00', '2BACL-1', 'M. Test', 'Salle 4');
  add('Lundi', '08:00-09:00', '2BACL-3', 'Mme Essai', 'Salle 9');
  add('Samedi', '10:00-11:00', '2BACL-2', 'M. Test', 'Labo');
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], locale: 'fr-FR' });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  await ctx.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
  let step = 0;
  const ok = m => console.log('✔ ' + (++step) + ' ' + m);
  const cells = () => page.$$eval('#grOut .gr-c', c => c.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
  try {
    await page.goto(BASE);
    await page.fill('#codeInput', 'admin999');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenDirection:not(.hidden)');
    await page.click('.seg-btn[data-dir="Edt"]');
    await page.waitForSelector('#grOut .gr-tab');
    await page.selectOption('#grSel', '2BACL-1');
    assert.deepStrictEqual((await cells()).sort(), ['Arabe Mme Essai Salle 9', 'Français M. Test Salle 4', 'Français M. Test Salle 4']);
    assert.match(await page.textContent('#grOut .gr-foot'), /3 heures/);
    await page.evaluate(() => document.querySelector('.grid-card').scrollIntoView());
    await page.evaluate(() => window.scrollBy(0, -80));
    await page.screenshot({ path: path.join(SHOTS, 'edt-grille-1-classe.png') });
    ok('grille d\'une classe : matière, professeur et salle à chaque heure');

    await page.click('#grMode [data-gr="prof"]');
    await page.selectOption('#grSel', 'M. Test');
    assert.deepStrictEqual((await cells()).sort(), ['2BACL-1 Français Salle 4', '2BACL-1 Français Salle 4', '2BACL-2 Français Labo']);
    await page.click('#grMode [data-gr="salle"]');
    await page.selectOption('#grSel', 'Salle 9');
    assert.deepStrictEqual((await cells()).sort(), ['2BACL-1 Mme Essai Arabe', '2BACL-3 Mme Essai Arabe']);
    ok('grille par professeur et par salle');

    await page.click('#grMode [data-gr="classe"]');
    await page.click('#grPrintAll');
    await page.waitForFunction(() => window.__printed >= 1);
    assert.strictEqual(await page.$$eval('#printArea .grp', x => x.length), 3);
    await page.click('#grPrint');
    await page.waitForFunction(() => window.__printed >= 2);
    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize({ width: 1123, height: 794 });
    await page.screenshot({ path: path.join(SHOTS, 'edt-grille-2-impression.png') });
    ok('impression A4 paysage : une classe, ou toutes (une page par classe)');
    console.log('\n' + step + ' étapes emploi du temps en grille OK');
  } catch (e) {
    console.error(e); process.exitCode = 1;
    await page.screenshot({ path: path.join(SHOTS, 'edt-grille-erreur.png') }).catch(() => {});
  } finally {
    await browser.close(); server.close();
  }
})();
