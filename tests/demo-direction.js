/*
 * Captures de l'interface « Direction » avec des données fictives réalistes.
 *   node tests/demo-direction.js      (captures dans tests/screenshots/demo-*.png)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8093;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');

const PROFS = [
  ['alami1', 'M. Alami', 'Langue Française', '2BACL-1, 2BACL-2, 2BACL-3'],
  ['berrada1', 'Mme Berrada', 'Langue Arabe', '2BACL-1, 2BACL-2, 2BACL-3'],
  ['chafik1', 'M. Chafik', 'Philosophie', '2BACL-1, 2BACL-2, 2BACL-3'],
  ['dahbi1', 'Mme Dahbi', 'Éducation Islamique', '2BACL-1, 2BACL-2, 2BACL-3'],
  ['ennaji1', 'M. Ennaji', 'Langue Espagnole', '2BACL-1, 2BACL-2'],
  ['fassi1', 'Mme Fassi', 'Histoire-Géographie', '2BACL-1, 2BACL-2, 2BACL-3'],
  ['ghali1', 'M. Ghali', 'Langue Anglaise', '2BACL-3']
];
// [classe, séance, prof] pour le jour de la capture
const EDT = [
  ['2BACL-1', '08:00-09:00', 'M. Alami'], ['2BACL-1', '09:00-10:00', 'Mme Berrada'],
  ['2BACL-1', '10:00-11:00', 'M. Chafik'], ['2BACL-1', '11:00-12:00', 'Mme Dahbi'],
  ['2BACL-2', '08:00-09:00', 'Mme Berrada'], ['2BACL-2', '09:00-10:00', 'M. Alami'],
  ['2BACL-2', '10:00-11:00', 'Mme Fassi'], ['2BACL-2', '11:00-12:00', 'M. Ennaji'],
  ['2BACL-3', '08:00-09:00', 'M. Chafik'], ['2BACL-3', '09:00-10:00', 'M. Ghali'],
  ['2BACL-3', '10:00-11:00', 'M. Alami'], ['2BACL-3', '11:00-12:00', 'Mme Berrada'],
  ['2BACL-1', '14:00-15:00', 'M. Ennaji'], ['2BACL-2', '14:00-15:00', 'Mme Dahbi'],
  ['2BACL-3', '15:00-16:00', 'Mme Fassi']
];
// appels faits : [classe, séance, prof code, [[n, statut]…]]
const APPELS = [
  ['2BACL-1', '08:00-09:00', 'alami1', [[2, 'Absent'], [6, 'Absent'], [4, 'Retard']]],
  ['2BACL-1', '09:00-10:00', 'berrada1', [[2, 'Absent'], [6, 'Absent']]],
  ['2BACL-1', '10:00-11:00', 'chafik1', [[2, 'Absent'], [11, 'Retard']]],
  ['2BACL-2', '08:00-09:00', 'berrada1', []],
  ['2BACL-2', '09:00-10:00', 'alami1', [[3, 'Absent']]],
  ['2BACL-3', '08:00-09:00', 'chafik1', [[1, 'Absent'], [7, 'Absent'], [9, 'Retard']]],
  ['2BACL-3', '10:00-11:00', 'alami1', [[1, 'Absent'], [7, 'Absent']]]
];

(async () => {
  const { server, state } = await start(PORT);
  const gas = state.gas;
  const pr = gas.ss.getSheetByName('Professeurs');
  pr.data = [pr.data[0]].concat(PROFS.map(p => [p[0], p[1], p[2], p[3], 'prof', 'Oui']),
    [['admin999', 'Direction', '', '*', 'admin', 'Oui'], ['admin2', 'Mme Idrissi (administration)', '', '*', 'admin', ''],
     ['hamdi@2027', 'M. Hamdi', 'Mathématiques', '2BACL-1', 'prof', '']]);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca' }).format(new Date());
  const jours = ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  const p = today.split('-').map(Number);
  const jour = jours[new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay()] || 'Lundi';
  for (const [classe, seance, prof] of EDT) {
    const salle = { '2BACL-1': 'Salle 12', '2BACL-2': 'Salle 14', '2BACL-3': 'Labo' }[classe];
    const r = call(gas, { action: 'saveEdt', code: 'admin999', jour, seance, classe, prof, salle });
    if (!r.ok) throw new Error(JSON.stringify(r));
  }
  // quelques cours les autres jours (pour la vue Emploi du temps)
  for (const j of ['Lundi', 'Mardi']) {
    if (j === jour) continue;
    call(gas, { action: 'saveEdt', code: 'admin999', jour: j, seance: '08:00-09:00', classe: '2BACL-1', prof: 'Mme Fassi' });
    call(gas, { action: 'saveEdt', code: 'admin999', jour: j, seance: '09:00-10:00', classe: '2BACL-1', prof: 'M. Ennaji' });
  }
  call(gas, { action: 'saveConge', code: 'admin999', prof: 'Mme Dahbi', du: today, au: shift(today, 3), motif: 'Maladie', remplacant: 'M. Ghali' });
  call(gas, { action: 'saveVacance', code: 'admin999', du: '2026-12-21', au: '2027-01-03', label: 'Vacances de mi-année' });
  let id = 0;
  for (const [classe, seance, code, recs] of APPELS) {
    // les jours précédents aussi, pour l'historique
    for (const d of [today, shift(today, -1), shift(today, -7)]) {
      if (d !== today && recs.length < 2) continue;
      const r = call(gas, { action: 'submit', code, date: d, seance, classe, id: require('crypto').randomUUID() + (++id, ''), createdAt: Date.now(),
        records: (d === today ? recs : recs.slice(0, 1)).map(([n, statut]) => ({ n, statut })) });
      if (!r.ok) throw new Error(JSON.stringify(r));
    }
  }

  const browser = await chromium.launch();
  const context = await browser.newContext({ ...devices['Galaxy S9+'], acceptDownloads: true, locale: 'fr-FR' });
  const page = await context.newPage();
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  // capture pleine page : barre d'onglets et en-tête « non collants » le temps de la capture
  const setFull = f => page.evaluate(f => {
    document.getElementById('tabbar').style.display = f ? 'none' : '';
    document.querySelector('.topbar').style.position = f ? 'static' : '';
  }, f);
  const shot = async (name, full) => {
    if (full) await setFull(true);
    await page.screenshot({ path: path.join(SHOTS, 'demo-' + name + '.png'), fullPage: !!full });
    if (full) await setFull(false);
  };

  await page.goto(BASE);
  await page.waitForSelector('#screenLogin:not(.hidden)');
  await page.fill('#codeInput', 'admin999');
  await page.click('#loginBtn');
  await page.waitForSelector('#screenAppel:not(.hidden)');
  await page.click('.tab[data-tab="Direction"]');
  await page.waitForSelector('#dashList .slot');
  await page.waitForTimeout(300);
  await shot('1-aujourdhui', true);
  await page.selectOption('#fPeriode', 'matin');
  await page.selectOption('#fClasse', '2BACL-1');
  await page.click('#fShowBtn');
  await page.waitForSelector('#feuilleOut table');
  await page.evaluate(() => document.querySelector('#feuilleOut').previousElementSibling.scrollIntoView());
  await page.evaluate(() => { const h = [...document.querySelectorAll('#dirJour h3')].pop(); h.scrollIntoView(); window.scrollBy(0, -80); });
  await shot('2-feuille');
  await page.click('.seg-btn[data-dir="Edt"]');
  await page.waitForSelector('#edtList .edt-item');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('3-emploi-du-temps');
  await page.click('.seg-btn[data-dir="Profs"]');
  await page.waitForSelector('#profList .prof-item');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('4-professeurs', true);
  await page.click('.tab[data-tab="Suivi"]');
  await page.fill('#fromDate', shift(today, -10));
  await page.click('#reportBtn');
  await page.waitForSelector('#reportOut:not(.hidden)');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('5-suivi', true);
  await page.waitForSelector('#statsOut .bars');
  await page.waitForSelector('#statProfs table');
  await page.evaluate(() => document.getElementById('statsOut').previousElementSibling.scrollIntoView());
  await shot('5b-statistiques');
  await page.click('.tab[data-tab="Direction"]');
  await page.click('.seg-btn[data-dir="Cal"]');
  await page.waitForSelector('#congeList .cal-item');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('7-calendrier');
  await page.click('.tab[data-tab="Suivi"]');
  await page.click('#totTable tbody tr:first-child');
  await page.waitForSelector('#hOut .hist-head');
  await page.evaluate(() => document.querySelector('#hOut .hist-head').scrollIntoView());
  await shot('6-historique');
  // billet d'excuse : justifier puis imprimer (window.print remplacé)
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await page.selectOption('#jMotif', 'Certificat médical');
  await page.click('#jBtn');
  await page.waitForSelector('#hOut .t-just');
  await page.click('#hOut [data-bday]');
  await page.waitForFunction(() => window.__printed === 1);
  if ((await page.locator('#printArea .billet').count()) !== 2) throw new Error('billet : 2 exemplaires attendus');
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.screenshot({ path: path.join(SHOTS, 'demo-8-billet.png'), fullPage: true });
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize(devices['Galaxy S9+'].viewport);
  // langue arabe
  await page.evaluate(() => document.getElementById('langBtn').click());
  if ((await page.getAttribute('html', 'dir')) !== 'rtl') throw new Error('RTL attendu');
  if ((await page.inputValue('#jMotif')) !== 'Certificat médical') throw new Error('valeur option modifiée par la traduction');
  await page.evaluate(() => document.querySelector('#hOut .hist-head').scrollIntoView());
  await shot('9-ar-historique');
  await page.click('#hClose');
  await page.click('.tab[data-tab="Direction"]');
  await page.click('.seg-btn[data-dir="Jour"]');
  await page.waitForTimeout(500);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('10-ar-direction', true);
  await page.click('.tab[data-tab="Appel"]');
  await page.waitForTimeout(300);
  await shot('11-ar-appel');
  const latin = await page.evaluate(() => {
    const out = new Set(); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n; while ((n = w.nextNode())) { const t = n.nodeValue.trim(); const el = n.parentElement;
      if (t && /[a-zà-ÿ]{3}/i.test(t) && el.offsetParent !== null && !el.closest('#printArea')) out.add(t); }
    return [...out];
  });
  console.log('Textes non traduits visibles :', JSON.stringify(latin));
  await page.evaluate(() => document.getElementById('langBtn').click());
  if ((await page.getAttribute('html', 'dir')) !== 'ltr') throw new Error('retour LTR attendu');
  if (!(await page.textContent('.tab[data-tab="Appel"]')).includes('Appel')) throw new Error('retour au français');
  await browser.close();
  server.close();
  console.log('captures demo-*.png dans tests/screenshots/');

  function shift(d, days) {
    const [y, m, dd] = d.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, dd + days)).toISOString().slice(0, 10);
  }
})().catch(e => { console.error(e); process.exit(1); });
