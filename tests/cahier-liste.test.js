/*
 * Censeur : cahier de textes en une seule liste colorée (non visé rouge, pas à jour jaune, incomplet bleu clair,
 * visé complet bleu foncé) ; directeur : répartition des classes aux professeurs.
 *   node tests/cahier-liste.test.js     (captures dans tests/screenshots/cahier-liste-*.png)
 * Données fictives uniquement.
 */
'use strict';
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8122;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  g.ss.getSheetByName('Professeurs').data.push(['cens111', 'M. Censeur', '', '*', 'Censeur', 'Oui']);
  const today = call(g, { action: 'login', code: 'admin999' }).today;
  const sub = (code, id, seance, classe, cahier) => call(g, { action: 'submit', code, id, date: today, seance, classe, records: [], cahier });
  sub('prof1234', 'id-cl-0000001', '08:00-09:00', '2BACL-1', 'Leçon 1 : le roman');
  sub('prof1234', 'id-cl-0000002', '09:00-10:00', '2BACL-2', 'Leçon 2 : la poésie');
  sub('prof1234', 'id-cl-0000003', '10:00-11:00', '2BACL-1', 'Exercices');
  sub('prof5678', 'id-cl-0000004', '08:00-09:00', '2BACL-3', '');
  call(g, { action: 'viserCahier', code: 'cens111', vise: true, etat: 'Complet', items: [{ date: today, seance: '09:00-10:00', classe: '2BACL-2' }] });
  call(g, { action: 'viserCahier', code: 'cens111', vise: true, etat: 'Incomplet', items: [{ date: today, seance: '10:00-11:00', classe: '2BACL-1' }] });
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
    await login('cens111');
    assert.ok(await page.isHidden('.tab[data-tab="Rapports"]'));
    assert.ok(await page.isHidden('.tab[data-tab="Suivi"]'));
    await page.click('.seg-btn[data-dir="Cahier"]');
    await page.waitForSelector('#cahOut .cl-row');
    const st = await page.$$eval('#cahOut .cl-row', r => r.map(x => x.className.replace('cl-row ', '')).sort());
    assert.deepStrictEqual(st, ['clair', 'fonce', 'jaune', 'rouge']);
    await page.evaluate(() => document.getElementById('cahOut').scrollIntoView());
    await page.evaluate(() => window.scrollBy(0, -90));
    await page.screenshot({ path: path.join(SHOTS, 'cahier-liste-0-censeur.png') });
    ok('une seule liste : rouge, jaune, bleu clair, bleu foncé');
    await page.click('#cahOut .cl-row.rouge [data-cah="vc"]');
    await page.waitForFunction(() => !document.querySelector('#cahOut .cl-row.rouge'));
    assert.strictEqual(await page.$$eval('#cahOut .cl-row.fonce', r => r.length), 2);
    ok('✔ en un geste : la séance devient « visé complet » (bleu foncé)');
    await page.click('.seg-btn[data-dir="Import"]');
    assert.ok(await page.isHidden('#impElCard'));
    assert.ok(await page.isVisible('#impEdtCard'));
    ok('le censeur n\'importe que l\'emploi du temps');

    await login('admin999');
    await page.click('.seg-btn[data-dir="Profs"]');
    await page.click('#profSeg [data-prs="classes"]');
    await page.waitForSelector('#rpClasses [data-rpc]');
    await page.click('#rpClasses [data-rpc="2BACL-3"]');
    await page.waitForSelector('#rpOut input[data-rpr]');
    await page.locator('#rpOut .rp-item', { hasText: 'M. Test' }).locator('input').check();
    await page.waitForFunction(() => /donnée à M\. Test/.test(document.getElementById('toast').textContent));
    const p = call(g, { action: 'profs', code: 'admin999' }).profs.filter(x => x.name === 'M. Test')[0];
    assert.ok(p.classes.indexOf('2BACL-3') >= 0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(SHOTS, 'cahier-liste-1-repartition.png') });
    ok('le directeur donne la classe 2BACL-3 à M. Test en cochant une case');
    console.log('\n' + step + ' étapes cahier en liste / répartition OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
