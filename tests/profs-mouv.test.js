/*
 * Changer l'emploi du temps depuis la grille ; mutation d'un professeur (poste vacant) et arrivée du nouveau.
 *   node tests/profs-mouv.test.js     (captures dans tests/screenshots/profs-mouv-*.png)
 * Données fictives uniquement.
 */
'use strict';
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');
const { call } = require('./mock-gas');

const PORT = 8101;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');

(async () => {
  const { server, state } = await start(PORT);
  const g = state.gas;
  const add = (jour, seance, classe, prof, salle) => assert.ok(call(g, { action: 'saveEdt', code: 'admin999', jour, seance, classe, prof, salle }).ok);
  add('Lundi', '08:00-09:00', '2BACL-1', 'M. Test', 'Salle 4');
  add('Lundi', '09:00-10:00', '2BACL-1', 'Mme Essai', 'Salle 9');
  add('Lundi', '08:00-09:00', '2BACL-3', 'Mme Essai', 'Salle 9');
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], locale: 'fr-FR' });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  let step = 0;
  const ok = m => console.log('✔ ' + (++step) + ' ' + m);
  const cells = () => page.$$eval('#grOut .gr-c', c => c.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
  const edt = () => call(g, { action: 'edt', code: 'admin999' }).edt;
  try {
    await page.goto(BASE);
    await page.fill('#codeInput', 'admin999');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenDirection:not(.hidden)');
    await page.click('.seg-btn[data-dir="Edt"]');
    await page.waitForSelector('#grOut .gr-tab');
    await page.selectOption('#grSel', '2BACL-1');

    // 1. toucher un cours : modification (changer l'heure et la salle)
    await page.click('#grOut .gr-c:has-text("M. Test")');
    await page.waitForSelector('#edtModal:not(.hidden)');
    assert.strictEqual(await page.inputValue('#emProf'), 'M. Test');
    await page.selectOption('#emSeance', '10:00-11:00');
    await page.fill('#emSalle', 'Salle 5');
    await page.click('#emSave');
    await page.waitForSelector('#edtModal.hidden', { state: 'attached' });
    await page.waitForFunction(() => /Salle 5/.test(document.getElementById('grOut').innerText));
    assert.ok(edt().some(e => e.prof === 'M. Test' && e.seance === '10:00-11:00' && e.salle === 'Salle 5'));
    ok('toucher un cours de la grille : changer l\'heure et la salle');

    // 2. toucher une case vide : ajout prérempli (jour, heure, classe)
    await page.click('#grOut td[data-cell="Mercredi|15:00-16:00"]');
    await page.waitForSelector('#edtModal:not(.hidden)');
    assert.deepStrictEqual([await page.inputValue('#emJour'), await page.inputValue('#emSeance'), await page.inputValue('#emClasse')],
      ['Mercredi', '15:00-16:00', '2BACL-1']);
    await page.selectOption('#emProf', 'Mme Essai');
    await page.fill('#emSalle', 'Salle 9');
    await page.screenshot({ path: path.join(SHOTS, 'profs-mouv-1-ajout.png') });
    await page.click('#emSave');
    await page.waitForFunction(() => document.querySelectorAll('#grOut .gr-c').length === 3);
    ok('toucher une case vide : nouveau cours prérempli');

    // 3. mutation de Mme Essai : poste vacant
    await page.click('.seg-btn[data-dir="Profs"]');
    await page.waitForSelector('#profList [data-prof]');
    await page.click('.prof-item:has-text("Mme Essai") [data-prof]');
    await page.waitForSelector('#profModal:not(.hidden)');
    await page.click('#pmDepart');
    await page.waitForSelector('#departModal:not(.hidden)');
    assert.match(await page.textContent('#dpInfo'), /3 cours/);
    await page.fill('#dpEtab', 'Lycée Ibn Khaldoun');
    await page.screenshot({ path: path.join(SHOTS, 'profs-mouv-2-mutation.png') });
    await page.click('#dpSave');
    await page.waitForSelector('#vacProfList .vacp-box');
    assert.match(await page.textContent('#vacProfList'), /Mme Essai · 3 h/);
    assert.match(await page.textContent('#mvProfList'), /Mutation.*vers Lycée Ibn Khaldoun/);
    assert.ok(!(await page.textContent('#profList')).includes('Mme Essai'));
    assert.strictEqual(call(g, { action: 'login', code: 'prof5678' }).ok, false);
    ok('mutation : accès retiré, cours en poste vacant');

    // 4. le poste vacant apparaît en rouge dans la grille
    await page.click('.seg-btn[data-dir="Edt"]');
    await page.waitForSelector('#grOut .gr-vac');
    await page.selectOption('#grSel', '2BACL-1');
    assert.strictEqual(await page.$$eval('#grOut .gr-vac', x => x.length), 2);
    ok('grille : poste vacant signalé');

    // 5. arrivée du nouveau professeur qui reprend le poste
    await page.click('.seg-btn[data-dir="Profs"]');
    await page.waitForSelector('#vacProfList .vacp-box');
    await page.click('#addProfBtn');
    await page.waitForSelector('#profModal:not(.hidden)');
    assert.ok(await page.isVisible('#pmNewWrap'));
    assert.ok(!(await page.isVisible('#pmDepart')));
    await page.fill('#pmName', 'Mme Nouvelle');
    await page.selectOption('#pmMatiere', 'Langue Arabe');
    await page.fill('#pmCode', 'nouvelle@2027');
    await page.fill('#pmEtab', 'Lycée Zitoun');
    assert.strictEqual(await page.inputValue('#pmReprend'), 'Poste vacant · Mme Essai');
    await page.screenshot({ path: path.join(SHOTS, 'profs-mouv-3-arrivee.png') });
    await page.click('#pmSave');
    await page.waitForFunction(() => /Mme Nouvelle/.test(document.getElementById('profList').innerText) && !document.querySelector('#vacProfList .vacp-box'));
    assert.match(await page.textContent('#mvProfList'), /Arrivée.*venant de Lycée Zitoun.*Reprend les cours de Mme Essai/);
    assert.strictEqual(edt().filter(e => e.prof === 'Mme Nouvelle').length, 3);
    const lg = call(g, { action: 'login', code: 'nouvelle@2027' });
    assert.deepStrictEqual(lg.classes.map(c => c.name).sort(), ['2BACL-1', '2BACL-3']);
    await page.evaluate(() => document.getElementById('mvProfList').scrollIntoView());
    await page.waitForTimeout(3500);
    await page.screenshot({ path: path.join(SHOTS, 'profs-mouv-4-liste.png') });
    ok('nouveau professeur : reprend les cours du poste vacant');

    await page.click('.seg-btn[data-dir="Edt"]');
    await page.waitForSelector('#grOut .gr-tab');
    await page.selectOption('#grSel', '2BACL-1');
    assert.deepStrictEqual((await cells()).sort(), ['Français M. Test Salle 5', 'Langue Arabe Mme Nouvelle Salle 9', 'Langue Arabe Mme Nouvelle Salle 9']);
    ok('grille à jour avec le nouveau professeur');
    console.log('\n' + step + ' étapes horaires / mouvements des professeurs OK');
  } catch (e) {
    console.error(e); process.exitCode = 1;
    await page.screenshot({ path: path.join(SHOTS, 'profs-mouv-erreur.png') }).catch(() => {});
  } finally {
    await browser.close(); server.close();
  }
})();
