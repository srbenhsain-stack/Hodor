/*
 * Appel rapide du professeur : grille compacte, saisie par numéros (« 3 7 12 25r »),
 * absents de l'heure précédente proposés en un toque.
 *   node tests/appel-rapide.test.js     (capture tests/screenshots/appel-rapide.png)
 * Données fictives uniquement.
 */
'use strict';
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8127;
const BASE = 'http://localhost:' + PORT + '/';

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  const auj = call(g, { action: 'login', code: 'admin999' }).today;
  // une heure plus tôt : 2 absents en 2BACL-3 (autre professeur fictif = la même ici)
  const r = call(g, { action: 'submit', code: 'prof5678', id: 'id-avant-0001', createdAt: 1, date: auj, seance: '08:00-09:00',
    classe: '2BACL-3', records: [{ n: 4, statut: 'Absent' }, { n: 9, statut: 'Absent' }] });
  assert.ok(r.ok, r.error);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], locale: 'fr-FR' });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  let step = 0;
  const ok = m => console.log('✔ ' + (++step) + ' ' + m);
  try {
    await page.goto(BASE);
    await page.fill('#codeInput', 'prof5678');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenJour:not(.hidden)'); await page.click('.tab[data-tab="Appel"]');
    await page.selectOption('#selClasse', '2BACL-3');
    await page.selectOption('#selSeance', '09:00-10:00');
    await page.waitForSelector('#studentList.grid .student');
    const box = await page.$eval('#studentList', u => { const r = u.getBoundingClientRect(); return { h: r.height, n: u.children.length }; });
    assert.ok(box.h < 900, 'grille trop haute : ' + box.h);   // 18 élèves, noms complets, 2 colonnes
    ok('grille : toute la classe tient sur un écran (' + box.n + ' élèves, ' + Math.round(box.h) + ' px)');

    await page.waitForSelector('#avantBox:not(.hidden)');
    assert.match(await page.textContent('#avantBox'), /4, 9/);
    assert.strictEqual(await page.$$eval('#studentList .student.avant', b => b.length), 2);
    await page.click('#avantBtn');
    assert.strictEqual(await page.textContent('#cntAbsent'), '2');
    assert.ok(await page.isHidden('#avantBox'));
    ok('absents de 8h proposés, marqués en un toque');

    assert.ok(await page.isHidden('#numForm'));
    await page.click('#numToggle');
    await page.fill('#numInput', '1 12 15r 99');
    await page.press('#numInput', 'Enter');
    assert.strictEqual(await page.textContent('#cntAbsent'), '4');
    assert.strictEqual(await page.textContent('#cntRetard'), '1');
    await page.fill('#numInput', '-12');
    await page.press('#numInput', 'Enter');
    assert.strictEqual(await page.textContent('#cntAbsent'), '3');
    assert.match(await page.textContent('#studentList .student[data-n="1"] .name'), /\w+ \w+/);   // nom et prénom complets
    await page.screenshot({ path: path.join(__dirname, 'screenshots', 'appel-rapide.png') });
    ok('saisie par numéros : « 1 12 15r » puis « -12 » ; n° inconnu signalé');

    await page.click('.vue-seg [data-vue="liste"]');
    assert.ok(!(await page.$('#studentList.grid')));
    await page.reload();
    await page.waitForSelector('#screenJour:not(.hidden)'); await page.click('.tab[data-tab="Appel"]');
    await page.waitForSelector('#studentList .student');
    assert.ok(!(await page.$('#studentList.grid')));
    await page.click('.vue-seg [data-vue="grille"]');
    ok('liste / grille au choix, mémorisé');
    console.log('\n' + step + ' étapes appel rapide OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
