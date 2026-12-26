/*
 * Fiche professeur : téléphone (directeur seul), boutons Appeler / WhatsApp.
 *   node tests/prof-contact.test.js   (capture tests/screenshots/prof-contact.png) — données fictives.
 */
'use strict';
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');

const PORT = 8129;
(async () => {
  const { server, state } = await start(PORT);
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ ...devices['Galaxy S9+'] })).newPage();
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  let step = 0;
  const ok = m => console.log('✔ ' + (++step) + ' ' + m);
  try {
    await page.goto('http://localhost:' + PORT + '/');
    await page.fill('#codeInput', 'admin999');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenDirection:not(.hidden)');
    await page.click('.seg-btn[data-dir="Profs"]');
    await page.waitForSelector('#profList .prof-item');
    assert.match(await page.textContent('#profList'), /Pas de téléphone/);
    const item = page.locator('#profList .prof-item', { hasText: 'M. Test' });
    await item.locator('[data-prof]').click();
    await page.waitForSelector('#pmCtWrap:not(.hidden)');
    await page.fill('#pmTel', '06 00 00 00 01');
    await page.click('#pmSave');
    await page.waitForSelector('#profModal.hidden', { state: 'attached' });
    await page.waitForSelector('#profList .prof-item .wa-btn');
    const wa = await item.locator('.wa-btn').getAttribute('href');
    assert.match(wa, /^https:\/\/wa\.me\/212600000001\?text=/);
    assert.match(decodeURIComponent(wa), /Bonjour M\. Test/);
    assert.strictEqual(await item.locator('.tel-btn').getAttribute('href'), 'tel:0600000001');
    const pr = state.gas.ss.getSheetByName('Professeurs').data;
    assert.ok(pr.some(r => r.indexOf('06 00 00 00 01') >= 0));
    await item.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(__dirname, 'screenshots', 'prof-contact.png') });
    ok('directeur : téléphone ajouté dans la fiche, boutons 📞 et WhatsApp (message bilingue)');
    console.log('\n' + step + ' étape fiche professeur OK');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
