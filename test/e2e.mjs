// Teste de ponta a ponta no navegador (viewport de celular).
// Uso: em um terminal `PORT=3100 node scripts/dev-server.js`; em outro `node test/e2e.mjs`
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:3100';
const SHOTS = process.env.SHOTS || 'test/screens';
mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch();
const errors = [];
const mk = async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('401') && !m.text().includes('409') && !m.text().includes('400') && errors.push(m.text()));
  return page;
};
const shot = (p, n) => p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });
const noHScroll = async (p, where) => {
  const w = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(w <= 1, `rolagem horizontal em ${where}: ${w}px`);
};

// participante
const a = await mk();
await a.goto(BASE);
await a.fill('input[name=key]', 'errada');
await a.click('button[type=submit]');
await a.waitForSelector('#toast.show.err');
await a.fill('input[name=key]', 'novavida');
await a.click('button[type=submit]');
await a.waitForSelector('.hero');
assert.equal(await a.locator('a[href="#/admin/sorteio"]').count(), 0, 'participante não vê admin');
await shot(a, '01-inicio-participante');
await noHScroll(a, 'início');
await a.goto(BASE + '/#/admin/ajustes');
await a.waitForSelector('.hero');

// presença
await a.goto(BASE + '/#/presenca');
await a.waitForSelector('#me-select');
await a.selectOption('#me-select', { label: 'Gabriel Fonseca' });
await a.click('text=Confirmar minha presença');
await a.waitForSelector('text=Retirar minha presença');
for (const n of ['Renan Custódio', 'Matheus Soares', 'João Diniz', 'Arthur Dibo', 'Levi Ferreira']) {
  await a.locator('.item', { hasText: n }).locator('button.toggle').click();
  await a.locator('.item', { hasText: n }).locator('button.toggle.on').waitFor();
}
await shot(a, '02-presenca');
await noHScroll(a, 'presença');

// segundo dispositivo vê as presenças
const b = await mk();
await b.goto(BASE);
await b.fill('input[name=key]', 'novavida');
await b.click('button[type=submit]');
await b.waitForSelector('.hero');
assert.match(await b.locator('.stat').first().innerText(), /^6/);

// cadastro por comparação
await a.goto(BASE + '/#/cadastro');
await a.fill('input[name=full_name]', 'Matheus Soarez');
await a.click('#save');
await a.waitForSelector('text=É outra pessoa');
await a.fill('input[name=full_name]', 'Paulo Teste');
await a.fill('#refq', 'Alex Mar');
await a.click('[data-add]');
await a.click('text=Joga um pouco melhor');
await shot(a, '03-cadastro-comparacao');
await a.click('#save');
await a.waitForURL(/presenca/);

// escalação publicada (referência)
await a.goto(BASE + '/#/escalacao');
await a.waitForSelector('.team');
assert.equal(await a.locator('.team').count(), 3);
const pubText = await a.locator('main').innerText();
assert.ok(!/Prateleira|superior|inferior/i.test(pubText));
await shot(a, '04-escalacao');
await noHScroll(a, 'escalação');

// admin
const ad = await mk();
await ad.goto(BASE);
await ad.fill('input[name=key]', 'admin-local');
await ad.click('button[type=submit]');
await ad.waitForSelector('.hero');
// confirma mais jogadores até 20
await ad.goto(BASE + '/#/presenca');
await ad.waitForSelector('.item');
const toggles = ad.locator('.item button.toggle:not(.on)');
while ((await ad.locator('.item button.toggle.on').count()) < 20) {
  const n = await ad.locator('.item button.toggle.on').count();
  await toggles.first().click();
  await ad.waitForFunction((n) => document.querySelectorAll('.item button.toggle.on').length > n, n);
}
await ad.goto(BASE + '/#/admin/sorteio');
await ad.waitForSelector('#spin');
await shot(ad, '05-sorteio-antes');
await ad.click('#spin');
await ad.waitForSelector('[data-list] li');
await ad.waitForSelector('#publish');
const sizes = await ad.$$eval('[data-list]', (ls) => ls.map((l) => l.children.length));
assert.deepEqual([...sizes].sort().reverse(), [7, 7, 6]);
await shot(ad, '06-sorteio-resultado');
await noHScroll(ad, 'sorteio');
// troca por toque
const first = await ad.locator('[data-list="0"] li').first().getAttribute('data-id');
const second = await ad.locator('[data-list="1"] li').first().getAttribute('data-id');
await ad.locator('[data-list="0"] li').first().click();
await ad.locator('[data-list="1"] li').first().click();
await ad.waitForSelector('text=ajustada à mão');
assert.equal(await ad.locator(`[data-list="1"] li[data-id="${first}"]`).count(), 1);
assert.equal(await ad.locator(`[data-list="0"] li[data-id="${second}"]`).count(), 1);
await ad.click('#undo');
assert.equal(await ad.locator(`[data-list="0"] li[data-id="${first}"]`).count(), 1);
await ad.click('#alts');
await ad.waitForSelector('[data-use]');
await shot(ad, '07-alternativas');
await ad.click('[data-use="1"]');
await ad.click('#publish');
await ad.waitForSelector('text=Publicada ✓');
await ad.click('#feedback');
await ad.click('[data-rating=desequilibrado]');
await ad.selectOption('#strong', '0');
await ad.selectOption('#weak', '2');
await shot(ad, '08-feedback');
await ad.click('#send');
await ad.waitForSelector('text=Avaliação registrada');

// participante vê a nova escalação
await b.goto(BASE + '/#/escalacao');
await b.waitForSelector('.team');
assert.equal(await b.locator('.team li').count(), 20);

// prateleiras, jogadores, histórico, ajustes
await ad.goto(BASE + '/#/admin/prateleiras');
await ad.waitForSelector('.shelf');
assert.ok(await ad.locator('text=Paulo Teste').count());
await shot(ad, '09-prateleiras');
await noHScroll(ad, 'prateleiras');
await ad.locator('[data-acc$="|1"]').first().click();
await ad.waitForSelector('text=Classificação aplicada');
await ad.goto(BASE + '/#/admin/jogadores');
await ad.waitForSelector('[data-edit]');
await ad.locator('[data-edit]', { hasText: 'Yuri' }).click();
await ad.fill('[data-attr=velocidade]', '4');
await ad.click('#e-save');
await ad.waitForSelector('text=Jogador salvo');
await shot(ad, '10-jogadores');
await ad.goto(BASE + '/#/admin/historico');
await ad.waitForSelector('[data-round]');
await shot(ad, '11-historico');
await ad.goto(BASE + '/#/admin/ajustes');
await ad.waitForSelector('#w-save');
await shot(ad, '12-ajustes');
await noHScroll(ad, 'ajustes');
// tema escuro
await ad.goto(BASE + '/#/');
await ad.waitForSelector('.hero');
await ad.click('[data-act=theme]');
await shot(ad, '13-inicio-admin-tema');

assert.deepEqual(errors, [], 'erros no console');
await browser.close();
console.log('E2E OK');
