// The three pieces of the designer's round of 2026-11-26 added on 2026-12-02 (DIFFERENCES.md 6): "My key points"
// (#/keys/<course id>, src/pages/Keys.tsx and src/features/keys.ts) with its card on the course page, "Turn them into
// flashcards" on the quiz result, and "Copy the notes" in the More menu. One fake server, by request interception,
// with notes2 (stars) or without it ("basic").
// Covered: the course page's card (only with notes2); the page: its heading, crumb, tab title and count, the lectures
// from the first to the newest with their starred notes under their topics, the tags and the explanation, a failed
// lecture left out, each lecture read once, a note starred on a lecture page showing up without reading that lecture
// again, "Open in the lecture" opening the lecture at that note, printing (only the notes), a course with nothing
// starred, a lecture that does not load; the quiz: the missed questions become cards (the right answer and why on the
// back, with their time), one that already has a card is left out, the button goes once all have one, never on the
// shared page; copying: the notes as plain text on the clipboard, and without a clipboard; the Simplified interface.
const { chromium, ORIGIN, serve, setConfig } = require('./harness');
const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  -> ' + JSON.stringify(detail)}`); };

const QUIZ = () => [
  { q: 'What gives comparative advantage?', opts: ['Lower opportunity cost', 'Higher output'], a: 0, why: 'It is about what you give up.', t: 160 },
  { q: 'Who gains from trade?', opts: ['Only the exporter', 'Both sides'], a: 1, why: 'Each side specialises.', t: 220 },
  { q: 'What is a tariff?', opts: ['A tax on imports', 'A subsidy'], a: 0, why: '' }];
const DETAILS = () => ({
  l1: { summary: ['Trade helps both sides.'], alerts: [], slides: [], marks: [], transcript: [{ t: 160, text: 'Comparative advantage.' }],
    flashcards: [{ q: 'What is a tariff?', a: 'A tax on imports' }], quiz: QUIZ(),
    sections: [
      { title: 'Comparative advantage', start: 150, end: 250, points: [
        { id: 'b1', t: 160, text: 'Lower opportunity cost means comparative advantage.', star: true, zhHans: '机会成本较低就有比较优势。', zhHant: '機會成本較低就有比較優勢。' },
        { id: 'b2', t: 220, text: 'Both sides gain from trade.' }] },
      { title: 'Tariffs', start: 250, end: 300, points: [{ id: 'b3', t: null, text: 'Ask about quotas.', mine: true, star: true }] }] },
  l2: { summary: [], alerts: [], slides: [], marks: [], transcript: [], flashcards: [], quiz: [],
    sections: [{ title: 'Opportunity cost', start: 0, end: 150, points: [
      { id: 'a1', t: 20, text: 'Opportunity cost is the value of the next best alternative.', star: true, off: true },
      { id: 'a2', t: 60, text: 'Sunk costs do not count.' }] }] },
  l5: { summary: [], alerts: [], slides: [], marks: [], transcript: [], flashcards: [], quiz: [],
    sections: [{ title: 'Bonds', start: 0, end: 100, points: [{ id: 'c1', t: 10, text: 'A bond pays a coupon.' }] }] }
});
const LECS = [
  { id: 'l1', course: 'c1', title: 'Week 9, trade', week: 9, date: 'Tue 10 Nov', duration: 300, status: 'ready', shareUrl: null },
  { id: 'l2', course: 'c1', title: 'Week 8, cost', week: 8, date: 'Tue 3 Nov', duration: 300, status: 'ready', shareUrl: null },
  { id: 'l4', course: 'c1', title: 'Week 7, did not work', week: 7, date: 'Tue 27 Oct', duration: 300, status: 'failed', shareUrl: null },
  { id: 'l5', course: 'c2', title: 'Bonds', date: 'Mon 9 Nov', duration: 300, status: 'ready', shareUrl: null },
  { id: 'l6', course: 'c2', title: 'Will not load', date: 'Mon 2 Nov', duration: 300, status: 'ready', shareUrl: null }];

