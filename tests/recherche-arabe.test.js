/*
 * Noms en arabe et en français (listes Massar) : import et recherche d'élève dans les deux langues.
 *   node tests/recherche-arabe.test.js     (captures dans tests/screenshots/recherche-*.png)
 * Données fictives uniquement.
 */
'use strict';
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8112;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], locale: 'fr-FR' });
  const page = await ctx.newPage();
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  let step = 0;
  const ok = m => console.log('✔ ' + (++step) + ' ' + m);
  try {
    await page.goto(BASE);
    // 1. une liste type Massar : colonnes en arabe et en français
    const st = await page.evaluate(() => {
      const rows = [
        ['القسم : TCS-7'],
        ['ر.ت', 'رمز التلميذ', 'النسب', 'الاسم', 'Nom', 'Prénom'],
        ['1', 'R100000001', 'العلوي', 'كريم', 'Alaoui', 'Karim'],
        ['2', 'R100000002', 'بناني', 'سلمى', 'Bennani', 'Salma'],
        ['3', 'R100000003', 'الإدريسي', 'يوسف', 'El Idrissi', 'Youssef']
      ];
      const b = self.Hodor.elBlocks({ name: 'Feuil1', rows })[0];
      return { classe: b.classe, st: self.Hodor.elStudents(b) };
    });
    assert.strictEqual(st.classe, 'TCS-7');
    assert.deepStrictEqual(st.st[0], { n: 1, name: 'Alaoui Karim', massar: 'R100000001', ar: 'العلوي كريم', prenomAr: 'كريم' });
    assert.strictEqual(st.st[2].name, 'El Idrissi Youssef');
    // liste uniquement en arabe : le nom arabe devient le nom principal
    const onlyAr = await page.evaluate(() => {
      const b = self.Hodor.elBlocks({ name: 'TCS-8', rows: [['ر.ت', 'رمز التلميذ', 'النسب', 'الاسم'], ['1', 'R100000009', 'المريني', 'هند']] })[0];
      return self.Hodor.elStudents(b);
    });
    assert.deepStrictEqual(onlyAr, [{ n: 1, name: 'المريني هند', massar: 'R100000009', prenomAr: 'هند' }]);
    ok('import Massar : nom français + nom arabe reconnus (ou arabe seul)');

    assert.ok(call(g, { action: 'importEleves', code: 'admin999', classes: [{ classe: 'TCS-7', students: st.st }] }).ok);

    // 2. recherche en arabe et en français
    await page.evaluate(() => localStorage.clear());
    await page.goto(BASE);
    await page.fill('#codeInput', 'admin999');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenDirection:not(.hidden)');
    await page.fill('#elSearch', 'العلوي');
    await page.waitForSelector('#elResults li[data-n]');
    assert.match(await page.textContent('#elResults'), /Alaoui Karim.*العلوي كريم.*TCS-7/s);
    await page.screenshot({ path: path.join(SHOTS, 'recherche-arabe.png') });
    await page.fill('#elSearch', 'alaoui');
    await page.waitForFunction(() => /العلوي كريم/.test(document.getElementById('elResults').textContent));
    await page.fill('#elSearch', 'سلمى');
    await page.waitForFunction(() => /Bennani Salma/.test(document.getElementById('elResults').textContent));
    await page.fill('#elSearch', 'الادريسي'); // sans hamza : trouve « الإدريسي »
    await page.waitForFunction(() => /El Idrissi Youssef/.test(document.getElementById('elResults').textContent));
    await page.fill('#elSearch', 'idrissi');
    await page.waitForFunction(() => /El Idrissi Youssef/.test(document.getElementById('elResults').textContent));
    await page.screenshot({ path: path.join(SHOTS, 'recherche-francais.png') });
    ok('recherche : par le nom en arabe ou en français, les deux noms affichés');
    console.log('\n' + step + ' étapes recherche arabe / français OK');
  } catch (e) {
    console.error(e); process.exitCode = 1;
    await page.screenshot({ path: path.join(SHOTS, 'recherche-erreur.png') }).catch(() => {});
  } finally {
    await browser.close(); server.close();
  }
})();
