/*
 * Liste « لائحة التلاميذ » au format Massar : import (النسب / الإسم / النوع / تاريخ الإزدياد / مكان الازدياد),
 * puis export Excel et impression identiques au modèle.
 *   node tests/listes-massar.test.js     (captures tests/screenshots/listes-massar-*.png)
 * Élèves fictifs uniquement.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const X = require('../js/xlsx.js').HodorXLSX;

const PORT = 8124;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hodor-lst-'));

const FAKE = [
  ['X100000001', 'المثالي', 'عبد الكريم', 'ذكر', '2008-01-15', 'مدينة الاختبار'],
  ['X100000002', 'عبد التجربة', 'سلمى', 'أنثى', '2007-12-03', 'قرية النموذج'],
  ['X100000003', 'الافتراضي', 'نور الهدى', 'أنثى', '2008-05-20', '']
];

(async () => {
  const rows = [[], ['', '', '', 'لائحة التلاميذ'], [],
    ['الأكاديمية:', '', 'أكاديمية تجريبية', '', '', 'الجماعة:', 'جماعة تجريبية'],
    [' : المديرية الإقليمية', '', 'مديرية تجريبية', '', '', 'المؤسسة:', 'ثانوية تجريبية'],
    ['   : المستوى', '', 'الأولى باكالوريا آداب', '', '', 'السنة الدراسية:', '2025/2026'],
    ['   : القسم', '', '1BACL-7'], [],
    ['ر.ت', 'الرمز', 'النسب ', 'الإسم', 'النوع', 'تاريخ الإزدياد', 'مكان الازدياد']];
  FAKE.forEach((f, i) => rows.push([i + 1, ...f]));
  const file = path.join(TMP, 'liste-fictive.xlsx');
  fs.writeFileSync(file, X.build([{ name: 'Sheet1', rows }]));

  const { server, state } = await start(PORT);
  const g = state.gas;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], acceptDownloads: true, locale: 'fr-FR' });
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
    await page.click('.seg-btn[data-dir="Import"]');
    await page.setInputFiles('#impElFile', file);
    await page.waitForSelector('#impElGo');
    assert.strictEqual(await page.$eval('#impElOut [data-cl]', i => i.value), '1BACL-7');
    assert.match(await page.textContent('#impElOut'), /3 élèves/);
    await page.click('#impElGo');
    await page.waitForSelector('#impElOut .imp-ok');
    const el = g.ss.getSheetByName('Élèves').data.filter(r => r[0] === '1BACL-7').map(r => r.map(String));
    assert.deepStrictEqual(el[1], ['1BACL-7', '2', 'عبد التجربة سلمى', 'X100000002', '', 'أنثى', '2007-12-03', 'قرية النموذج', 'سلمى', '']);
    ok('liste Massar importée : classe lue dans l\'en-tête, sexe, naissance et lieu gardés');

    await page.waitForFunction(() => document.querySelector('#expElClasse option[value="1BACL-7"]') ||
      [...document.querySelectorAll('#expElClasse option')].some(o => o.textContent === '1BACL-7'), null, { timeout: 15000 }).catch(() => {});
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#expElBtn')]);
    const b64 = fs.readFileSync(await dl.path()).toString('base64');
    const book = await page.evaluate(b => HodorXLSX.read(Uint8Array.from(atob(b), c => c.charCodeAt(0)).buffer), b64);
    const sh = book.find(s => s.name === '1BACL-7');
    const flat = sh.rows.map(r => (r || []).map(v => v == null ? '' : String(v)));
    assert.strictEqual(flat[1][1], 'لائحة التلاميذ');
    assert.deepStrictEqual(flat[6].slice(0, 2), ['القسم :', '1BACL-7']);
    assert.deepStrictEqual(flat[8], ['ر.ت', 'الرمز', 'النسب', 'الإسم', 'النوع', 'تاريخ الإزدياد', 'مكان الازدياد']);
    assert.deepStrictEqual(flat[10], ['2', 'X100000002', 'عبد التجربة', 'سلمى', 'أنثى', '2007-12-03', 'قرية النموذج']);
    ok('Excel exporté au même modèle (النسب « عبد التجربة » et الإسم « سلمى » bien séparés)');

    // niveau / filière / option déduits du nom des classes
    const info = await page.evaluate(() => ['TCS-1', 'TCSF-2', 'TCL-3', '1BACSEXP-1', '1BACSEXPF-2', '1BACL-1', '1BACSH-2', '2BACPC-1', '2BACPCF-2',
      '2BACSVT-1', '2BACSVT-BIOF-2', '2BACSM-1', '2BACSMA-1', '2BACSMBF-2', '2BACSM-A-3', '2BACL-1', '2BACSH-1', '2BACSE-1'].map(c => [c, Object.values(self.Hodor.classeInfo(c)).join(' / ')]));
    const I = Object.fromEntries(info);
    assert.strictEqual(I['TCS-1'], 'Tronc commun / Tronc commun Sciences / Option arabe');
    assert.strictEqual(I['TCSF-2'], 'Tronc commun / Tronc commun Sciences / Option française');
    assert.strictEqual(I['TCL-3'], 'Tronc commun / Tronc commun Lettres et Sciences Humaines / Sans option de langue');
    assert.strictEqual(I['1BACSEXP-1'], '1re année Bac / Sciences Expérimentales / Option arabe');
    assert.strictEqual(I['1BACSEXPF-2'], '1re année Bac / Sciences Expérimentales / Option française');
    assert.strictEqual(I['1BACSH-2'], '1re année Bac / Lettres et Sciences Humaines – Option Sciences Humaines / Sans option de langue');
    assert.strictEqual(I['2BACPCF-2'], '2e année Bac / Sciences Physiques (PC) / Option française');
    assert.strictEqual(I['2BACSVT-BIOF-2'], '2e année Bac / Sciences de la Vie et de la Terre (SVT) / Option française');
    assert.strictEqual(I['2BACSM-1'], '2e année Bac / Sciences Mathématiques / Option arabe');
    assert.strictEqual(I['2BACSE-1'], '2e année Bac / Sciences Économiques et Gestion / Option arabe');
    assert.strictEqual(I['2BACSMA-1'], '2e année Bac / Sciences Mathématiques A (SM-A) / Option arabe');
    assert.strictEqual(I['2BACSMBF-2'], '2e année Bac / Sciences Mathématiques B (SM-B) / Option française');
    assert.strictEqual(I['2BACSM-A-3'], '2e année Bac / Sciences Mathématiques A (SM-A) / Option arabe');
    assert.strictEqual(I['2BACL-1'], '2e année Bac / Lettres et Sciences Humaines – Option Lettres / Sans option de langue');

    // filtres en cascade
    await page.selectOption('#expNiv', '2e année Bac');
    const fil = await page.$$eval('#expFil option', o => o.map(x => x.textContent));
    assert.deepStrictEqual(fil, ['Toutes les filières', 'Lettres et Sciences Humaines – Option Lettres']);
    assert.deepStrictEqual(await page.$$eval('#expElClasse option', o => o.map(x => x.value)), ['', '2BACL-1', '2BACL-2', '2BACL-3']);
    await page.selectOption('#expNiv', '1re année Bac');
    assert.deepStrictEqual(await page.$$eval('#expElClasse option', o => o.map(x => x.value)), ['', '1BACL-7']);
    await page.evaluate(() => document.getElementById('expElFiltres').scrollIntoView()); await page.evaluate(() => window.scrollBy(0, -160));
    await page.screenshot({ path: path.join(SHOTS, 'listes-massar-1-filtres.png') });
    ok('filtres Niveau → Filière → Option → Classe');
    await page.selectOption('#expElClasse', '1BACL-7');
    await page.click('#expElPrint');
    await page.waitForSelector('#printArea .lst', { state: 'attached' });
    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize({ width: 794, height: 1123 });
    await page.screenshot({ path: path.join(SHOTS, 'listes-massar-0-impression.png') });
    assert.strictEqual(await page.$$eval('#printArea .lst-tab tbody tr', r => r.length), 3);
    ok('impression « لائحة التلاميذ » : une page par classe');
    console.log('\n' + step + ' étapes listes Massar OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
