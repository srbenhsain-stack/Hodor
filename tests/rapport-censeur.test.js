/*
 * Le censeur envoie au directeur l'état du cahier de textes (nom, matière, à jour / en retard) ; le directeur le lit.
 *   node tests/rapport-censeur.test.js     (captures dans tests/screenshots/rapport-censeur-*.png)
 * Données fictives uniquement.
 */
'use strict';
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8103;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  g.ss.getSheetByName('Professeurs').data.push(['cens111', 'M. Censeur', '', '*', 'Censeur', 'Oui']);
  const today = call(g, { action: 'login', code: 'admin999' }).today;
  call(g, { action: 'submit', code: 'prof1234', id: 'id-rp-0000001', date: today, seance: '08:00-09:00', classe: '2BACL-1', records: [], cahier: 'Leçon 4 : le roman' });
  call(g, { action: 'submit', code: 'prof5678', id: 'id-rp-0000002', date: today, seance: '08:00-09:00', classe: '2BACL-3', records: [], cahier: 'Grammaire' });
  call(g, { action: 'submit', code: 'prof5678', id: 'id-rp-0000003', date: today, seance: '09:00-10:00', classe: '2BACL-3', records: [] });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], locale: 'fr-FR' });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  let printed = 0;
  await page.exposeFunction('__printed', () => { printed++; });
  await ctx.addInitScript(() => { window.print = () => window.__printed(); });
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
    await page.click('.seg-btn[data-dir="Cahier"]');
    await page.waitForSelector('#rcCard:not(.hidden)');
    const tab = await page.textContent('#cahOut .rc-list');
    assert.match(tab, /Mme Essai.*Arabe.*En retard/s);
    assert.match(tab, /M\. Test.*Français.*À jour/s);
    await page.evaluate(() => document.querySelector('#cahOut h3').scrollIntoView());
    await page.evaluate(() => window.scrollBy(0, -90));
    await page.screenshot({ path: path.join(SHOTS, 'rapport-censeur-0-suivi.png') });
    await page.fill('#rcNotes [data-rcn="Mme Essai"]', 'Relancée oralement');
    await page.fill('#rcCom', 'Une séance non remplie en 2BACL-3.');
    await page.click('#rcSend');
    await page.waitForSelector('#rcSent .rc-sent');
    assert.match(await page.textContent('#rcSent'), /Non lu/);
    await page.evaluate(() => document.getElementById('rcCard').scrollIntoView());
    await page.waitForTimeout(3500);
    await page.screenshot({ path: path.join(SHOTS, 'rapport-censeur-1-envoi.png') });
    ok('censeur : tableau avec matière et état (À jour / En retard), rapport envoyé au directeur');

    // le censeur écrit à un professeur
    await page.click('.seg-btn[data-dir="Avis"]');
    await page.fill('#avMsg', 'Merci de compléter le cahier de textes de la 2BACL-3.');
    await page.selectOption('#avPour', '__prof');
    await page.waitForFunction(() => document.querySelectorAll('#avProf option').length > 0);
    await page.selectOption('#avProf', 'Mme Essai');
    await page.click('#avBtn');
    await page.waitForFunction(() => /compléter le cahier/.test(document.getElementById('avList').textContent));
    ok('censeur : message envoyé à Mme Essai');

    await login('admin999');
    await page.waitForSelector('#dashCens .rc-item.new');
    assert.match(await page.textContent('#dashCens .rc-box-h'), /1 nouveau/);
    await page.click('#dashCens .rc-item summary');
    await page.waitForFunction(() => !document.querySelector('#dashCens .rc-item.new'));
    const txt = await page.textContent('#dashCens');
    assert.match(txt, /En retard : Mme Essai \(Arabe\)/);
    assert.match(txt, /Relancée oralement/);
    assert.match(txt, /Commentaire du censeur : Une séance non remplie/);
    await page.evaluate(() => document.getElementById('dashCens').scrollIntoView());
    await page.evaluate(() => window.scrollBy(0, -90));
    await page.screenshot({ path: path.join(SHOTS, 'rapport-censeur-2-directeur.png') });
    await page.click('#dashCens [data-rcprint]');
    await page.waitForFunction(() => /تقرير الناظر/.test(document.getElementById('printArea').textContent));
    await page.waitForTimeout(400);
    assert.ok(printed >= 1);
    const lu = call(g, { action: 'rapportsCenseur', code: 'cens111' }).rapports[0].lu;
    assert.ok(lu, 'marqué lu');
    ok('directeur : message reçu sur « Aujourd\'hui », professeurs en retard, marqué lu, impression');

    await page.waitForSelector('#dashMsg .msg-item');
    assert.match(await page.textContent('#dashMsg'), /M\. Censeur → Mme Essai.*compléter le cahier.*Non lu/s);
    await page.evaluate(() => document.getElementById('dashMsg').scrollIntoView());
    await page.evaluate(() => window.scrollBy(0, -90));
    await page.screenshot({ path: path.join(SHOTS, 'rapport-censeur-3-messages.png') });
    ok('directeur : voit le message du censeur au professeur (Non lu)');

    await page.goto(BASE);
    await page.evaluate(() => localStorage.clear());
    await page.goto(BASE);
    await page.fill('#codeInput', 'prof5678');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenJour:not(.hidden)');
    await page.waitForFunction(() => /1 avis non lu/.test(document.getElementById('avisBox').textContent));
    await page.click('#avisBox >> text=Voir');
    await page.waitForFunction(() => /compléter le cahier/.test(document.body.innerText));
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS, 'rapport-censeur-4-professeur.png') });
    ok('professeur : reçoit le message du censeur');
    console.log('\n' + step + ' étapes rapport du censeur OK');
  } catch (e) {
    console.error(e); process.exitCode = 1;
    await page.screenshot({ path: path.join(SHOTS, 'rapport-censeur-erreur.png') }).catch(() => {});
  } finally {
    await browser.close(); server.close();
  }
})();