function backend(kind) {
  const be = { kind, d: DETAILS(), gets: {}, cards: [], stars: [], bad: [] };
  be.handle = async route => {
    const req = route.request(), u = new URL(req.url()), m = req.method(), j = (o, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(o) });
    if (!u.pathname.startsWith('/api/')) return serve(route, { USE_MOCK: false });
    const p = u.pathname.slice(4), b = req.postData() ? JSON.parse(req.postData()) : {};
    if (p === '/session') return j({ token: 'tok', user: { name: 'Ann' } });
    if (p === '/home') return j({ user: { name: 'Ann' }, courses: [{ id: 'c1', code: 'ECON 1001', name: 'Micro' }, { id: 'c2', code: 'FINA 2010', name: 'Bonds' }], lectures: LECS, upcoming: [], settings: { classLanguage: 'en', zhDefault: true }, reviewCount: 1, ...(kind === 'notes2' ? { features: ['notes2'] } : {}) });
    let r = p.match(/^\/lectures\/(l\d)$/);
    if (m === 'GET' && r) { be.gets[r[1]] = (be.gets[r[1]] || 0) + 1; if (r[1] === 'l6') return j({ message: 'Something broke' }, 500); return j({ lecture: LECS.find(l => l.id === r[1]), detail: be.d[r[1]] }); }
    if (m === 'GET' && p === '/shared/s1') { const d = JSON.parse(JSON.stringify(be.d.l1)); d.sections.forEach(s => s.points.forEach(x => delete x.star)); delete d.marks; return j({ lecture: { ...LECS[0], id: 's1' }, course: { id: 'c1', code: 'ECON 1001' }, detail: d, sharedBy: 'Ann' }); }
    if (/^\/lectures\/l\d\/progress$/.test(p) || p === '/settings') return route.fulfill({ status: 204, body: '' });
    r = p.match(/^\/lectures\/(l\d)\/points$/);
    if (m === 'PATCH' && r) { const x = be.d[r[1]].sections.flatMap(s => s.points).find(y => y.id === b.id); if (!x) return j({ message: 'No point' }, 409); if (b.star) x.star = true; else delete x.star; be.stars.push(r[1] + ':' + b.id); return j(x); }
    r = p.match(/^\/lectures\/(l\d)\/cards$/);
    if (m === 'POST' && r) { const extra = Object.keys(b).filter(k => !['q', 'a', 't'].includes(k)); if (extra.length) be.bad.push('POST /cards sent ' + extra.join()); be.cards.push(b); const c = { q: b.q, a: b.a, ...(b.t != null ? { t: b.t } : {}) }; be.d[r[1]].flashcards.push(c); return j(c); }
    be.bad.push(m + ' ' + p); return j({ message: 'Not found' }, 404);
  };
  return be;
}

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const errs = [];
  async function open(be, o = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await setConfig(ctx, { USE_MOCK: false });
    if (o.lang) await ctx.addInitScript(l => { try { localStorage.setItem('sidenote.lang', l); } catch (e) {} }, o.lang);
    if (o.clip === 'api') await ctx.addInitScript(() => { window.__copied = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: s => { window.__copied = s; return Promise.resolve(); } } }); });
    if (o.clip === 'none') await ctx.addInitScript(() => { window.__fallback = null; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
      document.execCommand = c => { if (c === 'copy') window.__fallback = document.activeElement && document.activeElement.value; return true; }; });
    await ctx.route('**/*', be.handle);
    const page = await ctx.newPage(); page.on('pageerror', e => errs.push(e.message));
    await page.goto(ORIGIN + '/#/signin'); await page.fill('input[name=code]', 'abc'); await page.click('form.auth button'); await page.waitForSelector('.side a[href="#/review"]', { state: 'attached' });
    await page.evaluate(h => { location.hash = h; }, o.at || '#/course/c1'); await page.waitForSelector(o.wait || '.page-h h1');
    return { ctx, page };
  }
  const go = async (page, h, sel) => { await page.evaluate(x => { location.hash = x; }, h); await page.waitForSelector(sel); };
  const toast = page => page.locator('.toast').last().innerText().catch(() => '');
  const keysPage = page => page.evaluate(() => ({ h1: document.querySelector('.page-h h1').textContent, crumb: document.querySelector('.crumb').textContent, title: document.title,
    count: (document.querySelector('.page-h .muted') || {}).textContent, print: !!document.querySelector('[data-act=keysprint]'),
    lectures: [...document.querySelectorAll('[data-keys]')].map(s => ({ id: s.dataset.keys, title: s.querySelector('h3').textContent, topics: [...s.querySelectorAll('.small[style*="font-weight"]')].map(x => x.textContent),
      notes: [...s.querySelectorAll('.pt')].map(pt => ({ text: pt.querySelector('.body > span[data-notr]').textContent, tags: [...pt.querySelectorAll('.tag')].map(x => x.textContent), open: pt.querySelector('[data-act=keyopen]').textContent, zh: (pt.querySelector('.zh') || {}).textContent || '' })) })) }));
  /* Answers every question of the quiz on screen with the option given for it, and shows the result. */
  async function answer(page, picks) { for (const k of picks) { await page.locator('.qz button.opt').nth(k).click(); await page.locator('.qz .btn.primary').click(); } await page.waitForSelector('.qz .result'); }
  const quizTab = (page, label) => page.locator('.tabs button', { hasText: label }).first().click();

  /* ---------- My key points ---------- */
  { const be = backend('notes2'); const { ctx, page } = await open(be);
    const card = await page.evaluate(() => { const a = document.querySelector('a[data-act=keys]'); return a && { href: a.getAttribute('href'), text: a.textContent, h: a.closest('.card').querySelector('h2').textContent }; });
    check('with notes2 the course page has a "My key points" card that opens #/keys/<course>', !!card && card.href === '#/keys/c1' && card.h === 'My key points' && card.text === 'Open my key points', card);

    await page.click('a[data-act=keys]'); await page.waitForSelector('[data-keys]');
    const k = await keysPage(page);
    check('the page: heading, crumb, tab title, how many key points from how many lectures, and Print', k.h1 === 'My key points' && k.crumb === 'Home / ECON 1001 / My key points' && k.title === 'My key points · Halfold' && k.count === '3 key points from 2 lectures in ECON 1001' && k.print, k);
    check('lectures from the first to the newest, each with its starred notes under their topics; the failed lecture is not read', JSON.stringify(k.lectures.map(l => [l.id, l.topics])) === '[["l2",["Opportunity cost"]],["l1",["Comparative advantage","Tariffs"]]]' && !be.gets.l4, { order: k.lectures.map(l => [l.id, l.topics]), gets: be.gets });
    const [a1] = k.lectures[0].notes, [b1, b3] = k.lectures[1].notes;
    check('a note keeps "Not on slides", the student\'s own note says "You", and only the starred notes are there', k.lectures[0].notes.length === 1 && k.lectures[1].notes.length === 2 && a1.text.startsWith('Opportunity cost is') && JSON.stringify(a1.tags) === '["Not on slides"]' && b3.text === 'Ask about quotas.' && JSON.stringify(b3.tags) === '["You"]', k.lectures);
    check('each note opens in its lecture, with its time when it has one; the explanation shows when it is on by default', a1.open === '0:20 Open in the lecture' && b3.open === 'Open in the lecture' && /機會成本較低|机会成本较低/.test(b1.zh) && a1.zh === '', { a1, b1, b3 });
    check('each lecture of the course was read once', be.gets.l1 === 1 && be.gets.l2 === 1, be.gets);

    await page.emulateMedia({ media: 'print' });
    const pr = await page.evaluate(() => { const seen = el => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
      return { side: seen(document.querySelector('.side')), crumb: seen(document.querySelector('.crumb')), btn: seen(document.querySelector('[data-act=keysprint]')), open: [...document.querySelectorAll('[data-act=keyopen]')].some(seen), notes: [...document.querySelectorAll('[data-keys] .pt')].filter(seen).length, h1: seen(document.querySelector('.page-h h1')) }; });
    await page.emulateMedia({ media: 'screen' });
    check('printed: the heading and the notes, without the sidebar, the crumb, Print or the links to the lectures', !pr.side && !pr.crumb && !pr.btn && !pr.open && pr.notes === 3 && pr.h1, pr);

    await page.locator('[data-keys=l2] [data-act=keyopen]').click(); await page.waitForSelector('.pt.found');
    const found = await page.evaluate(() => ({ hash: location.hash, text: document.querySelector('.pt.found .ptext, .pt.found .body').textContent }));
    check('"Open in the lecture" opens that lecture with the note marked', found.hash === '#/lecture/l2' && found.text.includes('Opportunity cost is the value'), found);

    await page.click('#st-0-1'); await page.waitForFunction(() => document.querySelector('#st-0-1').getAttribute('aria-pressed') === 'true');
    await go(page, '#/keys/c1', '[data-keys]'); const k2 = await keysPage(page);
    check('a note starred on a lecture page is on the sheet straight away, without reading that lecture again', k2.count === '4 key points from 2 lectures in ECON 1001' && k2.lectures[0].notes.map(n => n.text).includes('Sunk costs do not count.') && be.gets.l2 === 1 && JSON.stringify(be.stars) === '["l2:a2"]', { count: k2.count, gets: be.gets, stars: be.stars });

    await go(page, '#/keys/c2', '.page-h h1');
    const empty = await page.evaluate(() => ({ h3: (document.querySelector('.card.wait h3') || {}).textContent, back: (document.querySelector('.card.wait a.btn') || {}).getAttribute && document.querySelector('.card.wait a.btn').getAttribute('href'), print: !!document.querySelector('[data-act=keysprint]'), error: document.body.innerText.includes('That did not load'), count: document.querySelector('.page-h .muted').textContent }));
    check('a course with nothing starred says how to star a note and leads back to the course; a lecture that does not load is left out', empty.h3 === 'No key points yet' && empty.back === '#/course/c2' && !empty.print && !empty.error && empty.count === 'FINA 2010, Bonds' && be.gets.l6 === 1, { empty, gets: be.gets });
    check('nothing else was asked of the server', be.bad.length === 0, be.bad);
    await ctx.close(); }

  { const be = backend('basic'); const { ctx, page } = await open(be);
    const n = await page.locator('a[data-act=keys]').count();
    check('without notes2 (no stars) the course page has no "My key points" card', n === 0 && await page.locator('a[data-act=coursefind]').count() + await page.locator('[data-act=coursefind]').count() > 0, n);
    await ctx.close(); }

  /* ---------- Turn them into flashcards ---------- */
  { const be = backend('notes2'); const { ctx, page } = await open(be, { at: '#/lecture/l1', wait: 'section.nsec' });
    await quizTab(page, 'Quiz'); await answer(page, [1, 0, 1]);
    const btn = await page.locator('[data-act=miss2cards]').innerText().catch(() => null);
    check('after missing questions on the student\'s own lecture the result offers "Turn them into flashcards"', btn === 'Turn them into flashcards', btn);
    await page.click('[data-act=miss2cards]'); await page.waitForFunction(() => !document.querySelector('[data-act=miss2cards]'));
    check('each missed question becomes a card: the question, the right answer and why, its time; one that already has a card is left out', JSON.stringify(be.cards) === JSON.stringify([{ q: 'What gives comparative advantage?', a: 'Lower opportunity cost\nIt is about what you give up.', t: 160 }, { q: 'Who gains from trade?', a: 'Both sides\nEach side specialises.', t: 220 }]), be.cards);
    const tt = await toast(page);
    check('a notice says how many cards were added and where they come back, and the button goes', tt === '2 cards added. They will come up in Review.' && await page.locator('[data-act=miss2cards]').count() === 0, tt);
    await page.locator('.qz .result .btn.primary').click(); await answer(page, [1, 0, 1]);
    check('missing the same questions again: no button, as every one already has a card', await page.locator('[data-act=miss2cards]').count() === 0 && be.cards.length === 2);
    await page.locator('.qz .result .btn', { hasText: 'Take the whole quiz again' }).click(); await answer(page, [0, 1, 0]);
    check('no missed question, no button', await page.locator('[data-act=miss2cards]').count() === 0);
    await page.locator('.tabs button', { hasText: 'Flashcards' }).first().click(); await page.waitForTimeout(150);
    const cardsTab = await page.locator('.tabs button', { hasText: 'Flashcards' }).first().innerText();
    check('the new cards are among the lecture\'s flashcards', /3/.test(cardsTab), cardsTab);
    await ctx.close(); }

  { const be = backend('notes2'); const { ctx, page } = await open(be, { at: '#/s/s1', wait: 'section.nsec' });
    await quizTab(page, 'Quiz'); await answer(page, [1, 0, 1]);
    check('never on a classmate\'s shared page', await page.locator('[data-act=miss2cards]').count() === 0 && be.cards.length === 0);
    await ctx.close(); }

  /* ---------- Copy the notes ---------- */
  { const be = backend('notes2'); const { ctx, page } = await open(be, { at: '#/lecture/l1', wait: 'section.nsec', clip: 'api' });
    await page.locator('.page-h .btn', { hasText: 'More' }).click(); await page.waitForSelector('#overlay [data-act=x-copy]');
    const first = await page.locator('#overlay .btn').first().innerText();
    await page.click('#overlay [data-act=x-copy]'); await page.waitForFunction(() => window.__copied != null);
    const c = await page.evaluate(() => ({ text: window.__copied, open: !!document.querySelector('#overlay [data-act=x-copy]') }));
    check('"Copy the notes" is the first thing in the More menu, and the menu closes', first === 'Copy the notes' && !c.open, first);
    check('the notes go on the clipboard as plain text: the title, the topics and each note with its time, without # or **', c.text.startsWith('Week 9, trade\n') && c.text.includes('\nComparative advantage\n') && c.text.includes('- [2:40] Lower opportunity cost means comparative advantage.') && c.text.includes('- Ask about quotas.') && !/\*\*|^#/m.test(c.text), c.text);
    check('a notice says the notes were copied', await toast(page) === 'Notes copied. Paste them anywhere.');
    await ctx.close(); }

  { const be = backend('notes2'); const { ctx, page } = await open(be, { at: '#/lecture/l1', wait: 'section.nsec', clip: 'none' });
    await page.locator('.page-h .btn', { hasText: 'More' }).click(); await page.click('#overlay [data-act=x-copy]'); await page.waitForFunction(() => window.__fallback != null);
    const f = await page.evaluate(() => ({ text: window.__fallback, left: document.querySelectorAll('body > textarea').length }));
    check('a browser without a clipboard copies the same text from a text area, which is then removed', f.text.startsWith('Week 9, trade\n') && f.left === 0 && await toast(page) === 'Notes copied. Paste them anywhere.', f);
    await ctx.close(); }

  /* ---------- Simplified ---------- */
  { const be = backend('notes2'); const { ctx, page } = await open(be, { lang: 'zh-Hans', clip: 'api' });
    const btn = await page.locator('a[data-act=keys]').innerText();
    await page.click('a[data-act=keys]'); await page.waitForSelector('[data-keys]'); const k = await keysPage(page);
    check('Simplified: the card, the page, its crumb and count', btn === '打开我的重点' && k.h1 === '我标的重点' && k.crumb === '主页 / ECON 1001 / 我标的重点' && k.count === 'ECON 1001：2 堂课，共 3 条重点' && k.lectures[0].notes[0].open === '0:20 回到这堂课', { btn, k: { h1: k.h1, crumb: k.crumb, count: k.count, open: k.lectures[0].notes[0].open } });
    await go(page, '#/lecture/l1', 'section.nsec'); await quizTab(page, '测验'); await answer(page, [1, 0, 1]);
    const qb = await page.locator('[data-act=miss2cards]').innerText(); await page.click('[data-act=miss2cards]'); await page.waitForFunction(() => !document.querySelector('[data-act=miss2cards]'));
    const qt = await toast(page);
    await page.locator('.page-h .btn').filter({ hasText: '更多' }).click(); await page.waitForSelector('#overlay [data-act=x-copy]');
    const cb = await page.locator('#overlay [data-act=x-copy]').innerText(); await page.click('#overlay [data-act=x-copy]'); await page.waitForFunction(() => window.__copied != null);
    const ct = await toast(page);
    check('Simplified: the quiz button and its notice, the copy button and its notice', qb === '把错题做成闪卡' && qt === '已加入 2 张闪卡，之后会在「复习」里出现。' && cb === '复制笔记' && ct === '笔记已复制，可以粘贴到任何地方。', { qb, qt, cb, ct });
    await ctx.close(); }

  check('no errors on the pages', errs.length === 0, errs);
  await browser.close();
  console.log(`\n${results.filter(Boolean).length} of ${results.length} checks passed`);
})().catch(e => { console.error('SCRIPT ERROR', String(e.message).slice(0, 1200)); process.exit(1); });
