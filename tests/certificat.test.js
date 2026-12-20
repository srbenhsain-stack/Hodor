/*
 * Certificat médical : le professeur envoie une photo depuis l'application, la direction le voit et le valide.
 *   node tests/certificat.test.js     (captures dans tests/screenshots/certificat-*.png)
 * Données fictives uniquement (image d'exemple dessinée par le test).
 */
'use strict';
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8107;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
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
  };
  try {
    // image d'exemple (fictive) dessinée dans le navigateur
    await page.goto(BASE);
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 900; c.height = 1200;
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 1200);
      x.fillStyle = '#111'; x.font = 'bold 54px sans-serif'; x.fillText('CERTIFICAT MÉDICAL', 140, 160);
      x.font = '36px sans-serif'; x.fillText('EXEMPLE FICTIF — test', 240, 240);
      x.fillText('Repos de 3 jours', 300, 520);
      x.strokeStyle = '#1d4ed8'; x.lineWidth = 6; x.strokeRect(560, 900, 260, 180);
      return c.toDataURL('image/png').split(',')[1];
    });
    await login('prof5678');
    await page.waitForSelector('#screenJour:not(.hidden)');
    await page.evaluate(() => document.getElementById('mjCert').scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: path.join(SHOTS, 'certificat-0-accueil.png') });
    await page.click('#mjCert');
    await page.waitForSelector('#ceModal:not(.hidden) #certCard');
    await page.fill('#ceDu', '2026-12-21');
    await page.fill('#ceAu', '2026-12-23');
    await page.setInputFiles('#ceFile', { name: 'certificat.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await page.waitForSelector('#cePreview img');
    await page.fill('#ceRem', 'Grippe, je reprends jeudi.');
    await page.screenshot({ path: path.join(SHOTS, 'certificat-1-professeur.png') });
    await page.click('#ceSend');
    await page.waitForSelector('#ceList .ce-item');
    assert.match(await page.textContent('#ceList'), /Envoyé ✓/);
    const sheet = g.ss.getSheetByName('Certificats profs').data;
    assert.strictEqual(sheet.length, 2);
    assert.match(String(sheet[1][7]), /^file-/);
    ok('professeur : photo du certificat (réduite) envoyée à la direction, rangée dans Drive');

    await login('admin999');
    await page.waitForSelector('#screenDirection:not(.hidden)');
    await page.waitForSelector('#dashCert .ce-item.new');
    assert.match(await page.textContent('#dashCert'), /Mme Essai.*Certificat médical.*21\/12\/2026 au 23\/12\/2026/s);
    await page.evaluate(() => document.getElementById('dashCert').scrollIntoView());
    await page.evaluate(() => window.scrollBy(0, -90));
    await page.screenshot({ path: path.join(SHOTS, 'certificat-2-direction.png') });
    await page.click('#dashCert [data-cert="voir"]');
    await page.waitForSelector('#cmBody img.cm-img');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS, 'certificat-3-voir.png') });
    await page.click('#cmClose');
    await page.click('#dashCert [data-cert="Validé"]');
    await page.waitForFunction(() => !document.querySelector('#dashCert .ce-item.new'));
    const cal = call(g, { action: 'calendrier', code: 'admin999' }).conges.filter(c => c.prof === 'Mme Essai')[0];
    assert.ok(cal && cal.du === '2026-12-21' && cal.au === '2026-12-23' && cal.motif === 'Certificat médical');
    ok('direction : certificat reçu sur « Aujourd\'hui », photo affichée, validé → absence au calendrier');

    assert.strictEqual(call(g, { action: 'certificats', code: 'prof5678' }).certificats[0].statut, 'Validé');
    ok('le professeur voit « Validé »');
    console.log('\n' + step + ' étapes certificat médical OK');
  } catch (e) {
    console.error(e); process.exitCode = 1;
    await page.screenshot({ path: path.join(SHOTS, 'certificat-erreur.png') }).catch(() => {});
  } finally {
    await browser.close(); server.close();
  }
})();
