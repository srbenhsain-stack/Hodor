/*
 * Inscription d'un élève (directeur) et demande de départ (surveillance → directeur), dans le navigateur.
 *   node tests/eleves.test.js     (captures dans tests/screenshots/eleves-*.png)
 * Données fictives uniquement.
 */
'use strict';
const path = require('path');
const assert = require('assert');
const { chromium, devices } = require('playwright');
const { start } = require('./server');

const PORT = 8097;
const BASE = 'http://localhost:' + PORT + '/';
const SHOTS = path.join(__dirname, 'screenshots');

(async () => {
  const { server, state } = await start(PORT);
  state.gas.ss.getSheetByName('Professeurs').data.push(['surv1', 'Mme Kabbaj', '', '*', 'surveillant', 'Oui']);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Galaxy S9+'], locale: 'fr-FR' });
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => { console.error('ERREUR JS', e.message); process.exitCode = 1; });
  let printed = 0;
  await page.exposeFunction('__printed', () => { printed++; });
  await ctx.addInitScript(() => { window.print = () => window.__printed(); });
  const shot = (name, full) => page.screenshot({ path: path.join(SHOTS, 'eleves-' + name + '.png'), fullPage: !!full });
  const login = async code => {
    await page.goto(BASE);
    await page.evaluate(() => localStorage.clear());
    await page.goto(BASE);
    await page.fill('#codeInput', code);
    await page.click('#loginBtn');
    await page.waitForSelector('#screenDirection:not(.hidden)');
    await page.click('.seg-btn[data-dir="Eleves"]');
    await page.waitForSelector('#mvList p, #mvList .mv-item');
  };
  let step = 0;
  const ok = m => console.log('✔ ' + (++step) + ' ' + m);
  const students = c => state.gas.ss.getSheetByName('Élèves').data.filter(r => r[0] === c);

  try {
    await login('admin999');
    const before = students('2BACL-2').length;
    await page.selectOption('#insClasse', '2BACL-2');
    await page.fill('#insName', 'Elève Nouveau');
    await page.fill('#insMassar', 'R140000001');
    await page.fill('#insEtab', 'Collège exemple');
    await page.selectOption('#insMotif', 'Éloignement du domicile');
    await page.click('#insBtn');
    await page.waitForSelector('#mvList .mv-item.ins');
    assert.strictEqual(students('2BACL-2').length, before + 1);
    await page.waitForFunction(() => [...document.querySelectorAll('#depClasse option')].length > 0);
    ok('directeur : inscription (N° suivant, Code Massar), visible dans la liste');

    // la surveillance n'a pas la tuile Inscriptions
    await page.goto(BASE);
    await page.evaluate(() => localStorage.clear());
    await page.goto(BASE);
    await page.fill('#codeInput', 'surv1');
    await page.click('#loginBtn');
    await page.waitForSelector('#screenDirection:not(.hidden)');
    assert.ok(await page.$eval('.seg-btn[data-dir="Eleves"]', b => b.classList.contains('hidden')));
    // le directeur enregistre la demande de départ
    await login('admin999');
    await page.selectOption('#depClasse', '2BACL-1');
    await page.selectOption('#depEleve', '3');
    await page.selectOption('#depType', 'Transfert');
    assert.ok(await page.isVisible('#depEtabWrap'));
    await page.fill('#depEtab', 'Lycée exemple (Rabat)');
    await page.selectOption('#depMotifSel', 'Mutation ou travail des parents');
    await page.fill('#depMotif', 'Le père est muté à Rabat');
    await page.fill('#depPar', 'Le père (exemple)');
    await page.click('#depBtn');
    await page.waitForSelector('#mvList .mv-item.dep');
    assert.match(await page.textContent('#mvList .mv-item.dep'), /En attente/);
    assert.match(await page.textContent('#mvList .mv-item.dep'), /Mutation ou travail des parents — Le père est muté à Rabat/);
    assert.match(await page.textContent('#mvStats'), /Motifs des départs \(1\)Mutation ou travail des parents1/);
    assert.match(await page.textContent('#mvStats'), /Éloignement du domicile1/);
    assert.ok((await page.$$eval('#depMotifSel option', o => o.length)) >= 20);
    await page.waitForTimeout(3200);
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot('1-demande', true);
    ok('directeur : demande de départ (transfert) enregistrée ; la surveillance n\'a pas cette tuile');

    await page.click('#mvList [data-mv="Validé"]');
    await page.waitForFunction(() => /Validé/.test(document.querySelector('#mvList .mv-item.dep').textContent));
    const n3 = await page.evaluate(() => {
      const c = window.Hodor && JSON.parse(localStorage.getItem('hodor.profile')).classes.filter(x => x.name === '2BACL-1')[0];
      return c.students.some(s => s.n === 3);
    });
    assert.strictEqual(n3, false);
    await page.click('#mvList [data-mvprint]');
    await page.waitForFunction(() => /طلب مغادرة المؤسسة/.test(document.getElementById('printArea').textContent));
    assert.match(await page.textContent('#printArea'), /انتقال عمل الأب أو الأم/);
    await page.waitForTimeout(400);
    assert.ok(printed >= 1);
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot('2-directeur', true);
    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize({ width: 794, height: 1123 });
    await page.screenshot({ path: path.join(SHOTS, 'eleves-3-impression.png') });
    await page.emulateMedia({ media: 'screen' });
    ok('directeur : autorisation accordée (l\'élève sort des listes), impression de la demande à signer');
    console.log('\n' + step + ' étapes inscriptions / départs OK');
  } catch (e) {
    console.error(e); process.exitCode = 1;
    await page.screenshot({ path: path.join(SHOTS, 'eleves-erreur.png') }).catch(() => {});
  } finally {
    await browser.close(); server.close();
  }
})();
