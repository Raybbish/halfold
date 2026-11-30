// Adapted from tests/original/printcheck.js for the React build (see tests/harness.js). Only how the page is loaded and configured changed; the checks are as they were.
// Added: the controls of editing notes in place (notes2, src/features/notes/edit.ts) on a lecture in edit mode with a note
// being edited, served by a small fake API: the tools under the note being edited (.pt.cur .pt-acts), the stars not pressed (a pressed one prints
// as the key point's mark, as on main), "Add a note" and the hint. Each must be on the screen before print and hidden in
// print; one that is not on the screen at all is reported as shown, so the check cannot pass by finding nothing.
const { chromium, ORIGIN, serve, setConfig } = require('./harness');   // was: playwright from /opt/npm-tools
const FILE = ORIGIN + '/';   // was: 'file://' + argv[2]
const DETAIL = { alerts: [], slides: [], quiz: [], flashcards: [], summary: ['Opportunity cost is what you give up.'], transcript: [{ t: 20, text: 'Today we talk about cost.' }],
  sections: [{ title: 'Opportunity cost', start: 0, end: 150, points: [{ id: 'a1', t: 20, text: 'Opportunity cost is the value of the next best alternative.', star: true }, { id: 'a2', t: 60, text: 'Sunk costs do not count.' }] }] };
const API = route => { const u = new URL(route.request().url()), j = o => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
  if (!u.pathname.startsWith('/api/')) return serve(route, { USE_MOCK: false });
  const p = u.pathname.slice(4);
  if (p === '/session') return j({ token: 'tok', user: { name: 'Ann' } });
  if (p === '/home') return j({ user: { name: 'Ann' }, courses: [{ id: 'c1', code: 'ECON 1001' }], lectures: [{ id: 'l1', course: 'c1', title: 'Week 9', date: 'Tue 10 Nov', duration: 300, status: 'ready' }], upcoming: [], settings: { classLanguage: 'en', zhDefault: false }, features: ['notes2'] });
  if (p === '/lectures/l1') return j({ lecture: { id: 'l1', course: 'c1', title: 'Week 9', date: 'Tue 10 Nov', duration: 300, status: 'ready' }, detail: DETAIL });
  return route.fulfill({ status: 204, body: '' }); };
const EDIT = ['.pt.cur .pt-acts', '.keystar:not(.on)', '[data-act=addnote]', '.hint'];
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
  const ectx = await browser.newContext({ viewport: { width: 794, height: 1123 } }); await setConfig(ectx, { USE_MOCK: false }); await ectx.route('**/*', API);
  const epage = await ectx.newPage();
  await epage.goto(FILE + '#/signin'); await epage.fill('input[name=code]', 'x'); await epage.click('form.auth button'); await epage.waitForSelector('.shell');
  await epage.goto(FILE + '#/lecture/l1'); await epage.waitForSelector('.pt[data-note] .ptext[data-ed]');
  await epage.evaluate(() => { const el = document.querySelector('#pt-0-1 .ptext'); el.focus(); });
  const seen = sels => epage.evaluate(ss => ss.map(s => { const el = document.querySelector(s); return !!el && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden'; }), sels);
  const onScreen = await seen(EDIT);
  await epage.emulateMedia({ media: 'print' }); await epage.waitForTimeout(300);
  const inPrint = await seen(EDIT), starOn = (await seen(['.keystar.on']))[0];
  const editVis = EDIT.map((s, i) => s + ':' + (!onScreen[i] ? 'not on the screen, counted as shown' : inPrint[i] ? 'shown' : 'hidden')).concat('.keystar.on:' + (starOn ? 'printed' : 'not printed, counted as shown'));
  await epage.screenshot({ path: 'shots5/print-notes-edit.png' });
  await ectx.close();
  const ctx = await browser.newContext({ viewport: { width: 794, height: 1123 } }); const page = await ctx.newPage();
  await page.goto(FILE + '#/signin'); await page.fill('input[name=code]', 'x'); await page.click('form.auth button'); await page.waitForSelector('.shell');
  await page.goto(FILE + '#/lecture/econ-w9'); await page.waitForSelector('.tabs');
  await page.emulateMedia({ media: 'print' }); await page.waitForTimeout(300);
  const vis = await page.evaluate(() => ['.mtop', '.mnav', '.player', '.side', '.tabs', '.tl', '.btn'].map(s => { const el = document.querySelector(s); return s + ':' + (el && el.offsetParent !== null ? 'shown' : 'hidden'); }));
  console.log('print view of the notes page ->', vis.concat(editVis).join('  '), '| main padding:', await page.evaluate(() => getComputedStyle(document.querySelector('.main')).padding));
  await page.screenshot({ path: 'shots5/print-notes.png' });
  await browser.close();
})().catch(e => { console.error('SCRIPT ERROR', String(e.message).slice(0, 600)); process.exit(1); });
