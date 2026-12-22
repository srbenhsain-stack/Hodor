/*
 * Fiche de l'élève : un rapport de comportement se marque « Traité » puis « Archiver » ;
 * archivé, il disparaît de la liste du directeur (il reste dans la fiche, rubrique archivés).
 *   node tests/rapport-fiche.test.js     (capture tests/screenshots/rapport-fiche-*.png)
 * Données fictives uniquement.
 */
'use strict';
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8125;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  const st = call(g, { action: 'login', code: 'admin999' }).classes.filter(c => c.name === '2BACL-1')[0].students[0];
  const today = call(g, { action: 'login', code: 'admin999' }).today;
  for (const [id, desc] of [['rap-fiche-0001', 'Bavardages répétés (exemple)'], ['rap-fiche-0002', 'Retard en classe (exemple)']]) {
    assert.ok(call(g, { action: 'saveRapport', code: 'prof5678', id, classe: '2BACL-1', n: st.n, date: today, heure: '10:00',
      type: 'Bavardage', gravite: 'Moyen', description: desc }).ok || true);
  }
  const raps = call(g, { action: 'rapports', code: 'admin999' }).rapports;
  if (raps.length < 2) {   // prof5678 n'a pas 2BACL-1 : la direction écrit les rapports
    for (const [id, desc] of [['rap-fiche-0001', 'Bavardages répétés (exemple)'], ['rap-fiche-0002', 'Retard en classe (exemple)']]) {
      const r = call(g, { action: 'saveRapport', code: 'admin999', id, classe: '2BACL-1', n: st.n, date: today, heure: '10:00',
        type: 'Bavardage', gravite: 'Moyen', description: desc });
      assert.ok(r.ok, JSON.stringify(r));
    }
  }
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], locale: 'fr-FR' });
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
    await page.fill('#elSearch', st.massar);
    await page.waitForSelector('#elResults li[data-n]');
    await page.click('#elResults li[data-n]');
    await page.waitForSelector('#hFiche .rap-item .rap-box');
    assert.strictEqual(await page.$$eval('#hRaps > .rap-item', r => r.length), 2);
    assert.match(await page.textContent('#hRaps h4'), /2 à traiter/);
    await page.click('#hRaps > .rap-item:first-of-type [data-rapf="Traité"]');
    await page.waitForSelector('#hRaps .rap-box.on');
    assert.match(await page.textContent('#hRaps h4'), /1 à traiter/);
    ok('fiche : case « Traité » cochée en un geste');
    const first = await page.$eval('#hRaps > .rap-item:first-of-type .rap-desc', e => e.textContent);
    await page.click('#hRaps > .rap-item:first-of-type [data-rapf="Archivé"]');
    await page.waitForSelector('#hRaps details.rap-arch');
    assert.strictEqual(await page.$$eval('#hRaps > .rap-item', r => r.length), 1);
    await page.evaluate(() => { document.querySelector('#hRaps details').open = true; document.getElementById('hRaps').scrollIntoView(); });
    await page.evaluate(() => window.scrollBy(0, -80));
    await page.screenshot({ path: path.join(SHOTS, 'rapport-fiche-0.png') });
    ok('« Archiver » : le rapport passe dans « Rapports archivés » de la fiche');

    await page.keyboard.press('Escape'); await page.evaluate(() => document.getElementById('histModal').classList.add('hidden'));
    await page.click('.tab[data-tab="Rapports"]');
    await page.waitForSelector('#rList .rap-item');
    const list = await page.$$eval('#rList .rap-desc', d => d.map(x => x.textContent));
    assert.ok(!list.includes(first), list.join(' | '));
    assert.strictEqual(list.length, 1);
    await page.selectOption('#rFiltre', 'Archivé');
    assert.deepStrictEqual(await page.$$eval('#rList .rap-desc', d => d.map(x => x.textContent)), [first]);
    ok('liste du directeur : le rapport archivé n\'apparaît plus (filtre « Archivé » pour le revoir)');
    console.log('\n' + step + ' étapes rapport traité / archivé OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
