// Adapted from tests/original/printcheck.js for the React build (see tests/harness.js), then moved to the Studio design of 2026-11-25:
// the notes page printed. The top bar (.hd), the footer (.ft), the tabs, the tool row, the player, the buttons (.btn) and the
// timestamps (.stamp) must be on the screen first and gone in print; the page wrapper (.page inside main#main) loses its padding.
// Prints "print view of the notes page -> <selector>:hidden ... | main padding: <padding of .page>"; anything still visible in
// print, or not on the screen to begin with, is written with the word "shown" so that run-all.js fails on it.
const { chromium, ORIGIN } = require('./harness');   // was: playwright from /opt/npm-tools
const FILE = ORIGIN + '/';   // was: 'file://' + argv[2]
const SEL = ['.hd', '.ft', '.tabs', '.tools', '.player', '.btn', '.stamp', '.tl'];
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 794, height: 1123 } }); const page = await ctx.newPage();
  await page.goto(FILE + '#/signin'); await page.fill('input[name=code]', 'x'); await page.click('form.auth button'); await page.waitForSelector('.nav a[href="#/review"]');
  await page.goto(FILE + '#/lecture/econ-w9'); await page.waitForSelector('.tabs'); await page.waitForSelector('.player');
  // How many of each are visible: all of them are counted, not only the first (there are many buttons and timestamps).
  const count = () => page.evaluate(sel => sel.map(s => [...document.querySelectorAll(s)].filter(el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden').length), SEL);
  const screen = await count();
  await page.emulateMedia({ media: 'print' }); await page.waitForTimeout(300);
  const print = await count();
  const vis = SEL.map((s, i) => s + ':' + (!screen[i] ? 'not on the screen, so it cannot be shown hidden' : print[i] ? `shown (${print[i]} of ${screen[i]})` : 'hidden'));
  console.log('print view of the notes page ->', vis.join('  '), '| main padding:', await page.evaluate(() => getComputedStyle(document.querySelector('main#main .page')).padding));
  await page.screenshot({ path: 'shots5/print-notes.png' });
  await browser.close();
})().catch(e => { console.error('SCRIPT ERROR', String(e.message).slice(0, 600)); process.exit(1); });
