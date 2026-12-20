/*
 * Contacts des parents (surveillance générale / directeur) : saisie, import collé, appel et WhatsApp, fiche, convocation.
 *   node tests/contacts.test.js     (captures dans tests/screenshots/contacts-*.png)
 * Données fictives uniquement.
 */
'use strict';
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8105;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  g.ss.getSheetByName('Professeurs').data.push(['surv222', 'Mme Surv', '', '*', 'Surveillant général', 'Oui']);
  g.ss.getSheetByName('Professeurs').data.push(['cens111', 'M. Censeur', '', '*', 'Censeur', 'Oui']);
  const st1 = call(g, { action: 'login', code: 'admin999' }).classes.filter(c => c.name === '2BACL-1')[0].students;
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
    await page.waitForSelector('#screenDirection:not(.hidden)');
  };
  try {
    await login('surv222');
    await page.click('.seg-btn[data-dir="Parents"]');
    await page.click('#parSeg [data-par="contacts"]');
    await page.waitForSelector('#pcList .pc-item');
    await page.selectOption('#pcClasse', '2BACL-1');
    await page.waitForFunction(() => /0\/\d+/.test(document.getElementById('pcStat').textContent));
    await page.click('#pcList .pc-item:first-child [data-pc]');
    await page.waitForSelector('#pcModal:not(.hidden)');
    await page.fill('#pcParent', 'Père exemple');
    await page.selectOption('#pcLien', 'Père');
    await page.fill('#pcTel1', '06 12 34 56 78');
    await page.fill('#pcRem', 'Appeler après 18h');
    await page.click('#pcSave');
    await page.waitForSelector('#pcList .pc-item:first-child .wa-btn');
    const wa = await page.getAttribute('#pcList .pc-item:first-child .wa-btn', 'href');
    assert.match(wa, /^https:\/\/wa\.me\/212612345678\?text=/);
    assert.match(decodeURIComponent(wa), /surveillance générale/);
    assert.strictEqual(await page.getAttribute('#pcList .pc-item:first-child .tel-btn', 'href'), 'tel:0612345678');
    ok('surveillance : ajout d\'un contact, boutons Appeler et WhatsApp');

    await page.click('#pcImp, .pc-imp summary');
    await page.fill('#pcPaste', st1[1].massar + '\tMère exemple\tMère\t0661000001\n2BACL-1;' + st1[2].n + ';Tuteur exemple;Tuteur;0670000002\nligne invalide');
    await page.click('#pcImpBtn');
    await page.waitForFunction(() => /2 contact/.test(document.getElementById('pcImpOut').textContent));
    await page.waitForFunction(() => /^3\//.test(document.getElementById('pcStat').textContent));
    await page.selectOption('#pcFiltre', 'sans');
    assert.strictEqual(await page.$$eval('#pcList .pc-item', x => x.length), st1.length - 3);
    await page.selectOption('#pcFiltre', '');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => document.getElementById('parSeg').scrollIntoView());
    await page.waitForTimeout(3500);
    await page.screenshot({ path: path.join(SHOTS, 'contacts-1-liste.png') });
    ok('import collé depuis Excel (Massar ou classe + N°), filtre « sans téléphone »');

    // convocation : téléphone et message WhatsApp
    call(g, { action: 'saveConvocation', code: 'surv222', classe: '2BACL-1', n: st1[0].n, motif: 'Absences non justifiées', dateRdv: '2026-12-22', heureRdv: '10:00' });
    await page.click('#parSeg [data-par="conv"]');
    await page.click('.seg-btn[data-dir="Jour"]');
    await page.click('.seg-btn[data-dir="Parents"]');
    await page.waitForSelector('#convList .conv-item .wa-btn');
    const wa2 = decodeURIComponent(await page.getAttribute('#convList .wa-btn', 'href'));
    assert.match(wa2, /22\/12\/2026 à 10:00/);
    assert.match(wa2, /الغياب غير المبرر/);
    await page.evaluate(() => document.querySelector('#convList .conv-item').scrollIntoView());
    await page.evaluate(() => window.scrollBy(0, -100));
    await page.screenshot({ path: path.join(SHOTS, 'contacts-2-convocation.png') });
    ok('convocation : téléphone des parents et message WhatsApp avec date et motif (arabe + français)');

    // fiche élève
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.fill('#elSearch', st1[0].massar);
    await page.waitForSelector('#elResults li[data-n]');
    await page.click('#elResults li[data-n]');
    await page.waitForSelector('#hFiche .pc-fiche .wa-btn');
    assert.match(await page.textContent('#hFiche .pc-fiche'), /Père exemple/);
    await page.evaluate(() => document.querySelector('#hFiche .pc-fiche').scrollIntoView());
    await page.screenshot({ path: path.join(SHOTS, 'contacts-3-fiche.png') });
    ok('fiche de l\'élève : parents avec Appeler / WhatsApp');

    // le censeur et les professeurs n'y ont pas accès
    assert.match(call(g, { action: 'contacts', code: 'cens111' }).error, /direction/);
    assert.match(call(g, { action: 'contacts', code: 'prof1234' }).error, /direction/);
    ok('censeur et professeurs : pas d\'accès aux téléphones');
    console.log('\n' + step + ' étapes contacts des parents OK');
  } catch (e) {
    console.error(e); process.exitCode = 1;
    await page.screenshot({ path: path.join(SHOTS, 'contacts-erreur.png') }).catch(() => {});
  } finally {
    await browser.close(); server.close();
  }
})();
