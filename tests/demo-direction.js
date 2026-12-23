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
     ['hamdi@2027', 'M. Hamdi', 'Mathématiques', '2BACL-1', 'prof', ''],
     ['cens1', 'M. Bennis', '', '*', 'censeur', 'Oui'], ['surv1', 'Mme Kabbaj', '', '*', 'surveillant', 'Oui']]);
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

  // rapports, cahier de textes, retards à l'entrée, convocation, avis
  const R = (code, o) => { const r = call(gas, Object.assign({ action: 'saveRapport', code, id: require('crypto').randomUUID() }, o)); if (!r.ok) throw new Error(JSON.stringify(r)); };
  R('chafik1', { classe: '2BACL-1', n: 2, date: today, heure: '10:25', type: 'Téléphone', gravite: 'Moyen', description: 'Utilise son téléphone malgré deux avertissements.', mesure: 'Avertissement oral' });
  R('alami1', { classe: '2BACL-2', n: 7, date: today, heure: '09:40', type: 'Violence', gravite: 'Grave', description: 'Insulte un camarade et le bouscule à la sortie du cours.', mesure: 'Exclusion du cours' });
  R('berrada1', { classe: '2BACL-2', n: 5, date: shift(today, -1), heure: '09:15', type: 'Positif', description: 'Aide spontanément deux camarades en difficulté.', mesure: 'Félicitations' });
  for (const [classe, seance, code, txt] of [['2BACL-1', '08:00-09:00', 'alami1', 'Ch. 3 : le texte argumentatif, exercices 1 à 4'],
    ['2BACL-1', '09:00-10:00', 'berrada1', 'الدرس 5 : القصيدة الحديثة'], ['2BACL-3', '08:00-09:00', 'chafik1', 'La conscience : Descartes']]) {
    const a = APPELS.filter(x => x[0] === classe && x[1] === seance)[0];
    call(gas, { action: 'submit', code, date: today, seance, classe, id: require('crypto').randomUUID(), createdAt: Date.now(),
      records: a[3].map(([n, statut]) => ({ n, statut })), cahier: txt });
  }
  call(gas, { action: 'retardEntree', code: 'surv1', classe: '2BACL-3', n: 4, date: today, heure: '09:10', motif: 'Problème de transport' });
  call(gas, { action: 'retardEntree', code: 'surv1', classe: '2BACL-1', n: 11, date: today, heure: '08:20' });
  call(gas, { action: 'saveConvocation', code: 'surv1', classe: '2BACL-1', n: 2, motif: 'Absences non justifiées',
    detail: '12 heure(s) d\'absence non justifiées depuis le 01/09/2026.', dateRdv: shift(today, 3), heureRdv: '10:00' });
  call(gas, { action: 'saveAvis', code: 'cens1', message: 'Conseil de classe des 2BACL lundi à 14h en salle des professeurs.', pour: 'Professeurs', date: today });
  call(gas, { action: 'saveAvis', code: 'admin999', message: 'Note ministérielle n° 25/124 : calendrier des examens normalisés, à lire et à signer au secrétariat.', pour: 'Professeurs', type: 'Note ministérielle', date: today });
  call(gas, { action: 'saveAvis', code: 'cens1', message: 'Merci d\'apporter votre cahier de textes au bureau du censeur pour le visa.', pour: 'Prof:M. Alami', type: 'Rappel cahier', date: today });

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
  await page.waitForSelector('#screenDirection:not(.hidden)');
  await page.waitForSelector('#dashList .dj-bar');
  await page.click('#dashList [data-djper="matin"]');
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
  await page.evaluate(() => { document.getElementById('edtListeBox').open = true; });
  await page.waitForSelector('#edtList .edt-item');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('3-emploi-du-temps');
  await page.evaluate(() => { const s = document.getElementById('ouSeance'); s.value = '09:00-10:00'; s.dispatchEvent(new Event('change')); document.querySelector('.ou-card').scrollIntoView(); window.scrollBy(0, -90); });
  await shot('3b-qui-est-ou');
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
  await page.selectOption('#jMotif', '__autre');
  await page.fill('#jAutre', 'Retard du bus scolaire');
  await page.click('#jPrint');
  await page.waitForSelector('#billetBar:not(.hidden)');
  if (!(await page.textContent('#billetCount')).includes('2/8')) throw new Error('2 billets attendus');
  await page.click('#billetPrint');
  await page.waitForFunction(() => window.__printed === 1);
  if ((await page.locator('#printArea .billet:not(.empty)').count()) !== 2) throw new Error('billets : 2 attendus');
  if ((await page.locator('#printArea .billet').count()) !== 8) throw new Error('feuille : 8 cases attendues');
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.screenshot({ path: path.join(SHOTS, 'demo-8-billet.png'), fullPage: true });
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize(devices['Galaxy S9+'].viewport);
  const txt = await page.textContent('#printArea');
  if (!txt.includes('Retard du bus scolaire') || !txt.includes('Certificat médical')) throw new Error('motifs du billet');
  if (!(await page.locator('#jMotif option', { hasText: 'Problème de transport' }).count())) throw new Error('motifs de la feuille');
  if (/parent|ولي الأمر/i.test(txt)) throw new Error('le billet ne doit plus mentionner le parent');
  // ---- interfaces par rôle ----
  const loginAs = async (code, onJour) => {
    await page.evaluate(() => localStorage.clear());
    await page.goto(BASE);
    await page.waitForSelector('#screenLogin:not(.hidden)');
    await page.fill('#codeInput', code);
    await page.click('#loginBtn');
    const prof = /^(alami|berrada|chafik)/.test(code);
    await page.waitForSelector(prof ? '#screenJour:not(.hidden)' : '#screenDirection:not(.hidden)');
    if (prof) { await page.waitForSelector('#mjNow .mj-now'); if (onJour) await onJour(); await page.click('.tab[data-tab="Appel"]'); }
  };
  await page.evaluate(() => document.getElementById('billetClear') && (window.state = null));
  // professeur : avis, appel pré-coché (retard à l'entrée), cahier de textes ; rapport
  await loginAs('alami1');
  if (!(await page.textContent('#avisBox')).includes('Conseil de classe')) throw new Error('avis prof');
  if (!(await page.$('#avisBox .notice.avis.blue'))) throw new Error('note ministérielle en bleu');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('11b-prof-notes-officielles');
  await page.click('#avisBox .notice.blue .av-ok');
  await page.waitForTimeout(300);
  if (!gas.ss.getSheetByName('Avis lus') || gas.ss.getSheetByName('Avis lus').data.length < 2) throw new Error('accusé de lecture');
  await page.selectOption('#selSeance', '09:00-10:00');
  await page.selectOption('#selClasse', '2BACL-3');
  await page.waitForFunction(() => document.getElementById('sessionInfo').textContent.includes('entrée'));
  await page.fill('#cahierInput', 'Ch. 4 : la lettre formelle');
  await shot('12-prof-appel', true);
  await page.click('.tab[data-tab="Rapports"]');
  await page.waitForSelector('#rList .rap-item');
  await page.selectOption('#rClasse', '2BACL-1');
  await page.selectOption('#rEleve', '6');
  await page.click('#rTypes [data-type="Bavardage"]');
  await page.click('#rGrav [data-g="Léger"]');
  await page.fill('#rDesc', 'Bavarde pendant le contrôle malgré un rappel.');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('13-prof-rapport', true);
  await page.click('#rSend');
  await page.waitForFunction(() => document.querySelectorAll('#rList .rap-item').length === 2);
  if (await page.isVisible('#tabDirection')) throw new Error('le prof ne doit pas voir Direction');
  // surveillant général
  await loginAs('surv1');
  if ((await page.textContent('#tabDirLabel')).trim() !== 'Surveillance') throw new Error('onglet surveillance');
  await page.click('.tab[data-tab="Direction"]');
  await page.waitForSelector('#dashRapBtn');
  const segs = await page.$$eval('.seg-btn[data-dir]:not(.hidden)', b => b.map(x => x.dataset.dir));
  if (segs.join() !== 'Jour,Autor,Entree,Parents,Notes') throw new Error('volets surveillant : ' + segs);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('14-surv-jour');
  // recherche d'un élève par son nom → fiche complète (absences, rapports, retards, convocations)
  await page.fill('#elSearch', 'haddad');
  await page.waitForSelector('#elResults li[data-n]');
  await shot('14b-surv-recherche');
  await page.click('#elResults li[data-n]');
  await page.waitForSelector('#hFiche h4');
  await page.waitForTimeout(300);
  await shot('14c-surv-fiche-eleve');
  await page.click('#hClose');
  await page.click('.seg-btn[data-dir="Entree"]');
  await page.waitForSelector('#entList .ent-item');
  // billet de retard : classe, élève, heure, matière (auto), motif, puis digital + papier
  await page.selectOption('#entClasse', '2BACL-1');
  await page.selectOption('#entEleve', '8');
  await page.fill('#entHeure', '10:11');
  await page.dispatchEvent('#entHeure', 'change');
  await page.waitForFunction(() => document.getElementById('entMatiere').value !== '');
  await page.selectOption('#entMotif', { index: 7 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('15-surv-billet-retard', true);
  await page.click('#btDigital');
  await page.waitForFunction(() => document.querySelectorAll('#entList .ent-item').length === 3);
  await page.click('#btPaper');
  await page.waitForSelector('#btPreview .bt-done');
  if (!(await page.textContent('#btPreview .bt-done')).includes('digital')) throw new Error('billet digital');
  const nEnt = await page.$$eval('#entList .ent-item', x => x.length);
  if (nEnt !== 3) throw new Error('retard enregistré deux fois : ' + nEnt);
  // billet d'absence : période, matières trouvées, motif
  await page.click('#btType [data-bt="Absence"]');
  await page.selectOption('#entEleve', '2');
  await page.fill('#entFrom', shift(today, -10));
  await page.dispatchEvent('#entFrom', 'change');
  await page.waitForFunction(() => /absence/.test(document.getElementById('btAbsInfo').textContent));
  await page.selectOption('#entMotif', 'Certificat médical');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('15b-surv-billet-absence', true);
  await page.click('#btDigital');
  await page.waitForSelector('#btPreview .bt-done');
  await page.click('#entList [data-entbillet]');
  await page.click('.seg-btn[data-dir="Parents"]');
  await page.waitForSelector('#convList .conv-item');
  await page.click('#convAlertBtn');
  await page.waitForSelector('#convAlerts .card');
  await shot('16-surv-parents', true);
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await page.click('#convList [data-convprint]');
  await page.waitForFunction(() => window.__printed === 1);
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.screenshot({ path: path.join(SHOTS, 'demo-20-convocation.png'), fullPage: true });
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize(devices['Galaxy S9+'].viewport);
  await page.click('.tab[data-tab="Rapports"]');
  await page.waitForSelector('#rList .rap-item');
  if (!(await page.textContent('#rList .rap-item')).includes('Violence')) throw new Error('le grave nouveau d\'abord');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => document.getElementById('rListTitle').scrollIntoView());
  await shot('17-surv-rapports');
  await page.click('#rList [data-rapfiche]');
  await page.waitForSelector('#hFiche .rap-item');
  await page.evaluate(() => document.getElementById('hFiche').scrollIntoView());
  await shot('18-fiche-eleve');
  await page.evaluate(() => { window.__printed = 0; });
  await page.click('#hFicheBtn');
  await page.waitForFunction(() => window.__printed === 1);
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.screenshot({ path: path.join(SHOTS, 'demo-21-fiche-print.png'), fullPage: true });
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize(devices['Galaxy S9+'].viewport);
  await page.click('#hClose');
  // billet digital : le professeur le voit dans l'appel et confirme
  await loginAs('alami1');
  await page.selectOption('#selSeance', '08:00-09:00');
  await page.selectOption('#selClasse', '2BACL-1');
  await page.waitForSelector('#billetsBox .bil-digit [data-recu]');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('24-prof-billet-digital');
  await page.click('#billetsBox [data-recu]');
  await page.waitForSelector('#billetsBox .bil-digit.recu');
  // statistiques hebdomadaires / mensuelles (direction : le professeur n'a plus l'onglet Suivi)
  await loginAs('admin999');
  await page.click('.tab[data-tab="Suivi"]');
  await page.click('#perChips [data-per="mois"]');
  await page.waitForSelector('#periodOut .per-table');
  await page.evaluate(() => document.getElementById('periodOut').previousElementSibling.scrollIntoView());
  await shot('25-stats-semaine-mois');
  const [dls] = await Promise.all([page.waitForEvent('download'), page.click('#exportStatsBtn')]);
  if (!/^Statistiques_.*\.xlsx$/.test(dls.suggestedFilename())) throw new Error('export stats');
  // censeur
  await loginAs('cens1');
  await page.click('.tab[data-tab="Direction"]');
  const segsN = await page.$$eval('.seg-btn[data-dir]:not(.hidden)', b => b.map(x => x.dataset.dir));
  if (segsN.join() !== 'Jour,Profs,Edt,Cal,Cahier,Avis,Import') throw new Error('volets censeur : ' + segsN);
  await page.click('.seg-btn[data-dir="Cahier"]');
  await page.waitForSelector('#cahOut .cl-row');
  await shot('19-censeur-cahier-liste', true);
  await page.click('#cahFilter [data-f="tous"]');
  await page.waitForSelector('#cahOut .cah-card');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('.cah-box.visa');
  await page.waitForSelector('.cah-box.visa.on');
  await shot('19-censeur-cahier', true);
  await page.click('#cahFilter [data-f="vides"]');
  await shot('19a-censeur-non-remplis', true);
  await page.click('.seg-btn[data-dir="Avis"]');
  await page.waitForSelector('#avList .avis-item');
  await shot('19b-censeur-avis', true);
  await page.click('.seg-btn[data-dir="Profs"]');
  await page.click('#profSeg [data-prs="suivi"]');
  await page.waitForSelector('#eqOut .eq-card');
  await page.click('.eq-card [data-eqmsg]');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('19c-censeur-equipe', true);
  // directeur : tous les volets
  await loginAs('admin999');
  await page.click('.tab[data-tab="Direction"]');
  const segsD = await page.$$eval('.seg-btn[data-dir]:not(.hidden)', b => b.map(x => x.dataset.dir));
  if (segsD.length !== 13 || segsD.indexOf('Controle') >= 0 || segsD.indexOf('Equipe') >= 0) throw new Error('volets directeur : ' + segsD);
  await page.waitForSelector('#dashRapBtn');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('22-directeur');
  await page.click('.seg-btn[data-dir="Bilan"]');
  await page.waitForSelector('#bilOut .bil-grid');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('23-directeur-bilan', true);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#bilXlsxBtn')]);
  if (!/^Bilan_\d{4}-\d{2}-\d{2}\.xlsx$/.test(dl.suggestedFilename())) throw new Error('excel bilan : ' + dl.suggestedFilename());

  await browser.close();
  server.close();
  console.log('captures demo-*.png dans tests/screenshots/');

  function shift(d, days) {
    const [y, m, dd] = d.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, dd + days)).toISOString().slice(0, 10);
  }
})().catch(e => { console.error(e); process.exit(1); });
