/*
 * Deux surveillants généraux avec chacun son secteur ; le censeur n'a ni absences ni notes.
 *   node tests/secteurs.test.js     (captures dans tests/screenshots/secteurs-*.png)
 * Données fictives uniquement.
 */
'use strict';
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8116;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  const P = g.ss.getSheetByName('Professeurs').data;
  P.push(['cens111', 'M. Censeur', '', '*', 'Censeur', 'Oui']);
  P.push(['surv111', 'Mme Surveillante Un', '', '*', 'Surveillant général', 'Oui']);
  P.push(['surv222', 'M. Surveillant Deux', '', '*', 'Surveillant général', 'Oui']);
  const today = call(g, { action: 'login', code: 'admin999' }).today;
  call(g, { action: 'submit', code: 'prof1234', id: 'id-sc-0000001', date: today, seance: '08:00-09:00', classe: '2BACL-1', records: [{ n: 1, statut: 'Absent' }] });
  call(g, { action: 'submit', code: 'prof5678', id: 'id-sc-0000002', date: today, seance: '08:00-09:00', classe: '2BACL-3', records: [{ n: 2, statut: 'Absent' }] });
  call(g, { action: 'saveEdt', code: 'admin999', jour: 'Lundi', seance: '10:00-11:00', classe: '2BACL-1', prof: 'M. Test', salle: 'Salle 7' });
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
  const secteur = async (name, classes) => {
    const item = page.locator('#profList .prof-item', { hasText: name });
    await item.locator('button', { hasText: 'Modifier' }).first().click();
    await page.waitForSelector('#profModal:not(.hidden)');
    assert.ok(await page.isHidden('#pmMatiere'));
    assert.ok(await page.isHidden('#pmClassesWrap'));               // « Tout le lycée » par défaut
    await page.click('#pmSectMode label:has(input[value="choix"])');
    assert.ok(await page.isVisible('#pmClassesWrap'));
    assert.match(await page.textContent('#pmClassesWrap'), /Secteur/);
    for (const c of classes) await page.check('#pmClasses input[value="' + c + '"]');
    await page.click('#pmSave');
    await page.waitForSelector('#profModal', { state: 'hidden' });
  };
  try {
    await login('admin999');
    await page.click('.seg-btn[data-dir="Profs"]');
    await page.waitForSelector('#profList .prof-item');
    await secteur('Mme Surveillante Un', ['2BACL-1', '2BACL-2']);
    await secteur('M. Surveillant Deux', ['2BACL-3']);
    await page.waitForFunction(() => /Secteur : 2BACL-3/.test(document.getElementById('profList').textContent));
    await page.locator('#profList .prof-item', { hasText: 'Surveillant' }).first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, 'secteurs-0-directeur.png') });
    ok('le directeur attribue un secteur à chaque surveillant général');

    await login('surv222');
    await page.waitForSelector('#dashSectInfo');
    assert.match(await page.textContent('#dashSectInfo'), /2BACL-3/);
    await page.waitForSelector('#dashList .dj-bar');
    await page.click('#dashList [data-djper="jour"]');
    await page.waitForSelector('#dashList .dj-mat');
    let txt = await page.textContent('#dashList');
    assert.match(txt, /2BACL-3/);
    assert.doesNotMatch(txt, /2BACL-1/);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, 'secteurs-1-surveillant2.png') });
    assert.strictEqual(await page.$$('#dashSect [data-sect]').then(x => x.length), 0);   // plus de bouton « Toutes les classes »
    // le serveur refuse les autres classes et ne les envoie pas
    assert.match(call(g, { action: 'retardEntree', code: 'surv222', classe: '2BACL-1', n: 1 }).error, /secteur/);
    assert.deepStrictEqual(call(g, { action: 'login', code: 'surv222' }).classes.map(c => c.name), ['2BACL-3']);
    assert.doesNotMatch(JSON.stringify(call(g, { action: 'dashboard', code: 'surv222' })), /2BACL-1/);
    await page.click('.tab[data-tab="Suivi"]');
    assert.strictEqual(await page.inputValue('#repNiveau'), '__sect');
    const cls = await page.$$eval('#repClasse option', o => o.map(x => x.value).filter(Boolean));
    assert.deepStrictEqual(cls, ['2BACL-3']);
    ok('le surveillant 2 ne voit et ne gère que son secteur (le serveur refuse les autres classes)');

    await login('cens111');
    assert.ok(await page.isHidden('.tab[data-tab="Suivi"]'));
    assert.ok(await page.isHidden('.seg-btn[data-dir="Notes"]'));
    assert.ok(await page.isHidden('#elSearchBox'));
    assert.ok(await page.isHidden('#feuilleBox'));
    await page.waitForSelector('#dashList .dj-bar');
    await page.click('#dashList [data-djper="jour"]');
    await page.waitForSelector('#dashList .dj-mat, #dashList p.center');
    assert.doesNotMatch(await page.textContent('#dashList'), /abs\./);
    assert.ok(await page.isHidden('.dj-abs'));                   // pas de liste d'absents pour le censeur
    await page.waitForSelector('#ceEdtCard:not(.hidden) #ceEdtOut .gr-tab');   // emploi du temps des professeurs en grille
    assert.match(await page.textContent('#ceEdtOut'), /2BACL-1[\s\S]*Salle 7/);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(() => document.getElementById('ceEdtCard').scrollIntoView());
    await page.screenshot({ path: path.join(SHOTS, 'secteurs-2-censeur.png') });
    ok('le censeur n\'a plus ni absences ni notes');
    console.log('\n' + step + ' étapes surveillants / censeur OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
