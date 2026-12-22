/*
 * Import de la feuille de notes Massar (« مطبوع نقط المراقبة المستمرة ») en PDF ou collée :
 * la liste de la classe (codes + noms arabes) est reconnue et fusionnée avec la liste existante.
 *   node tests/massar-feuille.test.js
 * Données fictives uniquement (noms et codes inventés).
 */
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8118;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');
const ELEVES = [['Z100000001', 'بناني فاطمة الزهراء'], ['Z100000002', 'العلوي يوسف'], ['Z100000099', 'الإدريسي سلمى']];

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  const before = call(g, { action: 'login', code: 'admin999' }).classes.filter(c => c.name === '2BACL-1')[0].students;
  // codes fictifs des deux premiers élèves existants
  call(g, { action: 'importEleves', code: 'admin999', classes: [{ classe: '2BACL-1', students: before.slice(0, 2).map((s, i) => ({ n: i + 1, name: s.name, massar: ELEVES[i][0] })) }] });
  const browser = await chromium.launch();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hodor-'));
  const pdf = path.join(tmp, 'FeuilleSaisieNotes.pdf');
  {
    const p = await browser.newPage();
    await p.setContent('<html dir="rtl"><body style="font-family:Arial">' +
      '<p>الأكاديمية : الدار البيضاء - سطات</p><p>مطبوع نقط المراقبة المستمرة</p><p>السنة الدراسية : 2026/2027</p>' +
      '<p>المستوى : الثانية باكالوريا آداب</p><p>القسم : 2BACL-1</p><p>الدورة : الدورة الأولى</p><p>المادة : اللغة الإسبانية</p>' +
      '<p>المراقبة المستمرة : الفرض الأول</p><table border="1"><tr><th>رقم التلميذ</th><th>اسم التلميذ</th><th>النقطة</th></tr>' +
      ELEVES.map(e => '<tr><td>' + e[0] + '</td><td>' + e[1] + '</td><td></td></tr>').join('') + '</table></body></html>');
    await p.pdf({ path: pdf, format: 'A4' });
    await p.close();
  }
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
    await page.click('.seg-btn[data-dir="Import"]');
    await page.setInputFiles('#impElFile', pdf);
    await page.waitForSelector('#impElGo', { timeout: 20000 });
    const cls = await page.$$eval('#impElOut [data-cl]', a => a.map(i => i.value));
    assert.deepStrictEqual(cls, ['2BACL-1']);
    assert.match(await page.textContent('#impElOut'), /Z100000099/);
    await page.screenshot({ path: path.join(SHOTS, 'massar-feuille-0-pdf.png') });
    ok('PDF Massar lu : classe 2BACL-1 et 3 élèves');
    await page.click('#impElGo');
    await page.waitForSelector('#impElOut .imp-ok');
    const st = call(g, { action: 'login', code: 'admin999' }).classes.filter(c => c.name === '2BACL-1')[0].students;
    assert.strictEqual(st.length, 3);
    assert.deepStrictEqual([st[0].name, st[0].ar, st[0].massar], [before[0].name, ELEVES[0][1], 'Z100000001']);
    assert.strictEqual(st[2].name, ELEVES[2][1]);
    ok('fusion : nom français gardé, nom arabe ajouté ; nouvel élève en arabe');

    await page.click('#impElOut summary, .imp-paste summary').catch(() => {});
    await page.evaluate(() => document.querySelector('#impElCard details').open = true);
    await page.fill('#impElPaste', 'مطبوع نقط المراقبة المستمرة\nالقسم : 2BACL-2\nالنقطة\tاسم التلميذ\tرقم التلميذ\n12\tالعلوي يوسف\tZ200000001\n\tبناني سارة\tZ200000002\n');
    await page.click('#impElPasteBtn');
    await page.waitForSelector('#impElGo');
    assert.deepStrictEqual(await page.$$eval('#impElOut [data-cl]', a => a.map(i => i.value)), ['2BACL-2']);
    ok('feuille Massar collée (copier depuis le PDF) reconnue');
    // professeur : feuille identique au modèle Massar, avec ses notes
    await page.goto(BASE);
    await page.evaluate(() => localStorage.clear());
    await page.goto(BASE);
    g.ss.getSheetByName('Professeurs').data[1][5] = 'Oui'; // M. Test a déjà choisi son code personnel
    await page.fill('#codeInput', 'prof1234');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenJour:not(.hidden)');
    await page.click('.tab[data-tab="Notes"]');
    await page.selectOption('#nClasse', '2BACL-1');
    await page.waitForSelector('#nOut input[data-cc="cc1"]');
    await page.fill('#nOut input[data-cc="cc1"] >> nth=0', '14.5');
    await page.selectOption('#nCtl', 'cc1');
    await ctx.addInitScript(() => {});
    await page.evaluate(() => { window.print = () => { window.__printed = 1; }; });
    await page.click('#nMassarPrint');
    await page.waitForFunction(() => window.__printed === 1);
    const ms = await page.textContent('#printArea');
    assert.match(ms, /مطبوع نقط المراقبة المستمرة/);
    assert.match(ms, /الثانية باكالوريا آداب/);
    assert.match(ms, /الفرض الأول/);
    assert.match(ms, /Z100000001/);
    assert.match(ms, /بناني فاطمة الزهراء/);
    assert.match(ms, /14,5/);
    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize({ width: 794, height: 1123 });
    await page.screenshot({ path: path.join(SHOTS, 'massar-feuille-1-impression.png') });
    await page.emulateMedia({ media: 'screen' });
    await page.setViewportSize({ width: 412, height: 846 });
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#nMassarXlsx')]);
    assert.match(dl.suggestedFilename(), /^FeuilleSaisieNotes_2BACL-1_CC1\.xlsx$/);
    ok('le professeur imprime la feuille au modèle Massar avec ses notes (et en Excel)');
    console.log('\n' + step + ' étapes feuille Massar OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
