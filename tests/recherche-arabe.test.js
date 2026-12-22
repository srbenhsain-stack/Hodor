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
    // liste Massar seulement en arabe (noms fictifs)
    assert.ok(call(g, { action: 'importEleves', code: 'admin999', classes: [{ classe: 'TCS-9', students: [
      { n: 1, name: 'بناني خديجة', massar: 'R100000011', prenomAr: 'خديجة' },
      { n: 2, name: 'الشرقاوي أيوب', massar: 'R100000012', prenomAr: 'أيوب' },
      { n: 3, name: 'التازي فاطمة الزهراء', massar: 'R100000013', prenomAr: 'فاطمة الزهراء' }] }] }).ok);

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
    // noms seulement en arabe, tapés en français
    const res = async q => { await page.fill('#elSearch', q); await page.waitForTimeout(150);
      return page.$$eval('#elResults li[data-n] b:first-child', x => x.map(e => e.textContent).filter(t => /[\u0600-\u06FF]/.test(t))); };
    assert.deepStrictEqual(await res('benani'), ['بناني خديجة']);
    assert.deepStrictEqual(await res('khadija bennani'), ['بناني خديجة']);
    assert.deepStrictEqual(await res('ayoub'), ['الشرقاوي أيوب']);
    assert.deepStrictEqual(await res('cherkaoui'), ['الشرقاوي أيوب']);
    assert.deepStrictEqual(await res('fatima zahra'), ['التازي فاطمة الزهراء']);
    assert.deepStrictEqual(await res('el tazi'), ['التازي فاطمة الزهراء']);
    await page.screenshot({ path: path.join(SHOTS, 'recherche-translit.png') });
    // Nom / Prénom séparés : « mar » → nom de famille d'abord (MARMAR), puis les prénoms (Maria)
    const np = await page.evaluate(() => {
      const rows = [['N°', 'Code Massar', 'Nom', 'Prénom'], ['1', 'R100000021', 'Alami', 'Maria'], ['2', 'R100000022', 'Marmar', 'Youssef']];
      return self.Hodor.elStudents(self.Hodor.elBlocks({ name: 'TCS-10', rows })[0]);
    });
    assert.deepStrictEqual(np[1], { n: 2, name: 'Marmar Youssef', massar: 'R100000022', prenom: 'Youssef' });
    assert.ok(call(g, { action: 'importEleves', code: 'admin999', classes: [{ classe: 'TCS-10', students: np }] }).ok);
    await page.click('#refreshBtn').catch(() => {});
    await page.evaluate(() => localStorage.clear());
    await page.goto(BASE);
    await page.fill('#codeInput', 'admin999');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenDirection:not(.hidden)');
    await page.fill('#elSearch', 'mar');
    await page.waitForSelector('#elResults li.el-grp');
    const txt = await page.$$eval('#elResults li', x => x.map(e => e.textContent));
    const iNom = txt.findIndex(t => /MARMAR Youssef/.test(t)), iPre = txt.findIndex(t => /ALAMI Maria/.test(t));
    assert.ok(iNom >= 0 && iPre > iNom, txt.join(' | '));
    assert.strictEqual(txt[0], 'Nom de famille');
    await page.screenshot({ path: path.join(SHOTS, 'recherche-nom-prenom.png') });
    ok('« mar » : MARMAR (nom de famille) d\'abord, puis Alami Maria (prénom)');
    ok('nom seulement en arabe, tapé en français : « benani » → بناني, « cherkaoui » → الشرقاوي');
    console.log('\n' + step + ' étapes recherche arabe / français OK');
  } catch (e) {
    console.error(e); process.exitCode = 1;
    await page.screenshot({ path: path.join(SHOTS, 'recherche-erreur.png') }).catch(() => {});
  } finally {
    await browser.close(); server.close();
  }
})();
