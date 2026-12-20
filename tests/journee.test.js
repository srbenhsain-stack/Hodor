/*
 * Accueil « Ma journée » du professeur, avec une horloge fixée (lundi 14/12/2026 à 10:20, heure du Maroc).
 *   node tests/journee.test.js     (captures dans tests/screenshots/journee-*.png)
 * Données fictives uniquement.
 */
'use strict';
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8096;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');
const DAY = '2026-12-14'; // un lundi
// 10:20 à Casablanca, quel que soit le décalage horaire connu du navigateur
const NOW = (() => {
  const t = new Date('2026-12-14T10:20:00Z');
  const h = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Casablanca', hour: '2-digit', hour12: false }).format(t);
  return new Date(t.getTime() - (Number(h) - 10) * 3600000);
})();

(async () => {
  const { server, state } = await start(PORT);
  const gas = state.gas;
  const edt = [['08:00-09:00', '2BACL-3', 'Salle 3'], ['09:00-10:00', '2BACL-1', 'Salle 7'],
    ['10:00-11:00', '2BACL-3', 'Salle 3'], ['15:00-16:00', '2BACL-1', 'Labo']];
  for (const [seance, classe, salle] of edt) {
    const r = call(gas, { action: 'saveEdt', code: 'admin999', jour: 'Lundi', seance, classe, prof: 'Mme Essai', salle });
    assert.ok(r.ok, JSON.stringify(r));
  }
  // le cours de 8 h a été fait depuis un autre téléphone
  assert.ok(call(gas, { action: 'submit', code: 'prof5678', date: DAY, seance: '08:00-09:00', classe: '2BACL-3',
    id: require('crypto').randomUUID(), createdAt: Date.now(), records: [] }).ok);
  assert.ok(call(gas, { action: 'saveAvis', code: 'admin999', message: 'Note ministérielle : calendrier des examens (exemple).',
    pour: 'Professeurs', type: 'Note ministérielle', date: DAY }).ok);
  assert.ok(call(gas, { action: 'saveAvis', code: 'admin999', message: 'Réunion urgente à 12h en salle des professeurs (exemple).',
    pour: 'Prof:Mme Essai', type: 'Urgent', date: DAY }).ok);

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], locale: 'fr-FR' });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(NOW);
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  const shot = async name => {
    await page.waitForTimeout(3500);
    await page.evaluate(() => { document.getElementById('tabbar').style.position = 'static'; document.querySelector('.topbar').style.position = 'static'; });
    await page.screenshot({ path: path.join(SHOTS, 'journee-' + name + '.png'), fullPage: true });
    await page.evaluate(() => { document.getElementById('tabbar').style.position = ''; document.querySelector('.topbar').style.position = ''; });
  };
  let step = 0;
  const ok = m => console.log('✔ ' + (++step) + ' ' + m);
  const states = () => page.$$eval('#mjList .mj-item', li => li.map(l => l.className.replace('mj-item ', '')));

  try {
    await page.goto(BASE);
    await page.waitForSelector('#screenLogin:not(.hidden)');
    await page.fill('#codeInput', 'prof5678');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenJour:not(.hidden)');
    await page.waitForFunction(() => document.querySelector('#mjList .mj-item.done'));
    assert.match(await page.textContent('#mjHello'), /Mme Essai/);
    assert.match(await page.textContent('#mjDate'), /lundi 14 décembre 2026/);
    const now = await page.textContent('#mjNow .mj-now');
    assert.match(now, /MAINTENANT/); assert.match(now, /2BACL-3/); assert.match(now, /Salle 3/); assert.doesNotMatch(now, /Salle Salle/);
    assert.deepStrictEqual(await states(), ['done', 'late', 'now cur', 'next']);
    assert.match(await page.textContent('#mjCount'), /1\/4/);
    assert.match(await page.textContent('#mjNow'), /pas encore fait.*2BACL-1 \(09:00\)/);
    assert.ok(await page.isVisible('#avisBox .av-more.red'));
    assert.match(await page.textContent('#avisBox'), /2 avis non lus · dont 1 urgent, 1 note/);
    await shot('1-accueil');
    ok('accueil : cours en cours en grand, journée avec l\'état de chaque appel (fait ailleurs, à faire, à venir)');

    await page.click('#avisBox .av-more');
    await page.waitForSelector('#avisBox .notice.avis.red .av-ok');
    await page.waitForSelector('#avisBox .notice.avis.blue .av-ok');
    const order = await page.$$eval('#avisBox .notice.avis', n => n.map(x => x.classList.contains('red') ? 'red' : x.classList.contains('blue') ? 'blue' : '-'));
    assert.deepStrictEqual(order, ['red', 'blue']);
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot('1b-avis-couleurs');
    ok('avis : résumé « N avis non lus » sur l\'accueil, urgent en rouge puis notes en bleu');

    await page.click('#mjNow .mj-go');
    await page.waitForSelector('#screenAppel:not(.hidden)');
    assert.deepStrictEqual(await page.evaluate(() => ['selDate', 'selSeance', 'selClasse'].map(i => document.getElementById(i).value)),
      [DAY, '10:00-11:00', '2BACL-3']);
    await page.waitForSelector('#studentList .student');
    await page.click('.student[data-n="2"]');
    await page.click('#sendBtn');
    await page.waitForFunction(() => /enregistr/i.test(document.getElementById('sessionInfo').textContent));
    ok('« Faire l\'appel » : classe, date et séance déjà choisies ; envoi');

    await page.click('.tab[data-tab="Jour"]');
    await page.waitForFunction(() => document.querySelectorAll('#mjList .mj-item.done').length === 2);
    assert.match(await page.textContent('#mjNow'), /PROCHAIN COURS · 15:00/);
    assert.match(await page.textContent('#mjCount'), /2\/4/);
    await page.click('#mjList .mj-item.late');
    await page.waitForSelector('#screenAppel:not(.hidden)');
    assert.strictEqual(await page.inputValue('#selSeance'), '09:00-10:00');
    assert.strictEqual(await page.inputValue('#selClasse'), '2BACL-1');
    await page.click('.tab[data-tab="Jour"]');
    await page.waitForSelector('#screenJour:not(.hidden)');
    await shot('2-apres-appel');
    ok('après l\'envoi : appel marqué fait, prochain cours affiché ; un appel oublié s\'ouvre d\'un toucher');

    await page.evaluate(() => localStorage.clear());
    await page.goto(BASE);
    await page.fill('#codeInput', 'admin999');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenDirection:not(.hidden)');
    assert.ok(await page.$eval('#tabJour', t => t.classList.contains('hidden')));
    ok('direction : pas d\'onglet Accueil professeur');
    console.log('\n' + step + ' étapes « Ma journée » OK');
  } catch (e) {
    console.error(e); process.exitCode = 1;
    await page.screenshot({ path: path.join(SHOTS, 'journee-erreur.png') }).catch(() => {});
  } finally {
    await browser.close(); server.close();
  }
})();
