/*
 * Notes du professeur : import depuis un PDF, et dictée au micro (reconnaissance vocale simulée).
 *   node tests/notes-voix-pdf.test.js     (capture tests/screenshots/notes-dictee.png)
 * Données fictives uniquement.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');

const PORT = 8128;
const BASE = 'http://localhost:' + PORT + '/';

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  const studs = g.ss.getSheetByName('Élèves').data.filter(r => r[0] === '2BACL-3');
  const browser = await chromium.launch();
  // un PDF « relevé de notes » fictif : N°, Code Massar, nom, CC1, CC2
  const gen = await browser.newPage();
  await gen.setContent('<h3>Relevé de notes (exemple)</h3><table>' + studs.slice(0, 5).map((r, i) =>
    `<tr><td>${r[1]}</td><td>${r[3]}</td><td>${r[2]}</td><td>${12 + i},5</td><td>${15 - i}</td></tr>`).join('') + '</table>');
  const pdf = path.join(os.tmpdir(), 'notes-exemple.pdf');
  fs.writeFileSync(pdf, await gen.pdf({ format: 'A4' }));
  await gen.close();

  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], locale: 'fr-FR' });
  // reconnaissance vocale simulée : le test « parle » avec window.__dire('quatorze et demi')
  await ctx.addInitScript(() => {
    window.webkitSpeechRecognition = function () { window.__rec = this; };
    window.webkitSpeechRecognition.prototype.start = function () { this.on = true; };
    window.webkitSpeechRecognition.prototype.stop = function () { this.on = false; };
    window.SpeechRecognition = window.webkitSpeechRecognition;
    window.__dire = t => {
      const alt = [{ transcript: t }]; alt.isFinal = true;
      window.__rec.onresult({ resultIndex: 0, results: [alt] });
    };
  });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  let step = 0;
  const ok = m => console.log('✔ ' + (++step) + ' ' + m);
  try {
    await page.goto(BASE);
    await page.fill('#codeInput', 'prof5678');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenJour:not(.hidden)');
    await page.click('.tab[data-tab="Notes"]');
    await page.waitForSelector('#nOut input[data-cc]');

    await page.setInputFiles('#nFile', pdf);
    await page.waitForFunction(() => document.querySelector('#nOut input[data-n="5"][data-cc="cc2"]').value !== '');
    assert.strictEqual(await page.inputValue('#nOut input[data-n="1"][data-cc="cc1"]'), '12,5');
    assert.strictEqual(await page.inputValue('#nOut input[data-n="1"][data-cc="cc2"]'), '15');
    assert.strictEqual(await page.inputValue('#nOut input[data-n="5"][data-cc="cc1"]'), '16,5');
    assert.strictEqual(await page.inputValue('#nOut input[data-n="6"][data-cc="cc1"]'), '');
    ok('PDF : notes lues pour les 5 élèves (Code Massar), cases à vérifier en jaune');

    await page.selectOption('#nMicCc', 'cc1');
    await page.click('#nMic');
    await page.waitForSelector('#nMicBox:not(.hidden) .nt-mic-on');
    assert.match(await page.textContent('#nMicBox'), /N° 6/);                 // première case CC1 vide
    await page.evaluate(() => window.__dire('quatorze et demi'));
    assert.strictEqual(await page.inputValue('#nOut input[data-n="6"][data-cc="cc1"]'), '14,5');
    await page.evaluate(() => window.__dire('12'));
    assert.strictEqual(await page.inputValue('#nOut input[data-n="7"][data-cc="cc1"]'), '12');
    await page.evaluate(() => window.__dire('suivant'));
    await page.evaluate(() => window.__dire('dix-sept virgule 25'));
    assert.strictEqual(await page.inputValue('#nOut input[data-n="8"][data-cc="cc1"]'), '');
    assert.strictEqual(await page.inputValue('#nOut input[data-n="9"][data-cc="cc1"]'), '17,25');
    await page.evaluate(() => window.__dire('numéro 3'));
    await page.evaluate(() => window.__dire('vingt-cinq'));                    // pas une note sur 20
    assert.match(await page.textContent('#nMicBox'), /pas compris/);
    await page.evaluate(() => window.__dire('onze'));
    assert.strictEqual(await page.inputValue('#nOut input[data-n="3"][data-cc="cc1"]'), '11');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(__dirname, 'screenshots', 'notes-dictee.png') });
    await page.evaluate(() => window.__dire('stop'));
    assert.match(await page.textContent('#nMic'), /Dicter/);
    ok('dictée : « quatorze et demi », « 12 », « suivant », « numéro 3 », note > 20 refusée, « stop »');

    await page.click('#nSave');
    await page.waitForFunction(() => /remises le/.test(document.getElementById('nInfo').textContent));
    const notes = g.ss.getSheetByName('Notes').data.slice(1);
    assert.ok(notes.some(r => String(r[3]) === '6' && String(r[8]) === '14.5'), JSON.stringify(notes.slice(0, 2)));
    ok('notes dictées et importées remises à la direction');
    console.log('\n' + step + ' étapes notes (PDF, dictée) OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
